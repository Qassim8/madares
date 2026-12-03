import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// روابط قاعدة الاختبار: من البيئة، ثم من apps/api/.env، ثم قيم docker-compose الافتراضية.
const DEFAULT_TEST_URLS = {
  TEST_DATABASE_URL:
    'postgres://school_app:school_app_dev@localhost:5441/school_test?sslmode=disable',
  TEST_PLATFORM_DATABASE_URL:
    'postgres://school_platform:school_platform_dev@localhost:5441/school_test?sslmode=disable',
  TEST_AUTH_DATABASE_URL:
    'postgres://school_auth:school_auth_dev@localhost:5441/school_test?sslmode=disable',
} as const;

export function resolveTestUrl(name: keyof typeof DEFAULT_TEST_URLS): string {
  const fromEnv = process.env[name];
  if (fromEnv) return fromEnv;
  const apiEnvPath = new URL('../../../api/.env', import.meta.url);
  if (existsSync(apiEnvPath)) {
    const parsed = parseEnv(readFileSync(apiEnvPath, 'utf8'));
    const value = parsed[name];
    if (value) return value;
  }
  return DEFAULT_TEST_URLS[name];
}

/** بيئة الـ API/الـ CLI على قاعدة الاختبار (للخادم ولمساعد التجهيز معاً). */
export function apiTestEnv(webOrigin: string): Record<string, string> {
  return {
    NODE_ENV: 'test',
    LOG_LEVEL: 'warn',
    WEB_ORIGIN: webOrigin,
    DATABASE_URL: resolveTestUrl('TEST_DATABASE_URL'),
    PLATFORM_DATABASE_URL: resolveTestUrl('TEST_PLATFORM_DATABASE_URL'),
    AUTH_DATABASE_URL: resolveTestUrl('TEST_AUTH_DATABASE_URL'),
  };
}
