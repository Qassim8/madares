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

## الأوامر الأساسية

| الأمر                                       | الوظيفة                                                |
| ------------------------------------------- | ------------------------------------------------------ |
| `pnpm dev`                                  | تشغيل api وweb معاً                                     |
| `pnpm build`                                | بناء كل الحزم                                          |
| `pnpm lint` / `typecheck` / `format`        | ESLint / TypeScript / Prettier                         |
| `pnpm test`                                 | اختبارات الوحدة (api وweb)                             |
| `pnpm test:integration`                     | اختبارات التكامل على قاعدة الاختبار الحقيقية           |
| `pnpm test:e2e`                             | اختبار Playwright (يبني أولاً)                          |
| `pnpm db:up` / `db:migrate` / `db:rollback` | تشغيل القواعد / تطبيق الترحيلات / التراجع عن آخر ترحيل |
| `pnpm db:new <name>`                        | إنشاء ملف ترحيل جديد في `db/migrations`                |

قاعدة التطوير على المنفذ 5440 وقاعدة الاختبار على 5441 (لا تتعارضان مع PostgreSQL محلي على 5432).

أول مرة تشغّل فيها `pnpm test:e2e`: ثبّت المتصفح بـ `pnpm --filter @school/web exec playwright install chromium`.
لاستعمال متصفح مثبّت بدل التنزيل: `PW_CHANNEL=msedge` (أو `chrome`) قبل الأمر.
