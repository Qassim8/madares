# STEP-02b — الأدوار والصلاحيات وإدارة المستخدمين ومعالجة طلبات الاستعادة

> **المرحلة:** P1  
> **الحالة:** مكتملة (بانتظار المراجعة والدمج)  
> **المتطلبات المغطاة:** القسم 4 و4.1، AUTH-002، AUTH-003، AUTH-003a، AUTH-003b (مسار المنصة)، AUTH-006، AUTH-007، 7.6، وقيود 02b في `STEP-02a-identity-sessions.md`  
> **آخر تحديث:** 2026-12-02

## 1. المشكلة والقيمة

قبل هذه الخطوة كانت المدرسة تعرف المالك وعضواً نشطاً فقط، بلا صلاحيات ولا إدارة مستخدمين ولا معالجة لطلبات "نسيت كلمة المرور". هذه الخطوة تضيف الأدوار القابلة للتهيئة وفحص الصلاحية على الخادم في كل طلب، وإنشاء المستخدمين وتعطيلهم، ومعالجة طلبات الاستعادة داخل المدرسة وعند مدير المنصة. API فقط؛ الشاشات في 03 و04.

## 2. الأدوار والصلاحيات

**الكتالوج** (`packages/shared/src/permissions.ts`، المرجع الوحيد):

| الصلاحية | الوصف |
|---|---|
| `users.read` | عرض أعضاء المدرسة وأدوارهم وحالاتهم |
| `users.manage` | إنشاء المستخدمين، وتعديل أدوارهم، وتعطيل عضوياتهم وتفعيلها |
| `users.reset_password` | معالجة طلبات الاستعادة، وإعادة التعيين المباشرة، وفك قفل الدخول |
| `roles.read` | عرض الأدوار وصلاحياتها والكتالوج |
| `roles.manage` | إنشاء الأدوار المخصصة وتعديلها وحذفها |

**الأدوار الافتراضية** (لكل مدرسة جديدة وقائمة، `is_system`، لا تُحذف، وصلاحياتها قابلة للتعديل). D-3:

| `system_key` | الاسم | الصلاحيات |
|---|---|---|
| `general_manager` | المدير العام | `roles.read`، `users.manage`، `users.read`، `users.reset_password` |
| `branch_manager` | مدير الفرع | `users.read` |
| `accountant`، `academic_supervisor`، `transport_supervisor`، `teacher` | المحاسب، المشرف الأكاديمي، مشرف الترحيل، المعلم | لا شيء بعد (تُضاف صلاحيات كل وحدة في خطوتها) |

- **المالك** (`is_owner`) يملك كل الكتالوج ضمنياً دون دور.
- **العضوية المعطلة** لا تملك شيئاً.
- **النطاق:** `tenant` فقط الآن. التصميم يقبل `branch` و`grade` و`route` لاحقاً (انظر §4).

## 3. المتطلبات وقواعد العمل

- **AUTH-002:** إنشاء مستخدم ببريد جديد يُعيد كلمة مؤقتة مرة واحدة (24 ساعة، تُجبر على التغيير). البريد الموجود يُضاف له عضوية فقط: لا تتغير كلمة مروره، ولا تُعاد كلمة، ويُتجاهل الاسم المرسل. البريد العضو أصلاً في المدرسة: 409 `MEMBER_ALREADY_EXISTS`.
- **AUTH-003 و003a:** الموافقة على طلب، أو إعادة التعيين المباشرة: كلمة مؤقتة، وفك القفل، وإلغاء كل الجلسات (AUTH-006)، وإغلاق الطلبات المفتوحة. الرفض يغلق الطلب.
- **AUTH-003b:** طلبات المنصة (المالك، متعدد العضويات، مدير المنصة) يعالجها مدير المنصة عبر `/api/platform/...` بلا سياق مدرسة.
- **AUTH-007:** تعطيل **العضوية** في المدرسة الحالية يسري في الطلب التالي، وعضويات المدارس الأخرى لا تتأثر. انظر OQ-1.
- **4.1:**
  - تُفحص الصلاحية على الخادم من القاعدة في كل طلب، بلا كاش، فيسري التغيير في الطلب التالي.
  - إنشاء الأدوار وتعديلها وحذفها وإسنادها يُسجَّل في التدقيق.
- **7.6:** كل عملية إدارية تُسجَّل بالمنفذ والكيان والسبب والبيانات المهمة قبل وبعد:
  - داخل المدرسة في `audit_logs`.
  - عمليات المنصة في `auth_audit_logs`.
- **منع التصعيد (المتطلب 3 في البرومبت):**
  - لا يمنح أحد دوراً فيه صلاحية لا يملكها، سواء بالإسناد أو بإنشاء الدور أو تعديله.
  - **المالك:**
    - لا يعدّله أو يعطّله أو يغيّر أدواره أو يعيد تعيينه إلا مالك.
    - المالك يدير الجميع.
  - لا يعطّل أحد نفسه، ولا يعيد تعيين كلمته أو يفك قفل نفسه من هنا.
  - **آخر من يملك `users.manage` أو `roles.manage`** (بجانب المالك) لا يزيلها عن نفسه، لا بتعديل أدواره ولا بتعديل الدور.
  - **التعطيل والتفعيل وتعديل الأدوار:** صلاحيات الهدف (المسندة، ولو كانت عضويته معطلة) **جزء** من صلاحيات المنفذ (subset).
  - **إعادة التعيين وفك القفل:** صلاحيات الهدف **جزء أصغر فعلاً** (strict subset) (D-2).

### قيود 02b من STEP-02a: أين نُفذت وأين اختُبرت

| القيد | التنفيذ | الاختبار |
|---|---|---|
| لا إعادة تعيين ولا رؤية لطلب مستخدم له عضوية في مدرسة أخرى (في القاعدة والخدمة معاً) | **الخدمة:** `isRoutedToSchool` (`routeResetRequest`). **القاعدة:** `app_auth_school_may_reset` في سياسات `users` و`sessions` و`password_reset_requests` | `password-reset-admin` (متعدد المدارس → 409، وطلبه لا يظهر). `access-db-policies` (صفر صفوف، وجدول التطابق بين القاعدتين) |
| إنشاء مستخدم ببريد موجود لا يغيّر كلمة مروره | `SchoolMembershipAdmin.createMember` | `users-management` ("تُضاف العضوية فقط...") |
| فك القفل بقيد العضوية الواحدة نفسه | `SchoolPasswordAdmin.unlock` → `assertMayReset` + السياسة | `password-reset-admin`، `access-db-policies` |
| عند الموافقة يُعاد حساب التوجيه؛ إن لم يعد `school` لهذه المدرسة تُرفض ويُحوَّل الطلب إلى المنصة | `approveRequest` و`rejectRequest`. التحويل في معاملة بلا سياق مدرسة بعد إعادة التحقق | `password-reset-admin` ("طلب وُجّه لـ A، ثم عضوية في B..."، "الرفض أيضاً يحوِّل") |

## 4. البيانات المتأثرة

الترحيل: `db/migrations/20261204000000_roles_permissions.sql`.

| الجدول | جديد / تعديل | الأعمدة والقيود المهمة |
|---|---|---|
| `roles` | جديد، تابع | `system_key` (NULL للمخصص)، `is_system` مولّد، `name`، `description`، `permissions text[]`. `UNIQUE (tenant_id, system_key)`، فهرس فريد `(tenant_id, lower(name))`. سياسة RESTRICTIVE `roles_system_not_deletable` |
| `membership_roles` | جديد، تابع | `(tenant_id, membership_id)` → العضويات، `(tenant_id, role_id)` → الأدوار. `scope_type` (`tenant` فقط الآن، CHECK)، `scope_id`. `UNIQUE NULLS NOT DISTINCT (tenant_id, membership_id, role_id, scope_type, scope_id)` |
| `users`، `sessions`، `password_reset_requests` | RLS جديدة (ENABLE بلا FORCE، لـ `school_auth`) | بلا سياق مدرسة: كما في 02a. بسياق مدرسة: القراءة لأعضائها، والتعديل لمن تسمح `app_auth_school_may_reset` فقط |
| `auth_audit_logs` | تعديل CHECK | `platform_reset_request_approved`، `platform_reset_request_rejected` |

- **سياسات وصلاحيات:**
  - `school_app` على `roles`:
    - SELECT/INSERT/DELETE.
    - UPDATE على `name` و`description` و`permissions` فقط.
  - `school_app` على `membership_roles`: SELECT فقط.
  - `school_auth`:
    - SELECT على `roles`.
    - SELECT/INSERT/DELETE على `membership_roles`.
    - `UPDATE(status)` على العضويات.
    - INSERT على `audit_logs`.
    - `UPDATE(routed_to, target_tenant_id, resolved_at, resolved_by_user_id)` على الطلبات.
  - السياسة `auth_target_memberships`:
    - SELECT على العضويات بـ `app.target_user_id`.
    - مضافة إلى `PERMISSIVE_POLICY_ALLOWLIST`.
- **الدوال:**
  - `app_current_target_user_id()`.
  - `app_member_grants(user)`: صلاحيات العضوية في المدرسة الحالية، أياً كانت حالتها.
  - `app_permission_holders(permission)`.
  - `app_seed_default_roles()`.
  - `app_auth_school_may_reset(user)`.
  - كلها SECURITY INVOKER.
- **الزرع:**
  - المدارس القائمة تُزرع في الترحيل بنمط D-5.
  - المدارس الجديدة تُزرع عبر `platform:create-school` (`DefaultRolesService`).
- **النطاقات القادمة:** في `docs/codebase-map.md` (عمود مولّد + مفتاح مركب حقيقي، ونمطه مثبت في `access-db-policies`).

## 5. واجهات API

كل النقاط المدرسية تحتاج جلسة ومدرسة مختارة، ثم الصلاحية المذكورة. `tenantId` من الجلسة فقط.

| الطريقة | المسار | الصلاحية | الوصف | Idempotency-Key؟ |
|---|---|---|---|---|
| GET | `/api/users` | `users.read` | الأعضاء (المعرف، الاسم، البريد، الحالة، المالك، القفل، الأدوار) | لا |
| POST | `/api/users` | `users.manage` | `{email, fullName, roleIds?}` → 201، `no-store` | لا (البريد المكرر 409) |
| PUT | `/api/users/:userId/roles` | `users.manage` | `{roleIds, reason?}` استبدال كامل | لا (متساوي القوة) |
| POST | `/api/users/:userId/disable` و`/enable` | `users.manage` | `{reason}` → 204 | لا (متساوي القوة) |
| POST | `/api/users/:userId/reset-password` | `users.reset_password` | `{reason}` → 200 كلمة مؤقتة، `no-store` | لا |
| POST | `/api/users/:userId/unlock` | `users.reset_password` | `{reason}` → 204 | لا |
| GET | `/api/password-reset-requests` | `users.reset_password` | الطلبات المفتوحة التي ما زال توجيهها هذه المدرسة | لا |
| POST | `/api/password-reset-requests/:id/approve` | `users.reset_password` | `{reason?}` → 200 كلمة مؤقتة، أو 409 `RESET_ROUTED_TO_PLATFORM` | لا |
| POST | `/api/password-reset-requests/:id/reject` | `users.reset_password` | `{reason}` → 204 | لا |
| GET | `/api/roles` | `roles.read` | الأدوار مع عدد الأعضاء | لا |
| POST | `/api/roles` | `roles.manage` | `{name, description?, permissions}` | لا |
| PATCH | `/api/roles/:roleId` | `roles.manage` | تعديل الاسم أو الوصف أو الصلاحيات | لا |
| DELETE | `/api/roles/:roleId` | `roles.manage` | للمخصص فقط. المرتبط بأعضاء: 409 `ROLE_IN_USE` | لا |
| GET | `/api/permissions` | `roles.read` | الكتالوج بأوصافه | لا |
| GET | `/api/platform/password-reset-requests` | مدير المنصة | طلبات المنصة المفتوحة | لا |
| POST | `/api/platform/password-reset-requests/:id/approve` و`/reject` | مدير المنصة | الآلية نفسها، بتدقيق في `auth_audit_logs` | لا |

رموز الأخطاء الجديدة (`ERROR_CODES`، مع ترجمتها في `web/src/lib/errors.ts`): `PERMISSION_DENIED`، `PLATFORM_ADMIN_REQUIRED`، `PERMISSION_ESCALATION`، `OWNER_PROTECTED`، `SELF_ACTION_FORBIDDEN`، `LAST_PERMISSION_HOLDER`، `MEMBER_ALREADY_EXISTS`، `ROLE_NOT_FOUND`، `ROLE_NAME_TAKEN`، `ROLE_IN_USE`، `SYSTEM_ROLE_PROTECTED`، `RESET_ROUTED_TO_PLATFORM`، `RESET_REQUEST_NOT_OPEN`.

أي مورد من مدرسة أخرى يرد 404 (`NOT_FOUND` أو `ROLE_NOT_FOUND`) دون كشف وجوده.

## 6. الواجهة

لا شاشات في هذه الخطوة (03 و04).

## 7. السيناريوهات

**الأساسي:**

1. المالك ينشئ "المدير العام" لموظف جديد، فتظهر كلمة مؤقتة مرة واحدة.
2. الموظف يدخل بها ويُجبر على تغييرها.
3. المدير العام يعالج طلب "نسيت كلمة المرور" لمعلم: يوافق، فتظهر له كلمة مؤقتة، وتُلغى جلسات المعلم، ويُفك قفله.

**البديلة وحالات الفشل:**

- **عضوية في مدرسة أخرى بعد إنشاء الطلب:**
  - الموافقة والرفض يُرفضان بـ 409.
  - يُحوَّل الطلب إلى المنصة، ويظهر لمدير المنصة.
- **مديران عامان متساويان:** لا يعيد أحدهما تعيين الآخر ولا يفك قفله (strict subset). المالك يستطيع.
- **آخر من يملك `users.manage`** يحاول سحبها من نفسه: 409 `LAST_PERMISSION_HOLDER`. طلبان متزامنان يتسلسلان بالقفل الاستشاري، فينجح واحد فقط.
- **حذف دور مخصص مرتبط بأعضاء:** 409 `ROLE_IN_USE` برسالة واضحة وعدد الأعضاء.

## 8. معايير القبول

- [x] كل صلاحية: مسموحة لمن يملكها، و403 لمن لا يملكها، والمالك مسموح دائماً.
- [x] كل نقطة مدرسية تحمل `@RequirePermission` بحارسه، أو `@NoPermissionRequired(سبب)`. كل مسار منصة يحمل `@PlatformAdminOnly`.
- [x] منع التصعيد بكل حالاته، والتغيير يسري في الطلب التالي.
- [x] البريد الجديد والموجود والعضو أصلاً.
- [x] قيود 02b كلها (§3).
- [x] مستخدم مدرسة A لا يصل إلى بيانات مدرسة B عبر أي endpoint في هذه الميزة، ولا في القاعدة.
- [x] العمليات الحساسة تظهر في سجل التدقيق بالمنفذ والسبب.
- [x] lint وformat:check وtypecheck والاختبارات (وحدة وتكامل) والبناء تمر.

## 9. الاختبارات المطلوبة

- **Unit** (`apps/api/src/modules/access/*.spec.ts`):
  - الكتالوج والصيغة (D-1).
  - `DEFAULT_ROLES`.
  - رفض `@RequirePermission` لمفتاح مجهول.
  - `resolvePermissions`.
  - `missingPermissions` و`canManageTarget` (subset وstrict) و`lostGuardedPermissions`.
- **Integration** (`apps/api/test/`):
  - `access-permissions.int-spec.ts`: كل صلاحية مسموحة أو 403، والمالك دائماً مسموح، والتغيير يسري في الطلب التالي، وصلاحية خارج الكتالوج لا تمنح شيئاً.
  - `access-escalation.int-spec.ts`:
    - المنح والمالك والنفس وآخر حامل (بما فيه السباق المتزامن).
    - subset وstrict subset، بما فيه المديران المتساويان.
    - `ROLE_IN_USE` و`SYSTEM_ROLE_PROTECTED` و`ROLE_NAME_TAKEN`.
  - `users-management.int-spec.ts`: الإنشاء بالبريد الجديد والموجود، والتعطيل والتفعيل.
  - `password-reset-admin.int-spec.ts`:
    - الموافقة تلغي الجلسات، والكلمة المؤقتة تعمل وتجبر على التغيير.
    - تغيّر العضوية بعد الطلب.
    - الرفض، وفك القفل، والمسار المباشر، ومسار المنصة.
  - `access-db-policies.int-spec.ts`:
    - الحاجز في القاعدة، و`app.user_id` وحده لا يعدّل أحداً.
    - تطابق `routeResetRequest` و`app_auth_school_may_reset`.
    - عزل الأدوار والإسناد، والمفاتيح المركبة.
    - الزرع = `DEFAULT_ROLES`.
    - نمط النطاقات المستقبلية.
  - `access-isolation.int-spec.ts`: A ضد B عبر كل النقاط.
  - `permission-coverage.int-spec.ts`: تغطية الصلاحيات، مع فحص فعلي بالـ HTTP.
  - تحديث `rls-guard` و`auth-cli` (المدرسة الجديدة تُزرع أدوارها) و`auth-coverage` (`support/routes.ts` مشترك).
- **Playwright:** لا (لا شاشات).

## 10. خارج النطاق

- الشاشات (03، 04).
- النطاقات غير `tenant` (branch وgrade وroute) في خطواتها.
- إنشاء المدارس عبر API (CLI فقط).
- التحقق الثنائي (AUTH-008، P2).
- تعطيل **الحساب** كاملاً من المدرسة (OQ-1).

## 11. أسئلة مفتوحة وقرارات

| المعرف | السؤال / القرار | الحالة |
|---|---|---|
| D-1 | الصلاحية جزآن أو ثلاثة فقط: `^[a-z][a-z_]*(\.[a-z][a-z_]*){1,2}$`، لأن ميزات المال تستعمل ثلاثة مثل `fees.payment.create` | مالك المنتج 2026-12-02 |
| D-2 | التعطيل والتفعيل وتعديل الأدوار: subset. إعادة التعيين وفك القفل: **strict subset** (المساوي قد يدخل بحساب نظيره فيُنسب التدقيق لغيره). المالك يدير الجميع | مالك المنتج (مشدَّد) |
| D-3 | صلاحيات الأدوار الافتراضية كما في §2. `roles.manage` للمالك فقط افتراضياً | مالك المنتج |
| D-4 | السبب إلزامي لإعادة التعيين وفك القفل والرفض والتعطيل والتفعيل، واختياري للموافقة وتعديل الأدوار | مالك المنتج |
| D-5 | زرع المدارس القائمة في الترحيل: `NO FORCE` على `tenants` لقراءة المعرفات فقط، ثم `FORCE`، ثم الزرع لكل مدرسة بسياقها | مالك المنتج |
| D-6 | سياسة القاعدة تعكس `routeResetRequest` حاجزاً دفاعياً، ويثبت التطابق جدول حالات مشترك | مالك المنتج |
| D-7 | الإنشاء ببريد موجود يكشف أن الحساب موجود (لمن يملك `users.manage`)، ويُتجاهل الاسم المرسل | مالك المنتج |
| D-8 | فك القفل يحتاج `users.reset_password` | مالك المنتج |
| D-9 | `app.target_user_id` مستقل عن `app.user_id` (المستخدم المسجّل)، بدالة `app_current_target_user_id()` وسياسة `auth_target_memberships`. `app.user_id` وحده لا يسمح بأي تعديل على مستخدم آخر (اختبار) | مالك المنتج |
| D-10 | حذف دور مخصص مرتبط بأعضاء: 409 `ROLE_IN_USE` برسالة واضحة، لا خطأ قاعدة خام | مالك المنتج |
| D-11 | التحويل إلى المنصة عند تغيّر التوجيه يتم في معاملة بلا سياق مدرسة بعد إعادة التحقق: سياسة القراءة بسياق المدرسة لا تُظهر إلا طلباتها، فلا تكتب المدرسة صفاً يخرج من نطاقها | التنفيذ |
| D-12 | قفل استشاري لكل مدرسة (`access:<tenantId>`) يأخذه `school_app` و`school_auth` لكل تغيير صلاحيات، فلا يسبق فحصٌ كتابةً متزامنة | التنفيذ |
| D-13 | التراجع عن الترحيل يعيد قيد أحداث `auth_audit_logs` بـ `NOT VALID`، فلا تُحذف سجلات تدقيق | التنفيذ |
| OQ-1 | **AUTH-007** يقول "تعطيل حساب المستخدم... فتنتهي جلساته". نُفذ تعطيل **العضوية** في المدرسة الحالية: يفقد الوصول إليها في الطلب التالي، وتُمسح المدرسة المختارة من جلسته، لكن جلساته لا تُلغى لأنه قد يعمل في مدرسة أخرى بالحساب نفسه. هل يلزم إلغاء جلساته عند التعطيل إن لم تكن له عضوية نشطة أخرى؟ وهل يحتاج مدير المنصة تعطيل الحساب كاملاً؟ | مفتوح |
| OQ-2 | 4.1: "بيانات الإقامة والبيانات الشخصية الحساسة لها صلاحية مستقلة". تُضاف مع جداولها (الخطوة 07) | مؤجل لخطوته |

## 12. سجل التنفيذ

- [x] التحليل
- [x] التصميم (بيانات + API) — اعتمده مالك المنتج مع تعديلات (D-1، D-2، D-9، D-10)
- [x] التنفيذ
- [x] التحقق
- [ ] المراجعة
- [x] التوثيق

**ما أُنجز:** كل ما في §2–§9. لا شاشات.

**ما بقي:**

- المراجعة والدمج.
- قرار OQ-1.
- e2e لم يُشغَّل (لا تغيير في الواجهة سوى رسائل الأخطاء).
