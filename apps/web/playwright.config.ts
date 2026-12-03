import { defineConfig, devices } from '@playwright/test';
import { apiTestEnv } from './e2e/support/test-urls';

// منافذ e2e مستقلة عن منافذ التطوير (3000/5173) كي لا تتعارض مع `pnpm dev` الجاري.
const API_PORT = 3100;
const WEB_PORT = 4173;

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
        ...apiTestEnv(`http://localhost:${WEB_PORT}`),
        PORT: String(API_PORT),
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
