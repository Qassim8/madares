// يعمل قبل كل ملف اختبار تكامل: يوجّه التطبيق إلى قاعدة الاختبار حصراً.
import { loadEnvFile } from '../src/config/load-env-file.js';

loadEnvFile();

// الأدوار الثلاثة على قاعدة الاختبار: school_app (التطبيق)، school_platform، school_owner (DDL الاختبارات).
const REQUIRED = ['TEST_DATABASE_URL', 'TEST_PLATFORM_DATABASE_URL', 'TEST_MIGRATION_DATABASE_URL'];
const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length > 0) {
  throw new Error(
    `${missing.join(', ')} غير مضبوط. انسخ apps/api/.env.example إلى apps/api/.env وشغّل pnpm db:up.`,
  );
}

process.env['NODE_ENV'] = 'test';
process.env['DATABASE_URL'] = process.env['TEST_DATABASE_URL'];
process.env['PLATFORM_DATABASE_URL'] = process.env['TEST_PLATFORM_DATABASE_URL'];
// لا يُقرأ رابط المالك في التطبيق؛ يُزال كي لا يُستعمل بالخطأ إلا عبر test/support.
delete process.env['MIGRATION_DATABASE_URL'];
process.env['LOG_LEVEL'] = 'silent';
process.env['WEB_ORIGIN'] ??= 'http://localhost:5173';
