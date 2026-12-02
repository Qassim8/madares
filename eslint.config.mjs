import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const PLATFORM_MESSAGE =
  'مسار المنصة (src/platform) خاص بـ PlatformModule: لا تستورده خارجها (AppModule يستورد platform.module.js فقط).';
const PLATFORM_ANY = { regex: '(^|/)platform/', message: PLATFORM_MESSAGE };
const PLATFORM_EXCEPT_MODULE = {
  regex: '(^|/)platform/(?!platform\\.module\\.js$)',
  message: PLATFORM_MESSAGE,
};
const RAW_DB_MESSAGE =
  'لا وصول خام للقاعدة خارج src/database: استعمل TenantDatabase.withTenant (انظر docs/codebase-map.md).';
const RAW_DB_FILES = {
  regex: '(^|/)database/(create-pool|database\\.tokens)(\\.js)?$',
  message: RAW_DB_MESSAGE,
};
const RAW_DB_PATHS = [
  { name: 'pg', message: RAW_DB_MESSAGE },
  { name: 'kysely', importNames: ['Kysely', 'PostgresDialect'], message: RAW_DB_MESSAGE },
];

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'docs/**',
      '.claude/**',
    ],
  },

  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // لا any صريح في أي حزمة (قاعدة المشروع).
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        // لا نفرض import type على ما يُحقن في Nest (يحتاج metadata)؛ يكفي منع الاستيراد غير اللازم.
        { fixStyle: 'inline-type-imports', disallowTypeAnnotations: false },
      ],
    },
  },

  // api: Node + Vitest
  {
    files: ['apps/api/**/*.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.vitest } },
  },

  // api: حدود الوصول لقاعدة البيانات (الخطوة 01). يكررها اختبار src/architecture.spec.ts.
  // - وحدات الأعمال لا تصل إلى pg أو Kysely الخام أو مفاتيح الحقن الداخلية: TenantDatabase فقط.
  // - لا شيء خارج src/platform يستورد منه، إلا AppModule لـ platform.module.js وحده.
  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/platform/**', 'apps/api/src/database/**', 'apps/api/src/app.module.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: RAW_DB_PATHS, patterns: [PLATFORM_ANY, RAW_DB_FILES] },
      ],
    },
  },
  {
    files: ['apps/api/src/database/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [PLATFORM_ANY] }] },
  },
  {
    files: ['apps/api/src/app.module.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: RAW_DB_PATHS, patterns: [PLATFORM_EXCEPT_MODULE, RAW_DB_FILES] },
      ],
    },
  },

  // web: المتصفح + قواعد React Hooks
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    extends: [reactHooks.configs.flat.recommended],
  },

  // ملفات JS الخام (إعدادات): بلا فحص أنواع
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },

  // آخر شيء: تعطيل قواعد التنسيق المتعارضة مع Prettier
  eslintConfigPrettier,
);
