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
// أوامر CLI (src/cli) تستعمل واجهة المنصة العامة فقط: الوحدة وخدمة المدارس، لا Kysely المنصة.
const PLATFORM_EXCEPT_PUBLIC = {
  regex: '(^|/)platform/(?!(platform\\.module|platform-tenants\\.service)\\.js$)',
  message: PLATFORM_MESSAGE,
};
// طبقة قاعدة الهوية (school_auth): password_hash والجلسات. خاصة بـ src/modules/auth (الخطوة 02a).
const AUTH_INTERNAL = {
  regex: '(^|/)auth/internal/',
  message:
    'src/modules/auth/internal خاص بـ AuthModule (دور school_auth): استعمل @CurrentAuth/@CurrentTenantId.',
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

  // api: حدود الوصول لقاعدة البيانات (الخطوتان 01 و02a). يكررها اختبار src/architecture.spec.ts.
  // - وحدات الأعمال لا تصل إلى pg أو Kysely الخام أو مفاتيح الحقن الداخلية: TenantDatabase فقط.
  // - لا شيء خارج src/platform يستورد منه، إلا AppModule لـ platform.module.js وحده (وأوامر CLI).
  // - لا شيء خارج src/modules/auth يستورد من auth/internal (password_hash والجلسات).
  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/platform/**', 'apps/api/src/database/**', 'apps/api/src/app.module.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: RAW_DB_PATHS, patterns: [PLATFORM_ANY, RAW_DB_FILES, AUTH_INTERNAL] },
      ],
    },
  },
  {
    files: ['apps/api/src/modules/auth/**/*.ts'],
    ignores: ['apps/api/src/modules/auth/internal/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: RAW_DB_PATHS, patterns: [PLATFORM_ANY, RAW_DB_FILES] },
      ],
    },
  },
  {
    // مثل src/database: الوحيد خارجها المسموح له بـ create-pool وKysely (اتصال school_auth).
    files: ['apps/api/src/modules/auth/internal/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [PLATFORM_ANY] }] },
  },
  {
    files: ['apps/api/src/cli/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: RAW_DB_PATHS, patterns: [PLATFORM_EXCEPT_PUBLIC, RAW_DB_FILES, AUTH_INTERNAL] },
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
