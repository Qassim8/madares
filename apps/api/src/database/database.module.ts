import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { type AppConfig } from '../config/app-config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { createDb } from './create-db.js';
import type { Db } from './database.types.js';

/** مفتاح حقن Kysely: @Inject(KYSELY) private readonly db: Db */
export const KYSELY = Symbol('KYSELY');

@Global()
@Module({
  providers: [
    {
      provide: KYSELY,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Db => createDb(config),
    },
  ],
  exports: [KYSELY],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  /** يغلق المجمّع عند إيقاف التطبيق (app.close() أو إشارة النظام). */
  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}
