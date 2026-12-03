# خريطة الكود

> **الغرض:** أن تبدأ أي جلسة جديدة من هنا بدل استكشاف المستودع كاملاً. اقرأ هذا الملف، ثم افتح فقط الملفات التي تحتاجها المهمة.  
> **يُحدَّث:** في نهاية كل خطوة، ضمن مرحلة التوثيق. يبقى أقل من 150 سطراً: مؤشرات وأنماط، لا شرح.  
> **آخر خطوة مكتملة:** 04 الفرع الخفي والمستخدمون والأدوار وإعدادات المدرسة (بانتظار المراجعة والدمج)

## الحالة

| الخطوة            | الحالة | ملاحظة                                                                                    |
| ----------------- | ------ | ----------------------------------------------------------------------------------------- |
| 00–01 الأساس والعزل | منفّذة | أدوار القاعدة، `tenants`، نمط RLS، `withTenant`، الحارس. `docs/features/STEP-01-*.md`     |
| 02a–02b الهوية والأدوار | منفّذة | `school_auth`، المستخدمون والجلسات والدخول وCLI، الكتالوج، `roles`/`membership_roles`، `@RequirePermission`، منع التصعيد، معالجة طلبات الاستعادة. `docs/features/STEP-02a-*.md`، `STEP-02b-*.md` |
| 03 هيكل الواجهة   | منفّذة | الرموز والمكونات وعميل API والدخول وتغيير كلمة المرور واختيار المدرسة والهيكل العام. `docs/features/STEP-03-*.md` |
| 04 الفرع الخفي والإعدادات | منفّذة | `branches` وفرع رئيسي مخفي (DEC-020)، ترقيم المستخدمين، `settings.*`، أيام الدوام والعطلات، شاشات الإعدادات الأربع، DataTable. `docs/features/STEP-04-*.md` |

## الهيكل

```
package.json            سكربتات الجذر (dev/build/test/lint/db:*) — pnpm workspaces
eslint.config.mjs       ESLint 10 (type-checked)، no-explicit-any = error، وحدود الوصول للقاعدة (no-restricted-imports)
docker-compose.yml      postgres-dev (5440، volume) و postgres-test (5441، tmpfs)، كلاهما يركّب db/init
.github/workflows/ci.yml  verify وe2e؛ كلاهما يشغّل `docker compose up postgres-test` (الأدوار نفسها)
db/init/01-roles.sql    إنشاء الأدوار الأربعة وملكية القاعدة (Docker init عند أول تهيئة فقط)
db/migrations/          ترحيلات SQL خام لـ dbmate، تعمل بدور school_owner
packages/shared/src/    api.ts (ERROR_CODES...)، permissions.ts (الكتالوج وDEFAULT_ROLES)، iam.ts (أنواع المستخدمين والأدوار)
apps/api/src/           (NestJS 12، ESM — الاستيراد النسبي بامتداد .js)
  main.ts / app.module.ts / app.setup.ts   الإقلاع، تجميع الوحدات، الإعداد المشترك مع الاختبارات
  config/               app-config.ts (zod + AppConfig)، config.module.ts (APP_CONFIG)، load-env-file.ts
  database/             اتصال school_app — يُصدِّر TenantDatabase وDatabaseHealth فقط
    tenant-database.ts  withTenant (البوابة الوحيدة لبيانات المدارس)، كشف التداخل بـ AsyncLocalStorage
    tenant-id.ts        assertTenantId (صيغة uuid) وTenantContextError
    role-safety.ts      فحص دور الاتصال عند الإقلاع وقبل أول استعلام (RoleSafetyGate)
    database.types.ts   Database (أنواع الجداول)، TenantTransaction، Tenant
    create-pool.ts / database.tokens.ts   داخليان: Kysely+pg، ومفتاح APP_KYSELY (غير مُصدَّر)
  platform/             اتصال school_platform (pool = 2): PlatformModule وPlatformTenantsService. بلا endpoint
  common/               app.exception.ts، error-body.ts، all-exceptions.filter.ts، pino-options.ts
  common/zod-validation.pipe.ts   ZodValidationPipe (VALIDATION_FAILED)؛ request-schemas.ts (reason، reasonBody)
  modules/health/       controller + service + module — النموذج المرجعي لأي وحدة
  modules/auth/         AuthModule (@Global): CsrfGuard ثم AuthGuard كـ APP_GUARD، controller، الخدمات
    auth.decorators.ts  @Public، @AllowDuringPasswordChange، @CurrentAuth، @CurrentTenantId — المُصدَّر للوحدات
    internal/           auth-db.ts (دور school_auth) وauth-store.ts (الاستعلامات) — خاص بـ modules/auth
    crypto/             argon2id، سياسة كلمة المرور، الكلمة المؤقتة، رمز الجلسة
    school-*.ts / platform-*.ts   (02b) إدارة العضويات وكلمات المرور بسياق مدرسة أو منصة؛ internal/admin-store.ts
  modules/access/       AccessModule (@Global): الحارسان، PermissionService، المزخرفات، RolesService/controller
  modules/branches/     BranchesModule (@Global): BranchesService.mainBranchId، SchoolProvisioningService (أدوار + فرع رئيسي)
  modules/users/        UsersController (صفحة paged: users-list-query.ts) وSchoolResetRequestsController فوق خدمات AuthModule
  modules/school/       GET /school، PUT /school/work-days، /school/holidays (settings.read|manage)
  modules/audit/        audit-log.ts: writeAuditLog/auditRow لـ audit_logs
  cli/                  main.ts + commands.ts: bootstrap، create-school، reset-platform-admin-password
  architecture.spec.ts  اختبار حدود الاستيراد (platform وDB الخام وauth/internal وcli)
apps/api/test/          *.int-spec.ts (تكامل)، setup-env.ts، create-test-app.ts
  support/              db.ts (asApp/asPlatform/asOwner/asAuth)، auth.ts (createTestUser، TestClient)، tenant-probe.ts، tenants.ts (createTenantPair)، isolation-tables.ts، rls-guard.ts، rbac.ts (createMember بصلاحيات، schoolClient، createRole)، routes.ts
apps/web/src/           (React 19 + Vite 8 + Tailwind 4) — انظر قسم «الواجهة» أدناه
apps/web/e2e/           smoke وauth-flow وsettings (Playwright)، support/seed.ts: تجهيز البيانات عبر خدمات الـ CLI
```

## الأنماط المعتمدة (اتبعها، لا تخترع بديلاً)

- **وحدة Nest جديدة:** انسخ `modules/health/` وسجّلها في `app.module.ts`. الاستيراد النسبي دائماً بـ `.js`.
- **الوصول للبيانات:** `@Inject(TenantDatabase) private readonly tenantDb: TenantDatabase` ثم `this.tenantDb.withTenant(tenantId, async (trx) => trx.selectFrom(...)...)`. دوال الأعمال تأخذ `trx: TenantTransaction`. لا شرط `tenant_id` يدوياً للقراءة (RLS تتولاه)، لكن الإدراج يضع `tenant_id` صراحة. لا `withTenant` داخل `withTenant` (يرمي خطأ): مرّر `trx`. Kysely الخام و`pg` ممنوعان خارج `src/database` و`src/platform` (ESLint + `architecture.spec.ts`).
- **نقطة نهاية جديدة:** محمية افتراضياً (AuthGuard عام)، و**كل نقطة مدرسية** تحمل `@RequirePermission('x.y')` (أو `@NoPermissionRequired('السبب')` نادراً)، وكل مسار `/api/platform` يحمل `@PlatformAdminOnly()`؛ يفرضه `test/permission-coverage.int-spec.ts`. `tenantId` من الجلسة فقط: `list(@CurrentTenantId() tenantId: string) { return this.tenantDb.withTenant(tenantId, …) }` (يرمي 403 `SCHOOL_NOT_SELECTED` إن لم تُختر مدرسة). لا `tenantId` من body/query/params. `@Public()` استثناء نادر، ويُضاف إلى `PUBLIC_ROUTES` في `test/auth-coverage.int-spec.ts`. الطلبات غير GET تحتاج `X-Requested-With: fetch`. الأجسام: `@Body(new ZodValidationPipe(schema))`.
- **جداول الهوية:** لا تُقرأ ولا تُكتب إلا من `modules/auth` (دور `school_auth`). وحدة تحتاج اسم مستخدم تستعمل `SchoolMembersDirectory.list(tenantId)` (يصدّرها AuthModule)، لا صلاحية لـ `school_app`. تعديل مستخدم آخر بسياق مدرسة يحتاج `setTargetUserContext` (`app.target_user_id`، لا `app.user_id`) وتسمح به القاعدة فقط إن كان توجيهه `school` لهذه المدرسة.
- **فحص برمجي للصلاحية:** `PermissionService` (عام): `has`/`assertIn(trx, …)`/`allowedScopes` (النطاقات لتصفية البيانات حسب الفرع لاحقاً). داخل معاملة تغيّر صلاحيات: `lockIn(trx, tenantId)` أولاً (قفل `access:<tenant>`)، ثم الفحص، ثم الكتابة. التدقيق: `writeAuditLog(trx, {tenantId, actorUserId, action, entityType, entityId, reason, before, after})`.
- **صلاحية جديدة في خطوة قادمة:** (1) أضفها إلى `PERMISSIONS` في `packages/shared/src/permissions.ts` (`module.action` أو `module.resource.action`، ووصف عربي). (2) إن كانت لدور افتراضي: أضفها إلى `DEFAULT_ROLES` **و**`CREATE OR REPLACE FUNCTION app_seed_default_roles()` في ترحيل الخطوة. (3) المدارس القائمة: في الترحيل نفسه `UPDATE roles SET permissions = …` للدور الافتراضي لكل مدرسة بنمط الزرع في `20261204000000_roles_permissions.sql` (NO FORCE على `tenants` لقراءة المعرفات، ثم FORCE، ثم سياق كل مدرسة)، ولا تلمس الأدوار المخصصة. اختبار `access-db-policies` يقارن الزرع بـ `DEFAULT_ROLES`.
- **نطاق جديد (branch/grade/route):** وسّع `membership_roles_scope_type_check` و`PermissionScopeType` و`toScope` في `effective-permissions.ts`، وأضف عموداً مولّداً بمفتاح مركب حقيقي (`branches` موجود منذ 04؛ نطاق `branch` مؤجل إلى 1.2، DEC-020): `branch_id uuid GENERATED ALWAYS AS (CASE WHEN scope_type = 'branch' THEN scope_id END) STORED` + `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id)`. **ومنع التصعيد يصبح على (الصلاحية + النطاق):** `canManageTarget` و`missingPermissions` في `access/escalation.ts` تقارنان الأسماء فقط الآن (صحيح لـ `tenant` وحده)؛ مع أي نطاق آخر يجب أن يساوي نطاقُ المنفذ نطاقَ الهدف أو يحتويه، وإلا أدار مدير فرع مستخدمي فرع آخر. فعّل الاختبارات المعلّقة (`it.skip`، الإصدار 1.2) في `escalation.spec.ts`.
- **مسار المنصة:** `src/platform` خاص بـ `PlatformModule`. لا يستورد منه أحد إلا `app.module.ts` و`cli/` (لـ `platform.module.js`؛ والـ CLI أيضاً `platform-tenants.service.js`). دور `school_platform` لا يرى إلا `tenants`.
- **جدول تابع لمدرسة (كل جدول تشغيلي)** (لا UNIQUE دون `tenant_id`: استعمل `UNIQUE (tenant_id, code)`):
  ```sql
  CREATE TABLE students (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants (id),
    branch_id uuid NOT NULL,                    -- إلزامي (DEC-020): يفرضه الحارس
    ...,
    UNIQUE (tenant_id, id),                     -- يمكّن المفاتيح المركبة
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id)
  );
  SELECT app_enable_tenant_isolation('students'); -- يتحقق من النمط ثم ENABLE+FORCE RLS وسياسة tenant_isolation
  -- ربط بين جدولين تابعين: مفتاح مركب، فلا يُربط سجل بسجل من مدرسة أخرى
  -- FOREIGN KEY (tenant_id, student_id) REFERENCES students (tenant_id, id)
  ```
  **`branch_id` إلزامي (DEC-020):** كل مدرسة لها فرع رئيسي مخفي، والقيمة الافتراضية في الخدمات `BranchesService.mainBranchId(trx)` (وحدة `modules/branches`، عامة)، ولا تُقبل من جسم الطلب قبل 1.2. المعفى بقرار مكتوب فقط: `BRANCH_EXEMPT_TABLES` في الحارس (هوية وصلاحيات وتدقيق وإعدادات مدرسة). مدرسة جديدة: `SchoolProvisioningService.provision` (أدوار + فرع). اختبارات المدارس: `createTestTenant`/`createTenantPair` يضيفان الفرع.
  الصلاحيات تأتي تلقائياً (DEFAULT PRIVILEGES: SELECT/INSERT/UPDATE/DELETE لـ `school_app`). **جدول مالي:** أضف `REVOKE DELETE ON <table> FROM school_app;`. `updated_at`: `CREATE TRIGGER ... BEFORE UPDATE ... EXECUTE FUNCTION app_set_updated_at()`. في `down`: `DROP TABLE` يكفي.
- **جدول عام (بلا tenant_id):** يحتاج قراراً صريحاً في خطة خطوته، ثم إضافته إلى `GLOBAL_TABLES` في `test/support/rls-guard.ts`. **دالة جديدة:** لا EXECUTE لأحد افتراضياً؛ امنحها صراحة. لا `SECURITY DEFINER` (الحارس يرفضه). view جديد: `WITH (security_invoker = true)`.
- **اختبار عزل لكل جدول جديد:** `const { a, b } = await createTenantPair()` ثم أثبت أن سياق A لا يقرأ ولا يعدّل ولا يحذف سجلات B، وأن INSERT بـ `tenant_id = B` يُرفض (`42501`). المثال الكامل: `test/tenant-isolation.int-spec.ts`.
- **الإعدادات:** `@Inject(APP_CONFIG) config: AppConfig`. متغير جديد = مخطط zod في `config/app-config.ts` و`.env.example`. **الأخطاء:** `throw new AppException(status, ERROR_CODES.X, 'message')`. رمز جديد = `ERROR_CODES` في `packages/shared` ثم ترجمته في `web/src/i18n/ar/errors.ts`. لا stack trace في الاستجابة.
- **نوع مشترك بين api وweb:** في `packages/shared/src` ثم `pnpm build:shared` (سكربتات الجذر تفعلها تلقائياً). **ترحيل جديد:** `pnpm db:new <name>` ثم `-- migrate:up` و`-- migrate:down` بـ SQL خام. يعمل بدور `school_owner`.
- **اختبار وحدة (api):** `src/**/*.spec.ts`. **تكامل:** `test/*.int-spec.ts` (تسلسلي)، بأدوار `TEST_DATABASE_URL` (app) و`TEST_PLATFORM_DATABASE_URL` و`TEST_MIGRATION_DATABASE_URL` (DDL الجداول التجريبية فقط). الدوال العامة (`describe`/`it`/`expect`/`vi`) متاحة بلا استيراد. **اختبار web:** `src/**/*.test.{ts,tsx}` (Vitest + Testing Library؛ `src/test/render.tsx`: `mockApi` وrenderApp). **e2e:** `apps/web/e2e/*.spec.ts` (يتطلب `pnpm build`).
- **منافذ:** api 3000، web 5173؛ e2e 3100 و4173؛ القواعد 5440 و5441. قاعدة الاختبار على tmpfs: تُفرَّغ عند إعادة إنشاء الحاوية، والمدارس التجريبية تبقى بين التشغيلات (slug عشوائي).

## الواجهة (apps/web/src)

- **الرموز:** `styles/tokens.css` وحده (ألوان، حواف). `index.css` يربطها بأصناف Tailwind (`bg-primary`، `text-muted`، `bg-platform`). لا لون داخل مكون. تغيير الأساسي = سطر واحد.
- **المكونات:** `components/ui/` (Button, Input, FormField, Card, PageHeader, EmptyState, ErrorState, Skeleton, ConfirmDialog (سبب اختياري/إلزامي وخطأ)، FormDialog (`noValidate`)، SecretDialog، Notice، StatusBadge، OneTimeSecret، MoneyAmount، **DataTable**) بأسلوب shadcn فوق Radix، و`components/layout/` (AppShell، الترويسة، محدد المدرسة، قائمة المستخدم). المال يُعرض بـ `MoneyAmount` فقط (مبلغ نص + decimal.js).
- **RTL:** `DirectionProvider` في `main.tsx`، و`dir="rtl"` على html. أصناف منطقية فقط، ويفرض ذلك `physical-classes.test.ts`. الأيقونات الاتجاهية `rtl:rotate-180`.
- **الرسائل:** `i18n/ar/*.ts` و`t('auth.login.title')` مكتوبة النوع. ترجمات أكواد الخطأ `i18n/ar/errors.ts`. لا نص عربي داخل المكونات.
- **API:** `lib/api.ts` (fetch الوحيد: cookie وX-Requested-With وApiError) و`lib/auth-api.ts`. حالة المستخدم `useMe()` (`lib/auth/session.ts`، مفتاح `['me']`)، ويقرؤها المحمي عبر `useRequiredMe()`.
- **الجلسة:** `resetSession(queryClient, me)` عند الدخول والخروج واختيار المدرسة وتبديلها وأي 401: يلغي الطلبات ويحذف كل الـ queries عدا `me` ثم يضع قيمته. لا تستعمل `queryClient.clear()` وحده (تبقى المراقبات على query محذوفة). أخطاء 401 وPASSWORD_CHANGE_REQUIRED وSCHOOL_NOT_SELECTED تُعالج مركزياً في `AuthErrorBridge`. `safeReturnTo` لكل returnTo.
- **الحارسات:** `app/guards.tsx` (SessionBoot ← RequireSession ← RequireSchool أو RequirePlatformAdmin). `/status` عامة.
- **إضافة شاشة في خطوة قادمة:** صفحة في `pages/`، و`<Route>` داخل مجموعة RequireSchool في `app/App.tsx`، وعنصر قائمة في `config/nav.ts` (`permission` للإخفاء فقط: `me.permissions` بالاسم دون نطاق، والخادم هو القرار)، ورسائلها في `i18n/ar/`.
- **DataTable** (`ui/data-table.tsx`): جدول واحد يتحول بطاقات على الهاتف (`data-label`)، ترقيم وبحث (300ms) وفرز من الخادم، `rowActions`. **الميزات:** `features/{users,roles,resets,school}/` وطبقة API في `lib/settings-api.ts`. الكلمة المؤقتة: `useSecretMutation` (`gcTime: 0` + `reset()`) وتعيش في حالة الصفحة ثم `SecretDialog`. `RequireCan` (`guards.tsx`) لحماية المسار بصلاحية. لا ذكر للفروع في الواجهة (`i18n/no-branches.test.ts`).
- **لقطات المراجعة:** `docs/design/screens/step-03/` و`step-04/` (يولّدها e2e).

## أدوار قاعدة البيانات

| الدور             | متغير الاتصال            | الصلاحيات                                                                           |
| ----------------- | ------------------------ | ----------------------------------------------------------------------------------- |
| `school_owner`    | `MIGRATION_DATABASE_URL` | يملك القاعدة والجداول. dbmate فقط. NOBYPASSRLS (يخضع لـ FORCE)                      |
| `school_app`      | `DATABASE_URL`           | CRUD على الجداول التابعة (RLS)، SELECT على `tenants` (صف مدرسته). لا DDL ولا TEMP. لا شيء على جداول الهوية؛ SELECT فقط على `school_memberships` و`membership_roles`، INSERT فقط على `audit_logs`، و`roles` بلا UPDATE إلا `name/description/permissions` |
| `school_platform` | `PLATFORM_DATABASE_URL`  | `tenants` فقط: SELECT/INSERT وUPDATE(name, status, default_timezone). لا حذف        |
| `school_auth`     | `AUTH_DATABASE_URL`      | جداول الهوية فقط (`AuthModule`). العضويات والمدارس عبر `app.user_id`، والهدف الإداري عبر `app.target_user_id`. الكاتب الوحيد لـ `membership_roles` وحالة العضوية. انظر STEP-02a §2 وSTEP-02b §4 |

## الجداول الموجودة

| الجدول    | الخطوة | ملاحظة                                                                                   |
| --------- | ------ | ---------------------------------------------------------------------------------------- |
| `tenants` | 01     | عام (بلا tenant_id). RLS: `tenant_self_read` لكل الأدوار، `platform_manage` للمنصة، `auth_member_tenants` لـ school_auth |
| `users`، `sessions`، `password_reset_requests`، `auth_audit_logs`، `auth_rate_limits` | 02a | عامة، لـ `school_auth` وحده. التدقيق للإضافة فقط (trigger). 02b: RLS على الثلاثة الأولى (بلا سياق مدرسة كما 02a؛ بسياقها أعضاؤها فقط) |
| `school_memberships` | 02a | تابع. سياسة إضافية `auth_user_memberships` (SELECT لـ school_auth، مستخدم واحد) |
| `audit_logs` | 02a | تابع، للإضافة فقط (school_app وschool_auth: INSERT). لأحداث الأعمال |
| `branches` | 04 | تابع. فرع رئيسي واحد مخفي لكل مدرسة (`is_main`، فهرس فريد جزئي)؛ school_app: SELECT وINSERT للرئيسي فقط (RESTRICTIVE)، بلا UPDATE/DELETE. الدالة `app_ensure_main_branch`. بلا endpoint |
| `school_work_settings`، `school_holidays` | 04 | تابعان، **معفيان من `branch_id`** (إعدادات المدرسة كلها، DEC-020). أيام الدوام ISO 1=الاثنين..7=الأحد (الافتراضي [1,2,3,4,7]) |
| `roles`، `membership_roles` | 02b | تابعان. الافتراضية `system_key` لا تُحذف (RESTRICTIVE). الإسناد بنطاق (`tenant` فقط الآن). الدوال: `app_member_grants`، `app_permission_holders`، `app_seed_default_roles` |

## الحارس (`test/rls-guard.int-spec.ts` + `test/support/rls-guard.ts`)

يفحص `pg_catalog` بعد كل الترحيلات ويفشل إذا (القوائم المسموحة كلها فارغة، والإضافة إليها بقرار صريح):
- **جدول فيه `tenant_id`:** بلا ENABLE أو FORCE أو سياسة عزل قياسية، أو `tenant_id` يقبل NULL أو ليس FK إلى `tenants`، أو بلا `UNIQUE (tenant_id, id)`.
- **سياسة PERMISSIVE** على جدول تابع لا تطابق النمط تماماً: FOR ALL، TO PUBLIC، وUSING وWITH CHECK كلاهما `(tenant_id = app_current_tenant_id())`. السياسات تُجمع بـ OR، فأي سياسة أخرى توسّع الوصول. RESTRICTIVE مسموحة. الاستثناءات: `PERMISSIVE_POLICY_ALLOWLIST`.
- **مفتاح أجنبي** من جدول تابع إلى جدول تابع آخر لا يربط `tenant_id` بـ `tenant_id`، لأن فحص المفاتيح الأجنبية لا يخضع لـ RLS. المطلوب: `(tenant_id, x_id) → (tenant_id, id)`.
- **جدول تابع خارج `BRANCH_EXEMPT_TABLES`** بلا `branch_id uuid NOT NULL` ومفتاح مركب `(tenant_id, branch_id) → branches (tenant_id, id)` بالترتيب نفسه (DEC-020).
- **UNIQUE** (قيد أو فهرس، جزئي أو تعبيري) على جدول تابع لا يتضمن `tenant_id` في أعمدة المفتاح (أعمدة INCLUDE لا تُحسب)، عدا المفتاح الأساسي `(id)`. السبب: يكشف بيانات مدرسة أخرى عبر أخطاء التكرار. الاستثناءات: `UNIQUE_WITHOUT_TENANT_ALLOWLIST`.
- جدول عام خارج `GLOBAL_TABLES`؛ view بلا `security_invoker` أو materialized view؛ أي دالة `SECURITY DEFINER` في public.
- CREATE على public أو CREATE/TEMPORARY على القاعدة لأدوار التشغيل الثلاثة؛ TRUNCATE/TRIGGER/REFERENCES لها؛ صلاحية لـ `school_platform` على غير `tenants`؛ صلاحيات `school_app` و`school_auth` على جداول الهوية تختلف عن القائمة المعتمدة.

## فحص الإقلاع (`database/role-safety.ts`)

`DatabaseModule` و`PlatformModule` و`AuthModule` تفحص دور `DATABASE_URL` و`PLATFORM_DATABASE_URL` و`AUTH_DATABASE_URL` في `onApplicationBootstrap`. الشروط: ليس superuser، وبلا BYPASSRLS، ولا يملك أي جدول في public ولا هو عضو في دور مالكه. الدور المخالف يوقف الإقلاع برسالة واضحة (`main.ts`: exit 1)، فهو يحمي الإنتاج حيث لا تعمل الاختبارات. القاعدة المتوقفة لا توقف الإقلاع (سلوك الخطوة 00)؛ عندها يُؤجَّل الفحص، و`RoleSafetyGate` يمنع أي استعلام (`withTenant`، `ping`، خدمة المنصة) قبل نجاحه.

## الصلاحيات المعرّفة

`users.read`، `users.manage`، `users.reset_password`، `roles.read`، `roles.manage`، `settings.read`، `settings.manage` (للمدير العام الاثنتان؛ لمدير الفرع القراءة فقط؛ الأوصاف والأدوار الافتراضية في STEP-02b §2). المالك يملك الكل ضمناً؛ العضوية المعطلة لا شيء؛ `is_platform_admin` لمسارات `/api/platform` فقط. `GET /api/auth/me` يعيد `permissions` للمدرسة المختارة (للإخفاء في الواجهة فقط). **أدوار مخفية في الإصدار 1:** `HIDDEN_SYSTEM_ROLES_UNTIL_1_2` في shared (`branch_manager`، DEC-021): لا يظهر في `GET /api/roles`، والإسناد 400 `ROLE_NOT_ASSIGNABLE`؛ يبقى في القاعدة والبذر.

## ملاحظات وديون تقنية مؤجلة

- **ترقيم المستخدمين (04):** يتم في الخدمة (`pageMembers`) بعد تحميل كل أعضاء المدرسة عبر `SchoolMembersDirectory`، ويجب نقله إلى SQL إذا تجاوزت مدرسة 500 عضو.
- **ترحيلات البيانات العابرة للمدارس:** `school_owner` بلا BYPASSRLS ويخضع لـ FORCE، فلا يرى صفوف الجداول التابعة دون سياق. النمط المعتمد (02b، D-5): ضبط السياق لكل مدرسة داخل الترحيل (المثال في `20261204000000_roles_permissions.sql`).
- **`platform:create-school`** غير ذري (مقبول لأداة تهيئة؛ التهيئة نفسها `provision` ذرية وآمنة للإعادة). **الجداول العامة القادمة** (مثل `currencies` في الخطوة 05) تُضاف إلى `GLOBAL_TABLES` في الحارس بقرار صريح في خطة خطوتها. **تنظيف مؤجل (D-15):** الجلسات المنتهية والملغاة وصفوف `auth_rate_limits` القديمة لا تُحذف (لا DELETE لأي دور تشغيل). يحتاج مهمة صيانة بقرار.
- **الأدوات:** Vitest في api بلا SWC (عند مشكلة metadata أضف `unplugin-swc`، ولا يفحص الأنواع). TypeScript مثبّت 6.0.3 (`typescript-eslint` يقبل أقل من 6.1). Node `engines >=24` وCI على 24. `allowBuilds` يرفض `@parcel/watcher`. PostgreSQL 19 في Docker وCI (تحقق من إصدار الاستضافة). e2e يحتاج `playwright install chromium` أول مرة.
- **لم يُضف بعد:** helmet، إخفاء `X-Powered-By`، أنواع القاعدة المولّدة، Redis، PWA. ترقية البيئات القديمة (قبل 01 أو 02a): README.
