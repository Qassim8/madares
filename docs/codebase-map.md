# خريطة الكود

> **الغرض:** أن تبدأ أي جلسة جديدة من هنا بدل استكشاف المستودع كاملاً. اقرأ هذا الملف، ثم افتح فقط الملفات التي تحتاجها المهمة.  
> **يُحدَّث:** في نهاية كل خطوة، ضمن مرحلة التوثيق. يبقى أقل من 150 سطراً: مؤشرات وأنماط، لا شرح.  
> **آخر خطوة مكتملة:** 00 الأساس والبيئة (بانتظار المراجعة والـ commit)

## الحالة

| الخطوة            | الحالة | ملاحظة                                                                                |
| ----------------- | ------ | ------------------------------------------------------------------------------------- |
| 00 الأساس والبيئة | منفّذة | api وweb وdb وCI تعمل. لا ميزة أعمال. بانتظار المراجعة (انظر الديون التقنية أدناه)     |
| 01 فما بعد        | —      | —                                                                                     |

## الهيكل

```
package.json            سكربتات الجذر (dev/build/test/lint/db:*) — pnpm workspaces
pnpm-workspace.yaml     apps/* و packages/* ، وallowBuilds لسكربتات التثبيت
tsconfig.base.json      strict + noUncheckedIndexedAccess، ترثه كل الحزم
eslint.config.mjs       ESLint 10 (type-checked) لكل المستودع، no-explicit-any = error
docker-compose.yml      postgres-dev (5440، volume) و postgres-test (5441، tmpfs)
.github/workflows/ci.yml  job: verify (lint,format,typecheck,test,integration,build) و job: e2e
db/migrations/          ترحيلات SQL خام لـ dbmate (الأول: pgcrypto فقط)
packages/shared/src/    api.ts: API_PREFIX وERROR_CODES وApiErrorBody وHealthResponse (يُبنى إلى dist)
apps/api/src/           (NestJS 12، ESM — الاستيراد النسبي بامتداد .js)
  main.ts               loadEnvFile ثم loadConfig (يتوقف برسالة واضحة) ثم NestFactory
  app.module.ts         يجمع الوحدات + AllExceptionsFilter عبر APP_FILTER
  app.setup.ts          configureApp: logger، بادئة /api، CORS، shutdown hooks (يستعمله main والاختبارات)
  config/               app-config.ts (zod + AppConfig + ConfigError)، config.module.ts (APP_CONFIG)، load-env-file.ts
  database/             create-db.ts (Kysely+pg Pool)، database.module.ts (KYSELY + إغلاق الاتصال)، database.types.ts
  common/               app.exception.ts، error-body.ts (toErrorBody)، all-exceptions.filter.ts، pino-options.ts
  modules/health/       controller + service + module — النموذج المرجعي لأي وحدة
apps/api/test/          setup-env.ts، create-test-app.ts، *.int-spec.ts (تكامل مع قاعدة الاختبار)
apps/web/src/           (React 19 + Vite 8 + Tailwind 4)
  main.tsx              QueryClientProvider ثم App
  app/                  App.tsx (BrowserRouter)، query-client.ts
  pages/                StatusPage.tsx (الصفحة الوحيدة: حالة /api/health)
  lib/                  api.ts (fetch + ApiError)، errors.ts (رمز الخطأ ← رسالة عربية)
  index.css             Tailwind + خط IBM Plex Sans Arabic محلي (@fontsource)
apps/web/e2e/           smoke.spec.ts (Playwright)
```

## الأنماط المعتمدة (اتبعها، لا تخترع بديلاً)

- **وحدة Nest جديدة:** انسخ `modules/health/` (`<name>.module.ts` + `controller` + `service`) وسجّلها في `app.module.ts`. الاستيراد النسبي دائماً بـ `.js`.
- **الوصول للقاعدة:** `@Inject(KYSELY) private readonly db: Db` (من `database/database.module.ts`). SQL عبر Kysely، لا ORM.
- **الإعدادات:** `@Inject(APP_CONFIG) config: AppConfig`. متغير جديد = أضفه إلى مخطط zod في `config/app-config.ts` وإلى `.env.example`.
- **الأخطاء:** `throw new AppException(status, ERROR_CODES.X, 'message')`. رمز جديد = أضفه إلى `ERROR_CODES` في `packages/shared` ثم ترجمته العربية في `web/src/lib/errors.ts`. لا stack trace في الاستجابة أبداً.
- **نوع مشترك بين api وweb:** في `packages/shared/src` ثم `pnpm build:shared` (سكربتات الجذر تفعلها تلقائياً).
- **ترحيل جديد:** `pnpm db:new <name>` ثم اكتب `-- migrate:up` و`-- migrate:down` بـ SQL خام.
- **اختبار وحدة (api):** `src/**/*.spec.ts` (Vitest، `apps/api/vitest.config.ts`). **تكامل:** `test/*.int-spec.ts` (`vitest.integration.config.ts`، تسلسلي) عبر `createTestApp()`؛ يتصل بـ `TEST_DATABASE_URL` فقط. الدوال العامة (`describe`/`it`/`expect`/`vi`) متاحة بلا استيراد في api.
- **اختبار web:** `src/**/*.test.tsx` (Vitest + Testing Library، `fetch` عبر `vi.stubGlobal`). **e2e:** `apps/web/e2e/*.spec.ts`.
- **الواجهة:** خصائص Tailwind المنطقية فقط (`ms-/me-/ps-/pe-/text-start`)، ولا `left/right`. نصوص الواجهة عربية.
- **منافذ:** api 3000، web 5173 (التطوير)؛ e2e تستعمل 3100 و4173؛ القواعد 5440 و5441.

## الجداول الموجودة

| الجدول | الخطوة | ملاحظة                                                                |
| ------ | ------ | --------------------------------------------------------------------- |
| —      | 00     | لا جداول أعمال. ترحيل `20261201000000` يفعّل الامتداد `pgcrypto` فقط. |

## الصلاحيات المعرّفة

لا شيء بعد (المصادقة والصلاحيات في خطوة لاحقة).

## ملاحظات وديون تقنية مؤجلة

- **مستخدم القاعدة مالك:** `school` يُستعمل للترحيل وللتطبيق معاً. الخطوة التي تضيف RLS يجب أن تنشئ دوراً غير مالك للتطبيق (قاعدة العزل في CLAUDE.md).
- **Vitest في api بلا SWC:** على نهج قالب Nest 12 الرسمي (Vite 8 يتولى الـ decorators، وحقن الاعتماديات يعمل في اختبارات التكامل). Vitest لا يفحص الأنواع، وفحصها في `typecheck`. إن ظهرت مشكلة metadata مستقبلاً (مثل استيراد دائري) تُضاف `unplugin-swc`.
- **TypeScript مثبّت 6.0.3:** `typescript-eslint` يقبل أقل من 6.1، فلا ترقية إلى 7 قبل دعمه.
- **Node:** `engines >=24`، وCI على 24. يعمل محلياً على 26.
- **pnpm:** `allowBuilds` يرفض سكربت `@parcel/watcher` (يكفي الملف الجاهز). غيّره بـ `pnpm approve-builds` عند الحاجة.
- **PostgreSQL 19** في Docker وCI. تحقق من إصدار الاستضافة قبل الإنتاج.
- **e2e:** يحتاج `playwright install chromium` أول مرة (أو `PW_CHANNEL=msedge|chrome`).
- **لم يُضف بعد (خارج الخطوة):** تحقق مدخلات zod كـ pipe، ترويسات أمان (helmet)، إخفاء `X-Powered-By`، مخطط أنواع القاعدة المولّد، Redis، PWA، مكتبة المكونات (الخطوة 03).
- **قاعدة الاختبار** على tmpfs: تُفرَّغ عند إعادة تشغيل الحاوية، و`test:integration` يرحّلها في كل تشغيل.
