import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';

// منافذ e2e مستقلة عن منافذ التطوير (3000/5173) كي لا تتعارض مع `pnpm dev` الجاري.
const API_PORT = 3100;
const WEB_PORT = 4173;

// روابط قاعدة الاختبار: من البيئة، ثم من apps/api/.env، ثم قيم docker-compose الافتراضية.
const DEFAULT_TEST_URLS = {
  TEST_DATABASE_URL:
    'postgres://school_app:school_app_dev@localhost:5441/school_test?sslmode=disable',
  TEST_PLATFORM_DATABASE_URL:
    'postgres://school_platform:school_platform_dev@localhost:5441/school_test?sslmode=disable',
  TEST_AUTH_DATABASE_URL:
    'postgres://school_auth:school_auth_dev@localhost:5441/school_test?sslmode=disable',
} as const;

function resolveTestUrl(name: keyof typeof DEFAULT_TEST_URLS): string {
  const fromEnv = process.env[name];
  if (fromEnv) return fromEnv;
  const apiEnvPath = new URL('../api/.env', import.meta.url);
  if (existsSync(apiEnvPath)) {
    const parsed = parseEnv(readFileSync(apiEnvPath, 'utf8'));
    const value = parsed[name];
    if (value) return value;
  }
  return DEFAULT_TEST_URLS[name];
}

const isCI = Boolean(process.env['CI']);

export default defineConfig({
  testDir: './e2e',
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      // PW_CHANNEL=msedge|chrome يستعمل متصفحاً مثبّتاً بدل تنزيل Chromium (اختياري محلياً).
      use: { ...devices['Desktop Chrome'], channel: process.env['PW_CHANNEL'] || undefined },
    },
  ],
  // يتطلب بناءً مسبقاً (`pnpm build`): الـ API من dist، والواجهة من معاينة البناء.
  webServer: [
    {
      command: 'node dist/main.js',
      cwd: '../api',
      url: `http://localhost:${API_PORT}/api/health`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'test',
        PORT: String(API_PORT),
        LOG_LEVEL: 'warn',
        WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
        DATABASE_URL: resolveTestUrl('TEST_DATABASE_URL'),
        PLATFORM_DATABASE_URL: resolveTestUrl('TEST_PLATFORM_DATABASE_URL'),
        AUTH_DATABASE_URL: resolveTestUrl('TEST_AUTH_DATABASE_URL'),
      },
    },
    {
      command: `pnpm exec vite preview --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
    },
  ],
});
