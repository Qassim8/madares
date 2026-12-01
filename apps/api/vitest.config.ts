import { defineConfig } from 'vitest/config';

// اختبارات الوحدة: *.spec.ts داخل src (لا تحتاج قاعدة بيانات). الإعداد على نهج قالب Nest 12 الرسمي.
export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.spec.ts'],
  },
});
