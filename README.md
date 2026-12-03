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

## تجربة النظام محلياً (من الصفر حتى الدخول من المتصفح)

لا بريد ولا تسجيل ذاتي، فأول حساب يُنشأ من سطر الأوامر. من جذر المستودع، بالترتيب:

1. **الاعتماديات وملف البيئة:**

```powershell
pnpm install
Copy-Item apps/api/.env.example apps/api/.env
```

2. **قاعدة التطوير** (Docker يعمل) وتطبيق الترحيلات:

```powershell
pnpm db:up
pnpm db:migrate
```

3. **أنشئ مدرسة ومالكها.** الأمر يطبع **كلمة مرور مؤقتة مرة واحدة**؛ انسخها الآن:

```powershell
pnpm platform:create-school --name "مدرسة النموذج" --slug namozaj --timezone Asia/Riyadh --owner-email owner@example.test --owner-name "مالك المدرسة"
```

4. **(اختياري) مدير المنصة**، لتجربة صفحة المنصة والتبديل بينها وبين المدرسة:

```powershell
pnpm platform:bootstrap --email admin@example.test --name "مدير المنصة"
```

5. **شغّل النظام:**

```powershell
pnpm dev
```

6. **افتح المتصفح على http://localhost:5173** وادخل بالبريد `owner@example.test` وكلمة المرور المؤقتة من الخطوة 3.
   سيُطلب منك تغييرها فوراً (10 أحرف على الأقل وفيها حرف ورقم ورمز)، ثم تُفتح الصفحة الرئيسية لمدرستك.

- مدرسة واحدة تُفتح مباشرة؛ لمستخدم بأكثر من مدرسة شاشة اختيار.
- الكلمة المؤقتة ضاعت؟ لمدير المنصة: `pnpm platform:reset-admin-password --email admin@example.test`. للمالك أنشئ مدرسة جديدة ببريد آخر (إعادة تعيين المالك من واجهة المنصة تأتي في الخطوة 04p).
- حالة الخادم والقاعدة بلا دخول: http://localhost:5173/status
- لقطات للشاشات الحالية: `docs/design/screens/step-03/`.

## أدوار قاعدة البيانات

`pnpm db:up` ينشئ في كل حاوية أربعة أدوار تلقائياً (`db/init/01-roles.sql`)، ولكل منها متغير في `apps/api/.env`:

| الدور             | المتغير                  | الاستعمال                                       |
| ----------------- | ------------------------ | ----------------------------------------------- |
| `school_owner`    | `MIGRATION_DATABASE_URL` | الترحيلات فقط (`pnpm db:migrate`)، يملك الجداول |
| `school_app`      | `DATABASE_URL`           | التطبيق؛ ليس مالكاً ولا يتجاوز عزل المدارس (RLS) |
| `school_platform` | `PLATFORM_DATABASE_URL`  | عمليات مدير المنصة على جدول `tenants` فقط       |
| `school_auth`     | `AUTH_DATABASE_URL`      | الدخول والجلسات فقط؛ وحده يقرأ جداول المستخدمين |

ولقاعدة الاختبار النظائر نفسها بالبادئة `TEST_`. كلمات المرور في `docker-compose.yml` و`.env.example` للتطوير فقط.

**ترقية بيئة قديمة** (من قبل الخطوة 01، حين كان المستخدم `school`): الأدوار تُنشأ عند أول تهيئة للـ volume فقط، فأعد إنشاءه (يحذف بيانات التطوير):

```powershell
docker compose down -v
Copy-Item apps/api/.env.example apps/api/.env
pnpm db:up
pnpm db:migrate
```

**ترقية بيئة من قبل الخطوة 02a** (دون حذف البيانات): أضف متغيرات `AUTH_*` و`SESSION_*` من `.env.example` إلى `apps/api/.env`، ثم:

```powershell
docker compose up -d
pnpm db:roles
pnpm db:migrate
```

## التهيئة الأولى (مدير المنصة وأول مدرسة)

لا تسجيل ذاتي ولا بريد. الحسابات الأولى تُنشأ من سطر الأوامر على القاعدة المحددة في `apps/api/.env`.
كل أمر يطبع **كلمة مرور مؤقتة مرة واحدة**، صالحة 24 ساعة، ويُجبر صاحبها على تغييرها عند أول دخول. انسخها وسلّمها لصاحبها مباشرة؛ لا تُخزن إلا مجزأة ولا يمكن عرضها مرة ثانية.

```powershell
pnpm platform:bootstrap --email admin@example.test --name "مدير المنصة"
```

يُنشئ أول مدير منصة، ويرفض التشغيل إن وُجد مدير منصة من قبل.

```powershell
pnpm platform:create-school --name "مدرسة النموذج" --slug namozaj --timezone Asia/Riyadh --owner-email owner@example.test --owner-name "مالك المدرسة"
```

يُنشئ مدرسة ومالكها (البريد والـ slug يجب ألا يكونا مستعملين).

```powershell
pnpm platform:reset-admin-password --email admin@example.test
```

لمدير منصة نسي كلمته: كلمة مؤقتة جديدة، وفك القفل، وإنهاء كل جلساته.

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
| `pnpm db:roles`                             | إعادة تشغيل `db/init/01-roles.sql` على قاعدة التطوير (يضيف الأدوار الناقصة)  |

قاعدة التطوير على المنفذ 5440 وقاعدة الاختبار على 5441 (لا تتعارضان مع PostgreSQL محلي على 5432).

أول مرة تشغّل فيها `pnpm test:e2e`: ثبّت المتصفح بـ `pnpm --filter @school/web exec playwright install chromium`.
لاستعمال متصفح مثبّت بدل التنزيل: `PW_CHANNEL=msedge` (أو `chrome`) قبل الأمر.
