# STEP-01 — أساس عزل المدارس في قاعدة البيانات

> **المرحلة:** P1 (الخطوة 01 في `docs/roadmap.md`)  
> **الحالة:** منفّذة، بانتظار المراجعة والـ commit  
> **المتطلبات المغطاة:** 7.1، 7.7، 8.1 (`tenants` فقط)، 13.1 (اختبار عدم تجاوز RLS)  
> **آخر تحديث:** 2026-12-02 (بعد المراجعة)

## 1. المشكلة والقيمة

أي استعلام من التطبيق يجب أن يرى ويعدّل بيانات مدرسة واحدة فقط، حتى لو نسي المطور شرط `tenant_id`. الضمان في قاعدة البيانات (RLS) لا في الكود.

## 2. الأدوار والصلاحيات

لا صلاحيات تطبيق في هذه الخطوة (المصادقة في الخطوة 02). أدوار قاعدة البيانات:

| الدور | الخصائص | يُستعمل في |
|---|---|---|
| `school_owner` | يملك القاعدة وschema public والجداول. ليس superuser، NOBYPASSRLS | dbmate فقط (`MIGRATION_DATABASE_URL`) |
| `school_app` | لا يملك شيئاً، ليس superuser، NOBYPASSRLS، لا DDL ولا TEMP | Nest (`DATABASE_URL`) |
| `school_platform` | مثل `school_app`، وصلاحيته على `tenants` وحده (SELECT/INSERT، وUPDATE لـ name/status/default_timezone) | `PlatformModule` (`PLATFORM_DATABASE_URL`، pool = 2) |

## 3. القواعد المطبقة

- 7.1 / 7.7: التطبيق بدور غير مالك وغير superuser؛ ENABLE + FORCE RLS؛ السياق بـ `set_config(..., true)` داخل معاملة؛ غياب السياق = صفر صفوف؛ مفاتيح مركبة `(tenant_id, id)`.
- `tenant_id` مدخل لـ `withTenant` الآن؛ ربطه بالجلسة الموثقة في الخطوة 02.

## 4. البيانات المتأثرة

| الجدول | جديد / تعديل | الأعمدة والقيود المهمة |
|---|---|---|
| `tenants` | جديد | `id` uuid، `name` غير فارغ، `slug` فريد (`^[a-z0-9]+(-[a-z0-9]+)*$`، 3–50)، `status` active/suspended، `default_timezone` اسم IANA (trigger)، `created_at`، `updated_at` (trigger) |

- **الترحيل:** `db/migrations/20261202000000_tenant_isolation_foundation.sql`.
- **الدوال:** `app_current_tenant_id()`، `app_enable_tenant_isolation(regclass)` (للمالك فقط، SECURITY INVOKER)، `app_set_updated_at()`، `app_validate_tenant_timezone()`.
- **سياسات RLS على `tenants`:** `tenant_self_read` (SELECT لـ PUBLIC: `id = app_current_tenant_id()`)، و`platform_manage` (لـ `school_platform`: كل الصفوف).
- **الصلاحيات الافتراضية:** كل جدول جديد ينشئه `school_owner` يحصل `school_app` فيه على SELECT/INSERT/UPDATE/DELETE تلقائياً (لا TRUNCATE). الدوال الجديدة بلا EXECUTE لأحد إلا بمنح صريح.
- **الأدوار:** `db/init/01-roles.sql` (Docker init، يمكن إعادة تشغيله يدوياً).

## 5. واجهات API

لا شيء. `PlatformTenantsService` (createTenant، findBySlug) بلا endpoint حتى الخطوة 02.

## 6. الواجهة

لا شيء.

## 7. السيناريوهات

**الأساسي:** خدمة أعمال تستدعي `tenantDb.withTenant(tenantId, (trx) => ...)`؛ كل استعلام داخلها يرى بيانات المدرسة وحدها.

**البديلة وحالات الفشل:**
- `tenantId` ليس uuid ← `TenantContextError` قبل أي اتصال.
- `withTenant` داخل `withTenant` (حتى عبر نسخة أخرى) ← `TenantContextError` (AsyncLocalStorage).
- خطأ داخل الدالة ← تراجع المعاملة كاملة وزوال السياق.
- استعلام دون سياق ← صفر صفوف، والإدراج يُرفض.

## 8. معايير القبول

- [x] كل اختبارات القسم 6 من البرومبت تنجح، مع الاختبارات السابقة (بعد المراجعة: تكامل 78، وحدة api 30، web 4، e2e 1)
- [x] التطبيق يعمل بدور `school_app` (مؤكد من `pg_stat_activity`)، والترحيلات بدور `school_owner`، ويرفض الإقلاع بأي دور يتجاوز العزل
- [x] من مستودع نظيف: README كافٍ، وCI يشغّل خدمة compose نفسها بسكربت الأدوار نفسه (لم يُشغَّل CI فعلياً بعد: لا push)
- [x] lint وformat:check وtypecheck وtest وtest:integration وbuild تنجح
- [x] مدرسة A لا تقرأ ولا تكتب ولا تحذف سجلات B (على جدول تجريبي يتبع النمط)

## 9. الاختبارات

- **Unit:** `src/database/tenant-id.spec.ts` (صيغة uuid)، `src/database/role-safety.spec.ts` (البوابة: الحفظ، والرفض الدائم، وإعادة المحاولة عند تعذر الاتصال)، `src/architecture.spec.ts` (لا استيراد من `src/platform` خارج PlatformModule إلا `app.module.ts` ← `platform.module.js`؛ لا `pg` ولا `create-pool` ولا `database.tokens` خارج database/platform).
- **Integration:**
  - `test/tenant-isolation.int-spec.ts`: SELECT/UPDATE/DELETE/INSERT عبر المدارس، دون سياق، سياق غير صالح، تسرب الاتصال (pool = 1، نفس `pg_backend_pid`)، التراجع، التداخل، المفتاح المركب.
  - `test/db-roles.int-spec.ts`: خصائص الأدوار والملكية، رفض DDL وTEMP و`row_security = off`.
  - `test/rls-guard.int-spec.ts`: **الحارس** (انظر الخريطة)، مع اختبارات تثبت أنه يكشف المخالفات: سياسة FOR SELECT USING (true)، وسياسة USING صحيح مع WITH CHECK (true)، وسياسة لدور محدد، ومفتاح أجنبي عادي أو مركب خاطئ، وUNIQUE دون tenant_id (قيد، فهرس، تعبيري، INCLUDE)، مع حالات قبول للأنماط الصحيحة وسياسة RESTRICTIVE.
  - `test/startup-role-check.int-spec.ts`: الإقلاع يُرفض إن كان `DATABASE_URL` أو `PLATFORM_DATABASE_URL` بدور المالك، و`withTenant` بدور المالك يُرفض قبل أي استعلام.
  - `test/platform-tenants.int-spec.ts`: إنشاء المدرسة عبر حقن Nest، قيود slug والمنطقة الزمنية، منع تعديل slug والحذف، منع `school_app`، حجم pool = 2.
- **مساعدات قابلة لإعادة الاستعمال:** `test/support/tenants.ts` (`createTenantPair()`)، `test/support/db.ts`، `test/support/isolation-tables.ts`.

## 10. خارج النطاق

المستخدمون، المصادقة، الصلاحيات، الفروع، أي endpoint أو شاشة، Redis.

## 11. أسئلة مفتوحة وقرارات

| المعرف | السؤال / القرار | الحالة |
|---|---|---|
| D-01 | عمليات المنصة بدور منفصل `school_platform` وKysely منفصل (الخيار أ)، لا SECURITY DEFINER | قرار مالك المنتج |
| D-02 | `slug`: الصيغة أعلاه وطول 3–50، CHECK في القاعدة. لا يُعدَّل بعد الإنشاء (لا صلاحية UPDATE عليه) | قرار مالك المنتج (الثبات: قراري) |
| D-03 | قيمة سياق غير صالحة كـ uuid ترمي خطأ تحويل (لا تعرض شيئاً)؛ الغياب = صفر صفوف | قراري، معلن في الخطة |
| D-04 | `school_owner` بلا BYPASSRLS؛ ترحيلات البيانات العابرة للمدارس تحتاج قراراً لاحقاً | مؤجل (دين تقني في الخريطة) |
| D-05 | `default_timezone` بلا قيمة افتراضية، ويُتحقق منه مقابل `pg_timezone_names` بـ trigger | قراري، معلن في الخطة |
| D-06 | CI يشغّل `docker compose up postgres-test` بدل `services:` لتطابق الأدوار | قراري، معلن في الخطة |
| D-07 | المراجعة: الحارس يفرض المفاتيح الأجنبية المركبة، والسياسات PERMISSIVE القياسية حصراً، ومنع UNIQUE دون tenant_id | قرار المراجعة |
| D-08 | المراجعة: فحص دور الاتصال عند الإقلاع يوقف التطبيق. القاعدة المتوقفة عند الإقلاع لا توقفه (حفاظاً على سلوك الخطوة 00)، والفحص يُؤجَّل إلى ما قبل أول استعلام | الفحص: قرار المراجعة. سلوك القاعدة المتوقفة: قراري |
| D-09 | "يملك جداول" يشمل العضوية في دور مالكها (`pg_has_role ... MEMBER`)، لأن العضو يستطيع `SET ROLE` إلى المالك | قراري |

## 12. سجل التنفيذ

- [x] التحليل
- [x] التصميم — اعتمده مالك المنتج (الخيار أ + إضافات الحارس والتداخل وslug)
- [x] التنفيذ
- [x] التحقق
- [x] المراجعة (أربعة بنود أُصلحت)
- [x] التوثيق

**ما أُنجز:** كل ما سبق.

**ما بقي:** مراجعة إصلاحات المراجعة، وفتح الـ PR، ونتيجة CI على GitHub.
