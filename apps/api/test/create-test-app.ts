import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { loadConfig } from '../src/config/app-config.js';

/**
 * ينشئ التطبيق كاملاً (AppModule + الإعداد نفسه الذي يستعمله main.ts).
 * `envOverrides` تُطبَّق أثناء البناء فقط ثم تُسترجع القيم الأصلية.
 */
export async function createTestApp(
  envOverrides: Record<string, string> = {},
): Promise<INestApplication> {
  const original = { ...process.env };
  Object.assign(process.env, envOverrides);

  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication({ bufferLogs: true });
    configureApp(app, loadConfig());
    try {
      await app.init();
    } catch (error) {
      // يُغلق المجمّعات المفتوحة (مثلاً عند رفض الإقلاع بسبب دور غير آمن) ثم يعيد الخطأ.
      await app.close();
      throw error;
    }
    return app;
  } finally {
    for (const key of Object.keys(envOverrides)) {
      const previous = original[key];
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    }
  }
}
