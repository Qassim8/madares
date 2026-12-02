import {
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { type AppConfig } from '../config/app-config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { createKysely } from './create-pool.js';
import { DatabaseHealth } from './database-health.js';
import { APP_KYSELY, APP_ROLE_GATE } from './database.tokens.js';
import type { Database, Db } from './database.types.js';
import { inspectConnectionRole, RoleSafetyGate } from './role-safety.js';
import { TenantDatabase } from './tenant-database.js';

/**
 * اتصال school_app. يُصدِّر TenantDatabase (withTenant) وDatabaseHealth فقط؛
 * Kysely الخام (APP_KYSELY) يبقى داخل الوحدة ولا يمكن حقنه في غيرها.
 * عند الإقلاع: يرفض التطبيق البدء إن كان دور DATABASE_URL superuser أو يتجاوز RLS أو يملك جداول.
 */
@Global()
@Module({
  providers: [
    {
      provide: APP_KYSELY,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Db =>
        createKysely<Database>({
          connectionString: config.databaseUrl,
          max: config.dbPoolMax,
          name: 'app',
        }),
    },
    {
      provide: APP_ROLE_GATE,
      inject: [APP_KYSELY],
      useFactory: (db: Db): RoleSafetyGate =>
        new RoleSafetyGate('DATABASE_URL', () => inspectConnectionRole(db)),
    },
    TenantDatabase,
    DatabaseHealth,
  ],
  exports: [TenantDatabase, DatabaseHealth],
})
export class DatabaseModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Database');

  constructor(
    @Inject(APP_KYSELY) private readonly db: Db,
    @Inject(APP_ROLE_GATE) private readonly roleGate: RoleSafetyGate,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.roleGate.verifyAtStartup(this.logger);
  }

  /** يغلق المجمّع عند إيقاف التطبيق (app.close() أو إشارة النظام). */
  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}
