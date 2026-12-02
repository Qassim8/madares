import {
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { type AppConfig } from '../config/app-config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { inspectConnectionRole, RoleSafetyGate } from '../database/role-safety.js';
import {
  createPlatformDb,
  PLATFORM_KYSELY,
  PLATFORM_ROLE_GATE,
  type PlatformDb,
} from './platform-db.js';
import { PlatformTenantsService } from './platform-tenants.service.js';

/**
 * مسار مدير المنصة (دور school_platform، مجمّع من اتصالين). ليس @Global:
 * من يحتاجه يستورده صراحة. لا تستورد أي ملف آخر من src/platform خارجها
 * (قاعدة ESLint + src/architecture.spec.ts)؛ AppModule يستورد هذه الوحدة فقط.
 */
@Module({
  providers: [
    {
      provide: PLATFORM_KYSELY,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): PlatformDb => createPlatformDb(config.platformDatabaseUrl),
    },
    {
      provide: PLATFORM_ROLE_GATE,
      inject: [PLATFORM_KYSELY],
      useFactory: (db: PlatformDb): RoleSafetyGate =>
        new RoleSafetyGate('PLATFORM_DATABASE_URL', () => inspectConnectionRole(db)),
    },
    PlatformTenantsService,
  ],
  exports: [PlatformTenantsService],
})
export class PlatformModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Platform');

  constructor(
    @Inject(PLATFORM_KYSELY) private readonly db: PlatformDb,
    @Inject(PLATFORM_ROLE_GATE) private readonly roleGate: RoleSafetyGate,
  ) {}

  /** يرفض الإقلاع إن كان دور PLATFORM_DATABASE_URL superuser أو يتجاوز RLS أو يملك جداول. */
  async onApplicationBootstrap(): Promise<void> {
    await this.roleGate.verifyAtStartup(this.logger);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}
