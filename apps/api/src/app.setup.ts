import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { API_PREFIX } from '@school/shared';
import { Logger } from 'nestjs-pino';
import type { AppConfig } from './config/app-config.js';

/** إعداد مشترك بين main.ts واختبارات التكامل، كي يختبر الاختبار التطبيق كما يعمل فعلاً. */
export function configureApp(app: INestApplication, config: AppConfig): void {
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix(API_PREFIX);
  // IP العميل (حد المعدل والتدقيق) من X-Forwarded-For فقط خلف proxy موثوق (TRUST_PROXY).
  if (config.trustProxy !== undefined) {
    (app as NestExpressApplication).set('trust proxy', config.trustProxy);
  }
  // أصل واحد فقط: عنوان الواجهة من الإعدادات.
  app.enableCors({ origin: config.webOrigin, credentials: true });
  // يغلق مجمّع قاعدة البيانات عند SIGTERM/SIGINT.
  app.enableShutdownHooks();
}
