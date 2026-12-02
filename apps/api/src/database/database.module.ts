import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { type AppConfig } from '../config/app-config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { createKysely } from './create-pool.js';
import { DatabaseHealth } from './database-health.js';
import { APP_KYSELY } from './database.tokens.js';
import type { Database, Db } from './database.types.js';
import { TenantDatabase } from './tenant-database.js';

/**
 * اتصال school_app. يُصدِّر TenantDatabase (withTenant) وDatabaseHealth فقط؛
 * Kysely الخام (APP_KYSELY) يبقى داخل الوحدة ولا يمكن حقنه في غيرها.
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
    TenantDatabase,
    DatabaseHealth,
  ],
  exports: [TenantDatabase, DatabaseHealth],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(APP_KYSELY) private readonly db: Db) {}

  /** يغلق المجمّع عند إيقاف التطبيق (app.close() أو إشارة النظام). */
  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}
