import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';

// منافذ e2e مستقلة عن منافذ التطوير (3000/5173) كي لا تتعارض مع `pnpm dev` الجاري.
const API_PORT = 3100;
const WEB_PORT = 4173;

// قاعدة الاختبار: من البيئة، ثم من apps/api/.env، ثم قيمة docker-compose الافتراضية.
function resolveTestDatabaseUrl(): string {
  const fromEnv = process.env['TEST_DATABASE_URL'];
  if (fromEnv) return fromEnv;
  const apiEnvPath = new URL('../api/.env', import.meta.url);
  if (existsSync(apiEnvPath)) {
    const parsed = parseEnv(readFileSync(apiEnvPath, 'utf8'));
    if (parsed['TEST_DATABASE_URL']) return parsed['TEST_DATABASE_URL'];
  }
  return 'postgres://school:school@localhost:5441/school_test?sslmode=disable';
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
        DATABASE_URL: resolveTestDatabaseUrl(),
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
