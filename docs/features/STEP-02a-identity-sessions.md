# STEP-02a — الهوية والدخول والجلسات

> **المرحلة:** P1 (الخطوة 02a في `docs/roadmap.md`)  
> **الحالة:** منفّذة، بانتظار المراجعة والدمج  
> **المتطلبات المغطاة:** AUTH-001، AUTH-003/003b (إنشاء الطلب فقط)، AUTH-004، AUTH-005، AUTH-006، AUTH-007 (أثر التعطيل على الجلسات)، 5.12، 7.1، 7.6، 7.7، 10.1  
> **آخر تحديث:** 2026-12-02 (بعد المراجعة)

## 1. المشكلة والقيمة

لا يصل أحد إلى بيانات مدرسة دون جلسة موثقة، و`tenant_id` يأتي من الجلسة وحدها. المستخدم عام (بريد فريد على مستوى المنصة) وقد ينتمي لعدة مدارس، فيختار مدرسته بعد الدخول. جداول الهوية لا تقرؤها وحدات الأعمال أبداً.

## 2. الأدوار والصلاحيات

لا أدوار تطبيق تفصيلية بعد (02b). الموجود: مدير منصة (`users.is_platform_admin`)، ومالك مدرسة (`school_memberships.is_owner`)، وعضو نشط. أدوار قاعدة البيانات:

| الدور | الصلاحية |
|---|---|
| `school_auth` (جديد) | LOGIN، ليس مالكاً ولا superuser، NOBYPASSRLS. يُستعمل في `AuthModule` وحده (`AUTH_DATABASE_URL`، pool = 5) |
| `school_app` | **لا أي صلاحية** على `users`/`sessions`/`password_reset_requests`/`auth_audit_logs`/`auth_rate_limits`. SELECT فقط على `school_memberships` (RLS: مدرسته)، وINSERT فقط على `audit_logs` |
| `school_platform` | بلا تغيير: `tenants` وحده |

صلاحيات `school_auth`:

| الجدول | الصلاحية |
|---|---|
| `users` | SELECT، INSERT، UPDATE لأعمدة محددة (لا `id` ولا `email` ولا `is_active` ولا `is_platform_admin`) |
| `sessions` | SELECT، INSERT، UPDATE(`last_seen_at`, `selected_tenant_id`, `revoked_at`, `revoke_reason`). بلا DELETE |
| `password_reset_requests` | SELECT، INSERT، UPDATE(`status`) |
| `school_memberships` | SELECT عبر سياسة `auth_user_memberships` (عضويات `app.user_id` فقط)، INSERT بسياسة العزل القياسية |
| `tenants` | SELECT عبر `auth_member_tenants` (مدارس المستخدم الحالي فقط) |
| `auth_audit_logs` | INSERT فقط |
| `auth_rate_limits` | SELECT، INSERT، UPDATE |

## 3. القواعد المطبقة

- **7.1 / 7.7:** `tenantId` من الجلسة فقط (`@CurrentTenantId()`)، ولا يُقرأ من body/query/params. `AuthGuard` عام، و`@Public()` هو الاستثناء الوحيد.
- **7.6:** `auth_audit_logs` و`audit_logs` للإضافة فقط: صلاحيات + trigger `app_forbid_audit_mutation` يرفض UPDATE/DELETE/TRUNCATE حتى للمالك.
- **AUTH-005:** 5 محاولات خاطئة ← قفل 15 دقيقة. كل فشل = 401 `INVALID_CREDENTIALS` نفسه، وargon2 يعمل دائماً (hash وهمي) لتقارب التوقيت.
- **AUTH-006:** تغيير كلمة المرور يلغي كل الجلسات الأخرى ويُبقي الحالية.
- **AUTH-007:** تعطيل المستخدم يلغي جلسته في الطلب التالي (401). تعطيل العضوية أو إيقاف المدرسة يمسح المدرسة المختارة من الجلسة (403 `SCHOOL_NOT_SELECTED`). نقطة التعطيل نفسها في 02b.

## 4. البيانات المتأثرة

الترحيل: `db/migrations/20261203000000_identity_sessions.sql` (يفشل عمداً إن غاب الدور `school_auth`).

| الجدول | النوع | الأعمدة والقيود المهمة |
|---|---|---|
| `users` | عام | `email` مُطبَّع (trim + lowercase، CHECK) وفريد، `full_name`، `password_hash` (argon2id)، `must_change_password`، `temp_password_expires_at`، `is_active`، `is_platform_admin`، `failed_login_count`، `locked_until`، `password_changed_at`، `last_login_at` |
| `school_memberships` | تابع | `tenant_id`، `user_id`، `status` active/disabled، `is_owner`، `UNIQUE (tenant_id, user_id)`، `app_enable_tenant_isolation` |
| `sessions` | عام | `token_hash bytea UNIQUE` (SHA-256 فقط)، `selected_tenant_id`، `last_seen_at`، `absolute_expires_at`، `revoked_at`، `revoke_reason`، `ip`، `user_agent` |
| `password_reset_requests` | عام | `status` open/approved/rejected/expired، `routed_to` school/platform، `target_tenant_id` (CHECK: موجود إن school، NULL إن platform)، `expires_at`، `UNIQUE (user_id) WHERE status = 'open'` |
| `audit_logs` | تابع | أحداث داخل المدرسة للخطوات القادمة: `actor_user_id`، `action`، `entity_type`، `entity_id`، `reason`، `before`/`after` |
| `auth_audit_logs` | عام | أحداث الهوية (11 حدثاً، CHECK): `event`، `user_id`، `selected_tenant_id`، `session_id`، `ip`، `request_id`، `details` (السبب، بلا أسرار) |
| `auth_rate_limits` | عام | `(bucket, window_start)` PK، `bucket` = SHA-256 للبريد أو IP (لا نص خام) |

- **الدوال:** `app_current_user_id()` (EXECUTE لـ `school_auth`)، `app_forbid_audit_mutation()`.
- **الحارس:** `GLOBAL_TABLES` += الجداول العامة الخمسة، `PERMISSIVE_POLICY_ALLOWLIST` += `school_memberships.auth_user_memberships`، `RUNTIME_ROLES` += `school_auth`، واختبارات صلاحيات دقيقة لـ `school_app` و`school_auth`.

## 5. واجهات API

| الطريقة | المسار | الوصف | حماية |
|---|---|---|---|
| POST | `/api/auth/login` | `{email, password}` ← 200 + cookie + جسم `/me`. 401 `INVALID_CREDENTIALS`، 429 `RATE_LIMITED` | `@Public` |
| POST | `/api/auth/logout` | يلغي الجلسة ويمسح الـ cookie ← 204 | جلسة |
| GET | `/api/auth/me` | `{user, mustChangePassword, schools (النشطة), selectedSchoolId}` | جلسة |
| POST | `/api/auth/select-school` | `{schoolId}` ← 200، أو 403 `SCHOOL_ACCESS_DENIED` | جلسة |
| POST | `/api/auth/change-password` | `{currentPassword, newPassword}` ← 200. 400 `INVALID_CREDENTIALS` أو `WEAK_PASSWORD` (مع `reasons`) | جلسة |
| POST | `/api/auth/password-reset-requests` | `{email}` ← 202 `{status:'accepted'}` دائماً | `@Public` |

- `must_change_password`: كل نقطة محمية ترد 403 `PASSWORD_CHANGE_REQUIRED` عدا change-password وlogout وme (`@AllowDuringPasswordChange`).
- CSRF على كل طلب غير GET/HEAD/OPTIONS (والدخول منها): `X-Requested-With: fetch` إلزامي، و`Origin` = `WEB_ORIGIN` إن وُجد، و`Sec-Fetch-Site` same-origin/same-site إن وُجد ← وإلا 403 `CSRF_REJECTED`.
- الأجسام بـ zod (`strictObject`) عبر `ZodValidationPipe` ← 400 `VALIDATION_FAILED`.

## 6. الواجهة

لا شاشات (الخطوة 03). أُضيفت ترجمات الأكواد الجديدة في `apps/web/src/lib/errors.ts` فقط.

## 7. السيناريوهات

**الأساسي:** مدير المنصة يُنشأ بـ `pnpm platform:bootstrap` ← ينشئ مدرسة ومالكها بـ `pnpm platform:create-school` ← المالك يدخل بالكلمة المؤقتة ← يُجبر على تغييرها ← يختار مدرسته ← كل طلب لاحق يحمل `tenantId` من الجلسة.

**البديلة وحالات الفشل:**
- بريد غير موجود، كلمة خاطئة، حساب معطّل أو مقفل، كلمة مؤقتة منتهية (24 ساعة): الرد نفسه حرفياً، والسبب في التدقيق فقط.
- خمول 60 دقيقة أو 12 ساعة مطلقة: 401 وتُلغى الجلسة.
- نسيان كلمة المرور: طلب يُوجَّه حسب القاعدة في §11 (D-08)، بلا كشف لوجود الحساب.
- دخول ناجح من متصفح يحمل cookie جلسة صالحة: تُلغى السابقة (`superseded`) قبل إنشاء الجديدة (D-16). الدخول الفاشل لا يمسّها.
- مدير المنصة ينسى كلمته: `pnpm platform:reset-admin-password --email` (يطبع كلمة مؤقتة مرة واحدة ويلغي كل جلساته).

## 8. معايير القبول

- [x] الجداول والعزل: `school_app` يرجع `42501` على كل جداول الهوية، خاماً وداخل `withTenant`
- [x] جلسات في القاعدة بـ cookie (لا JWT)، CSRF، خمول ومطلق
- [x] النقاط الست، وGuard عام، و`@Public` على ثلاث نقاط فقط
- [x] اختبار يفشل إن وُجدت نقطة نهاية بلا Guard أو `@Public` (`test/auth-coverage.int-spec.ts`)
- [x] أوامر CLI للتهيئة، وكلمات مؤقتة صالحة 24 ساعة
- [x] argon2id، وسياسة كلمة المرور، وحجب السجلات مع اختبار
- [x] مستخدم مدرسة A لا يصل إلى بيانات مدرسة B (اختبار الربط الكامل: `tenantId` من body/query/header يُتجاهل)
- [x] الدخول وفشله والخروج وتغيير كلمة المرور واختيار المدرسة وطلب الاستعادة وتجاوز الحد في `auth_audit_logs`
- [x] lint وformat:check وtypecheck وtest وtest:integration وbuild محلياً. e2e: انظر §12

## 9. الاختبارات

- **Unit (63 في api):** سياسة كلمة المرور، مولد الكلمة المؤقتة، رمز الجلسة، hasher، التوجيه، CsrfGuard، حجب pino، حدود الاستيراد (`architecture.spec.ts`).
- **Integration (147، 13 ملفاً):** `auth-login`، `auth-sessions`، `auth-password-reset`، `auth-isolation`، `auth-coverage`، `auth-logging`، `auth-cli`، والحارس وفحص الإقلاع المحدثان.
- **Playwright:** smoke الحالي (health عام).

## 10. خارج النطاق

الأدوار والصلاحيات التفصيلية، إنشاء المستخدمين عبر API، معالجة طلبات الاستعادة (كلها 02b)؛ الشاشات (03)؛ البريد (DEC-017)؛ التحقق الثنائي (P2)؛ تنظيف الجلسات والعدادات القديمة (دين تقني).

## 11. أسئلة مفتوحة وقرارات

| المعرف | القرار | الحالة |
|---|---|---|
| D-01 | **عزل الجداول العامة: الخيار (أ) الصارم**، دور `school_auth` منفصل، و`school_app` بلا صلاحية. رُفض (أ-2) (قراءة أعمدة من `users` لـ `school_app`: صلاحية غير لازمة الآن) و(ب) (دور واحد ومتغير سياق: الحد في الكود لا في القاعدة) | مالك المنتج 2026-12-02 |
| D-02 | جدولا تدقيق: `auth_audit_logs` (عام، أحداث ما قبل المدرسة) و`audit_logs` (تابع). `tenant_id NULL` في جدول تابع يكسر النمط والحارس | معتمد في الخطة |
| D-03 | الجلسة: خمول 60 دقيقة، مطلق 12 ساعة (`SESSION_IDLE_MINUTES`، `SESSION_ABSOLUTE_HOURS`). `last_seen_at` يُحدَّث مرة في الدقيقة على الأكثر | مالك المنتج |
| D-04 | cookie `sid` (`__Secure-sid` في الإنتاج)، HttpOnly، SameSite=Strict، Path=/api، بلا Max-Age. رمز 32 بايت، والقاعدة تخزن SHA-256 فقط | معتمد |
| D-05 | CSRF بنمط "custom request header" (OWASP) + Origin + Sec-Fetch-Site، بلا رمز مخزن | معتمد |
| D-06 | حدود المعدل في القاعدة (نافذة ثابتة): الدخول 10/بريد و100/IP في 15 دقيقة؛ الاستعادة 3/بريد و**20/IP** في الساعة (موظفو المدرسة يخرجون غالباً بـ IP واحد؛ عُدّل من 3 بعد المراجعة). القيم في البيئة | معتمد (معدّل بعد المراجعة) |
| D-07 | كلمة المرور: 10–128 حرفاً، حرف (`\p{L}`، العربية مقبولة) ورقم ورمز على الأقل، NFC، لا تساوي البريد ولا الحالية | مالك المنتج |
| D-08 | **توجيه الاستعادة (معدّل بعد المراجعة):** تُحسب **كل** العضويات أياً كانت حالتها. إلى `school` فقط إن كانت للمستخدم عضوية واحدة بالضبط (نشطة)، وليس مالكاً فيها، وليس مدير منصة (مع `target_tenant_id`). غير ذلك ← `platform` (مثلاً نشطة في Y ومعطلة في X، لأن X قد يُعاد تفعيلها فيكون مسؤول Y قد حدد كلمة مرور حساب يدخل X). عضويته الوحيدة معطلة وليس مدير منصة ← لا طلب. المنطق في `routeResetRequest` | مالك المنتج |
| D-09 | صلاحية الطلب المفتوح 7 أيام، ثم `expired` عند الطلب التالي | مالك المنتج |
| D-10 | مالك في مدرسة وموظف في أخرى ← المنصة (تغطيه D-08) | مالك المنتج |
| D-11 | `pnpm platform:reset-admin-password --email`: لمدير المنصة فقط، كلمة مؤقتة 24 ساعة تُطبع مرة واحدة، تصفير القفل، وإلغاء كل جلساته | مالك المنتج |
| D-12 | argon2id عبر `@node-rs/argon2` بـ m=19456 KiB، t=2، p=1 (OWASP Password Storage Cheat Sheet، وهي القيم في README المكتبة). لا build script | معتمد |
| D-13 | الكلمة المؤقتة: 16 حرفاً من أبجدية بلا أحرف ملتبسة + `-_!@#%+=?` (نحو 90 بت)، تجتاز السياسة | معتمد |
| D-14 | `GLOBAL_TABLES` += الخمسة؛ `PERMISSIVE_POLICY_ALLOWLIST` += `school_memberships.auth_user_memberships` (FOR SELECT، لـ `school_auth` وحده، مقيدة بمستخدم واحد) | معتمد |
| D-15a | **كل عضوياته معطلة (اثنتان فأكثر)، وليس مدير منصة:** لا طلب. السبب: لا وصول له لأي مدرسة، فإعادة التعيين بلا فائدة. عند إعادة تفعيله يطلب من جديد ويُوجَّه بالقاعدة المعتادة (D-08) | مالك المنتج 2026-12-02 |
| D-15 | تنظيف الجلسات المنتهية وعدادات المعدل القديمة مؤجل (دين تقني في `docs/codebase-map.md`) | مالك المنتج |
| D-16 | الدخول الناجح يلغي الجلسة الصالحة التي يحملها cookie الطلب (`revoke_reason='superseded'`) أياً كان صاحبها، ويُسجل معرّفها في `details.supersededSessionId` لحدث `login_succeeded`. الجلسة المنتهية تُترك لسبب `expired` | المراجعة |

### قيود معروفة لـ 02b (مُلزمة)

> نُفذت كلها في 02b؛ موضع التنفيذ والاختبار لكل قيد في `STEP-02b-roles-users.md` §3.

- مسؤول المدرسة **لا** يعيد تعيين كلمة مرور مستخدم له عضوية نشطة في مدرسة أخرى، ولا يرى طلبه. تُفرض القاعدة في القاعدة (سياسة/صلاحية) وفي الخدمة معاً.
- إنشاء مستخدم ببريد موجود **لا** يغيّر كلمة مروره؛ يضيف عضوية فقط.
- مسؤول المدرسة يستطيع فك قفل الدخول لمستخدمي مدرسته، بقيد العضوية الواحدة نفسه.
- **عند الموافقة على طلب استعادة:** يُعاد حساب التوجيه بالقاعدة نفسها (`routeResetRequest`) على العضويات الحالية. إن لم يعد التوجيه `school` لتلك المدرسة نفسها، تُرفض الموافقة ويُحوَّل الطلب إلى المنصة.

### حدود معروفة في 02a

- `platform:create-school` غير ذري بالكامل: المدرسة (`school_platform`) والمالك (`school_auth`) في مجمّعين. التحقق من البريد والـ slug يسبق الإنشاء، وإن فشلت الخطوة الثانية تُطبع رسالة بمعرّف المدرسة المنشأة.
- زمن رد طلب الاستعادة يختلف قليلاً بين بريد موجود وغير موجود (إدراج الطلب). الجسم والحالة متطابقان.

## 12. سجل التنفيذ

- [x] التحليل
- [x] التصميم (بيانات + API) — اعتمده مالك المنتج مع تعديلات (D-01، D-07، D-08..D-11، قيود 02b)
- [x] التنفيذ
- [x] التحقق
- [ ] المراجعة
- [x] التوثيق

**ما أُنجز:** الترحيل والدور `school_auth`، `AuthModule` (الخدمات، الحراس، النقاط الست)، CLI (bootstrap، create-school، reset-admin-password، و`pnpm db:roles`)، حجب السجلات، الحارس وفحص الإقلاع، الاختبارات، التوثيق.

**ما بقي:** e2e لم يُشغَّل محلياً (Chromium غير مثبت على الجهاز)، ويشغّله CI. المراجعة والدمج. 02b: الأدوار والصلاحيات، إنشاء المستخدمين، معالجة طلبات الاستعادة.
