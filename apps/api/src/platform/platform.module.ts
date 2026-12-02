import { Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { type AppConfig } from '../config/app-config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { createPlatformDb, PLATFORM_KYSELY, type PlatformDb } from './platform-db.js';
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
    PlatformTenantsService,
  ],
  exports: [PlatformTenantsService],
})
export class PlatformModule implements OnApplicationShutdown {
  constructor(@Inject(PLATFORM_KYSELY) private readonly db: PlatformDb) {}

  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}
