import { defineConfig } from 'vitest/config';

// اختبارات التكامل: *.int-spec.ts داخل test، وتتصل بقاعدة الاختبار الحقيقية (TEST_DATABASE_URL).
// شغّلها من الجذر بـ `pnpm test:integration` (يرحّل قاعدة الاختبار أولاً).
export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.int-spec.ts'],
    setupFiles: ['./test/setup-env.ts'],
    // ملفات الاختبار تشترك في قاعدة واحدة، فتعمل واحداً بعد الآخر.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
