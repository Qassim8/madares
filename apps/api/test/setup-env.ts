// يعمل قبل كل ملف اختبار تكامل: يوجّه التطبيق إلى قاعدة الاختبار حصراً.
import { loadEnvFile } from '../src/config/load-env-file.js';

loadEnvFile();

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];
if (!testDatabaseUrl) {
  throw new Error(
    'TEST_DATABASE_URL غير مضبوط. انسخ apps/api/.env.example إلى apps/api/.env وشغّل pnpm db:up.',
  );
}

process.env['NODE_ENV'] = 'test';
process.env['DATABASE_URL'] = testDatabaseUrl;
process.env['LOG_LEVEL'] = 'silent';
process.env['WEB_ORIGIN'] ??= 'http://localhost:5173';
