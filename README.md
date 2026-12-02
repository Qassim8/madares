# منصة إدارة المدارس

منصة SaaS متعددة المدارس والفروع لإدارة الطلاب والرسوم والتحصيل والحضور والترحيلات والرواتب.
التفاصيل الوظيفية في `docs/product/system-reference.md`، وخريطة الكود في `docs/codebase-map.md`.

## المتطلبات

- Node.js 24 أو أحدث (LTS)، وملف `.nvmrc` يحدد 24
- pnpm 12 (`npm i -g pnpm@12.25.1`)
- Docker (Docker Desktop) لتشغيل PostgreSQL

## التشغيل لأول مرة

```powershell
pnpm install
Copy-Item apps/api/.env.example apps/api/.env
pnpm db:up
pnpm db:migrate
pnpm dev
```

- الواجهة: http://localhost:5173
- الـ API: http://localhost:3000/api/health

(على Linux/macOS استعمل `cp apps/api/.env.example apps/api/.env`.)

## أدوار قاعدة البيانات

`pnpm db:up` ينشئ في كل حاوية ثلاثة أدوار تلقائياً (`db/init/01-roles.sql`)، ولكل منها متغير في `apps/api/.env`:

| الدور             | المتغير                  | الاستعمال                                       |
| ----------------- | ------------------------ | ----------------------------------------------- |
| `school_owner`    | `MIGRATION_DATABASE_URL` | الترحيلات فقط (`pnpm db:migrate`)، يملك الجداول |
| `school_app`      | `DATABASE_URL`           | التطبيق؛ ليس مالكاً ولا يتجاوز عزل المدارس (RLS) |
| `school_platform` | `PLATFORM_DATABASE_URL`  | عمليات مدير المنصة على جدول `tenants` فقط       |

ولقاعدة الاختبار النظائر نفسها بالبادئة `TEST_`. كلمات المرور في `docker-compose.yml` و`.env.example` للتطوير فقط.

**ترقية بيئة قديمة** (من قبل الخطوة 01، حين كان المستخدم `school`): الأدوار تُنشأ عند أول تهيئة للـ volume فقط، فأعد إنشاءه (يحذف بيانات التطوير):

```powershell
docker compose down -v
Copy-Item apps/api/.env.example apps/api/.env
pnpm db:up
pnpm db:migrate
```

## الأوامر الأساسية

| الأمر                                       | الوظيفة                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm dev`                                  | تشغيل api وweb معاً                                                           |
| `pnpm build`                                | بناء كل الحزم                                                                |
| `pnpm lint` / `typecheck` / `format`        | ESLint / TypeScript / Prettier                                               |
| `pnpm test`                                 | اختبارات الوحدة (api وweb)                                                   |
| `pnpm test:integration`                     | اختبارات التكامل على قاعدة الاختبار الحقيقية                                 |
| `pnpm test:e2e`                             | اختبار Playwright (يبني أولاً)                                                |
| `pnpm db:up` / `db:migrate` / `db:rollback` | تشغيل القواعد / تطبيق الترحيلات / التراجع عن آخر ترحيل (بدور `school_owner`) |
| `pnpm db:new <name>`                        | إنشاء ملف ترحيل جديد في `db/migrations`                                      |

قاعدة التطوير على المنفذ 5440 وقاعدة الاختبار على 5441 (لا تتعارضان مع PostgreSQL محلي على 5432).

أول مرة تشغّل فيها `pnpm test:e2e`: ثبّت المتصفح بـ `pnpm --filter @school/web exec playwright install chromium`.
لاستعمال متصفح مثبّت بدل التنزيل: `PW_CHANNEL=msedge` (أو `chrome`) قبل الأمر.
