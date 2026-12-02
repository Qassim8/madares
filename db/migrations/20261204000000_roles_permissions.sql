-- migrate:up
-- الخطوة 02b: الأدوار والصلاحيات، وإدارة المستخدمين، ومعالجة طلبات إعادة التعيين.
-- docs/features/STEP-02b-roles-users.md. يعمل بدور school_owner.
--
-- المبادئ:
-- - roles وmembership_roles تابعة لمدرسة (النمط القياسي + مفاتيح مركبة).
-- - كاتب membership_roles الوحيد هو school_auth (AuthModule): إنشاء المستخدم وعضويته وأدواره
--   وفحص التصعيد في معاملة واحدة. school_app يقرؤها فقط (حارس الصلاحيات).
-- - جداول الهوية (users، sessions، password_reset_requests) تُفعَّل عليها RLS لـ school_auth:
--   بلا سياق مدرسة يبقى سلوك 02a كما هو، ومع سياق مدرسة (app.tenant_id) يُقصر الوصول على أعضاء
--   المدرسة الحالية، ولا يُعدَّل مستخدم إلا إن كان توجيه إعادة التعيين له "هذه المدرسة".

-- ─── 1) المستخدم المستهدف في عمليات الإدارة (مستقل عن app.user_id = المستخدم المسجّل) ───
CREATE FUNCTION app_current_target_user_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY INVOKER
  AS $$ SELECT NULLIF(current_setting('app.target_user_id', true), '')::uuid $$;
REVOKE ALL ON FUNCTION app_current_target_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_current_target_user_id() TO school_auth;

-- عضويات المستخدم المستهدف عبر المدارس (لحساب توجيه إعادة التعيين لحظة التنفيذ).
-- قرار مكتوب (PERMISSIVE_POLICY_ALLOWLIST): FOR SELECT، لـ school_auth وحده، مستخدم واحد.
CREATE POLICY auth_target_memberships ON school_memberships
  AS PERMISSIVE FOR SELECT TO school_auth
  USING (user_id = app_current_target_user_id());

-- ─── 2) الأدوار (تابع لمدرسة) ───
CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  -- مفتاح الدور الافتراضي (general_manager...)؛ NULL للأدوار المخصصة.
  system_key text,
  -- محسوب: لا يمكن قلبه بتعديل.
  is_system boolean GENERATED ALWAYS AS (system_key IS NOT NULL) STORED,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  -- مفاتيح من الكتالوج (packages/shared/src/permissions.ts). صحتها تُفحص في الكود.
  permissions text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT roles_tenant_system_key_key UNIQUE (tenant_id, system_key),
  CONSTRAINT roles_name_check CHECK (btrim(name) <> '' AND char_length(name) <= 100),
  CONSTRAINT roles_description_check CHECK (char_length(description) <= 500),
  CONSTRAINT roles_system_key_check CHECK (system_key IS NULL OR system_key ~ '^[a-z][a-z_]*$'),
  CONSTRAINT roles_permissions_check CHECK (
    array_position(permissions, NULL) IS NULL AND cardinality(permissions) <= 500
  )
);
CREATE UNIQUE INDEX roles_tenant_name_key ON roles (tenant_id, lower(name));
SELECT app_enable_tenant_isolation('roles');

CREATE TRIGGER roles_set_updated_at
  BEFORE UPDATE ON roles
  FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

-- الأدوار الافتراضية لا تُحذف (RESTRICTIVE: تضيّق فقط).
CREATE POLICY roles_system_not_deletable ON roles
  AS RESTRICTIVE FOR DELETE TO PUBLIC
  USING (system_key IS NULL);

-- ─── 3) ربط العضوية بدور، مع النطاق (تابع لمدرسة) ───
-- النطاق tenant فقط في هذه الخطوة. كل خطوة تضيف نطاقها بعمود محسوب ومخزن له مفتاح أجنبي حقيقي:
--   ALTER TABLE membership_roles
--     ADD COLUMN branch_id uuid GENERATED ALWAYS AS
--       (CASE WHEN scope_type = 'branch' THEN scope_id END) STORED,
--     ADD FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id);
--   ثم توسيع membership_roles_scope_type_check وmembership_roles_scope_id_check.
CREATE TABLE membership_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  membership_id uuid NOT NULL,
  role_id uuid NOT NULL,
  scope_type text NOT NULL DEFAULT 'tenant',
  scope_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES users (id),
  UNIQUE (tenant_id, id),
  CONSTRAINT membership_roles_membership_fkey
    FOREIGN KEY (tenant_id, membership_id) REFERENCES school_memberships (tenant_id, id),
  CONSTRAINT membership_roles_role_fkey
    FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id),
  CONSTRAINT membership_roles_scope_type_check CHECK (scope_type IN ('tenant')),
  CONSTRAINT membership_roles_scope_id_check CHECK ((scope_type = 'tenant') = (scope_id IS NULL)),
  CONSTRAINT membership_roles_assignment_key
    UNIQUE NULLS NOT DISTINCT (tenant_id, membership_id, role_id, scope_type, scope_id)
);
CREATE INDEX membership_roles_role_idx ON membership_roles (tenant_id, role_id);
SELECT app_enable_tenant_isolation('membership_roles');

-- ─── 4) دوال الصلاحيات (تعريف واحد يستعمله school_app وschool_auth) ───

-- صلاحيات عضوية المستخدم في المدرسة الحالية من أدواره، أياً كانت حالة العضوية: الحالة والمالك
-- يُطبَّقان في الكود (access/effective-permissions.ts). RLS يقصرها على المدرسة الحالية.
CREATE FUNCTION app_member_grants(p_user_id uuid)
  RETURNS TABLE (permission text, scope_type text, scope_id uuid)
  LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog, public
  AS $$
    SELECT DISTINCT p.permission, mr.scope_type, mr.scope_id
    FROM public.school_memberships m
    JOIN public.membership_roles mr ON mr.tenant_id = m.tenant_id AND mr.membership_id = m.id
    JOIN public.roles r ON r.tenant_id = mr.tenant_id AND r.id = mr.role_id
    CROSS JOIN LATERAL unnest(r.permissions) AS p (permission)
    WHERE m.user_id = p_user_id AND m.tenant_id = public.app_current_tenant_id()
  $$;
REVOKE ALL ON FUNCTION app_member_grants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_member_grants(uuid) TO school_app, school_auth;

-- أعضاء المدرسة الحالية النشطون (غير المالكين) الذين تمنحهم أدوارهم صلاحية معينة.
CREATE FUNCTION app_permission_holders(p_permission text) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog, public
  AS $$
    SELECT DISTINCT m.user_id
    FROM public.school_memberships m
    JOIN public.membership_roles mr ON mr.tenant_id = m.tenant_id AND mr.membership_id = m.id
    JOIN public.roles r ON r.tenant_id = mr.tenant_id AND r.id = mr.role_id
    WHERE m.tenant_id = public.app_current_tenant_id()
      AND m.status = 'active' AND NOT m.is_owner
      AND p_permission = ANY (r.permissions)
  $$;
REVOKE ALL ON FUNCTION app_permission_holders(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_permission_holders(text) TO school_app, school_auth;

-- الأدوار الافتراضية للمدرسة الحالية. تُستدعى هنا لكل مدرسة موجودة، ومن platform:create-school
-- لكل مدرسة جديدة. لا تكرر الموجود. يطابقها DEFAULT_ROLES في packages/shared (اختبار تكامل).
-- خطوة قادمة توسّع صلاحياتها: CREATE OR REPLACE هنا + DEFAULT_ROLES + تحديث المدارس الموجودة.
CREATE FUNCTION app_seed_default_roles() RETURNS void
  LANGUAGE sql VOLATILE SECURITY INVOKER
  SET search_path = pg_catalog, public
  AS $$
    INSERT INTO public.roles (tenant_id, system_key, name, description, permissions)
    SELECT public.app_current_tenant_id(), d.system_key, d.name, d.description, d.permissions
    FROM (VALUES
      ('general_manager', 'المدير العام',
       'الإشراف على العمليات والتقارير وفق ما يسمح به المالك',
       ARRAY['roles.read', 'users.manage', 'users.read', 'users.reset_password']),
      ('branch_manager', 'مدير الفرع',
       'متابعة الطلاب والموظفين والحضور والجداول والتقارير',
       ARRAY['users.read']),
      ('accountant', 'المحاسب',
       'الرسوم والأقساط والمدفوعات والمصروفات والصناديق والرواتب وأسعار الصرف',
       ARRAY[]::text[]),
      ('academic_supervisor', 'المشرف الأكاديمي',
       'تسجيل الطلاب ونقلهم والحضور والملاحظات والجداول',
       ARRAY[]::text[]),
      ('transport_supervisor', 'مشرف الترحيل',
       'قوائم المشتركين والمسارات والصعود والنزول',
       ARRAY[]::text[]),
      ('teacher', 'المعلم',
       'الاطلاع على جدوله وفصوله وتسجيل ما يُمنح له من حضور',
       ARRAY[]::text[])
    ) AS d (system_key, name, description, permissions)
    WHERE public.app_current_tenant_id() IS NOT NULL
    ON CONFLICT (tenant_id, system_key) DO NOTHING
  $$;
REVOKE ALL ON FUNCTION app_seed_default_roles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_seed_default_roles() TO school_app;

-- ─── 5) قاعدة "إعادة التعيين من المدرسة الحالية" في القاعدة ───
-- حاجز دفاعي يطابق routeResetRequest (القرار D-08 في 02a): القرار في الخدمة، وهذه تمنع أي
-- تعديل لا يطابقه. مصفوفة اختبار واحدة تُشغَّل على الاثنين (test/reset-routing-parity).
-- الشرط: المستهدف هو app.target_user_id، وله عضوية واحدة بالضبط في المنصة (أياً كانت حالتها)،
-- نشطة، في المدرسة الحالية، وليس مالكاً فيها. (ليس مدير منصة: يُفحص في السياسات.)
CREATE FUNCTION app_auth_school_may_reset(p_user_id uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog, public
  AS $$
    SELECT p_user_id IS NOT NULL
      AND p_user_id = public.app_current_target_user_id()
      AND public.app_current_tenant_id() IS NOT NULL
      AND (SELECT count(*) FROM public.school_memberships m WHERE m.user_id = p_user_id) = 1
      AND EXISTS (
        SELECT 1 FROM public.school_memberships m
        WHERE m.user_id = p_user_id
          AND m.tenant_id = public.app_current_tenant_id()
          AND m.status = 'active'
          AND NOT m.is_owner
      )
  $$;
REVOKE ALL ON FUNCTION app_auth_school_may_reset(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_auth_school_may_reset(uuid) TO school_auth;

-- ─── 6) RLS على جداول الهوية (لـ school_auth). ENABLE بلا FORCE: المالك للترحيلات وحدها ───
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_requests ENABLE ROW LEVEL SECURITY;

-- بلا سياق مدرسة: كما في 02a (الدخول، الجلسات، CLI، مسار مدير المنصة).
CREATE POLICY auth_no_school_context ON users
  AS PERMISSIVE FOR ALL TO school_auth
  USING (app_current_tenant_id() IS NULL) WITH CHECK (app_current_tenant_id() IS NULL);
CREATE POLICY auth_no_school_context ON sessions
  AS PERMISSIVE FOR ALL TO school_auth
  USING (app_current_tenant_id() IS NULL) WITH CHECK (app_current_tenant_id() IS NULL);
CREATE POLICY auth_no_school_context ON password_reset_requests
  AS PERMISSIVE FOR ALL TO school_auth
  USING (app_current_tenant_id() IS NULL) WITH CHECK (app_current_tenant_id() IS NULL);

-- سياق مدرسة: دليل الأعضاء = أعضاء المدرسة الحالية فقط.
CREATE POLICY auth_school_members_read ON users
  AS PERMISSIVE FOR SELECT TO school_auth
  USING (EXISTS (
    SELECT 1 FROM school_memberships m
    WHERE m.user_id = users.id AND m.tenant_id = app_current_tenant_id()
  ));
-- سياق مدرسة: تعديل كلمة المرور أو القفل لمن تسمح القاعدة فقط.
CREATE POLICY auth_school_credentials_update ON users
  AS PERMISSIVE FOR UPDATE TO school_auth
  USING (NOT is_platform_admin AND app_auth_school_may_reset(id))
  WITH CHECK (NOT is_platform_admin AND app_auth_school_may_reset(id));

-- سياق مدرسة: جلسات المستهدف فقط (إلغاؤها عند إعادة التعيين).
CREATE POLICY auth_school_target_sessions_read ON sessions
  AS PERMISSIVE FOR SELECT TO school_auth
  USING (app_auth_school_may_reset(user_id) AND EXISTS (
    SELECT 1 FROM users u WHERE u.id = sessions.user_id AND NOT u.is_platform_admin
  ));
CREATE POLICY auth_school_target_sessions_revoke ON sessions
  AS PERMISSIVE FOR UPDATE TO school_auth
  USING (app_auth_school_may_reset(user_id) AND EXISTS (
    SELECT 1 FROM users u WHERE u.id = sessions.user_id AND NOT u.is_platform_admin
  ))
  WITH CHECK (app_auth_school_may_reset(user_id) AND revoked_at IS NOT NULL);

-- سياق مدرسة: الطلبات الموجهة إلى هذه المدرسة فقط.
CREATE POLICY auth_school_requests_read ON password_reset_requests
  AS PERMISSIVE FOR SELECT TO school_auth
  USING (routed_to = 'school' AND target_tenant_id = app_current_tenant_id());
-- الإغلاق (موافقة/رفض) بالقاعدة نفسها، والانتهاء بعد موعده. التحويل إلى المنصة لا يتم من سياق
-- المدرسة (الصف الناتج يخرج من نطاق قراءتها)، بل في معاملة بلا سياق مدرسة بعد إعادة التحقق.
CREATE POLICY auth_school_requests_update ON password_reset_requests
  AS PERMISSIVE FOR UPDATE TO school_auth
  USING (
    routed_to = 'school' AND target_tenant_id = app_current_tenant_id() AND status = 'open'
  )
  WITH CHECK (
    (
      status IN ('approved', 'rejected')
      AND routed_to = 'school' AND target_tenant_id = app_current_tenant_id()
      AND app_auth_school_may_reset(user_id)
      AND EXISTS (
        SELECT 1 FROM users u
        WHERE u.id = password_reset_requests.user_id AND NOT u.is_platform_admin
      )
    )
    OR (
      status = 'expired' AND routed_to = 'school'
      AND target_tenant_id = app_current_tenant_id() AND expires_at <= now()
    )
  );

-- ─── 7) أحداث تدقيق المنصة الجديدة ───
ALTER TABLE auth_audit_logs DROP CONSTRAINT auth_audit_logs_event_check;
ALTER TABLE auth_audit_logs ADD CONSTRAINT auth_audit_logs_event_check CHECK (event IN (
  'login_succeeded', 'login_failed', 'login_rate_limited', 'logout', 'password_changed',
  'school_selected', 'password_reset_requested', 'password_reset_rate_limited',
  'platform_admin_bootstrapped', 'school_owner_created', 'platform_admin_password_reset',
  'platform_reset_request_approved', 'platform_reset_request_rejected'
));

-- ─── 8) الصلاحيات ───
-- roles: school_app ينشئ ويحذف (المخصصة؛ السياسة تحمي الافتراضية)، ويعدّل ثلاثة أعمدة فقط.
REVOKE UPDATE ON TABLE roles FROM school_app;
GRANT UPDATE (name, description, permissions) ON TABLE roles TO school_app;
GRANT SELECT ON TABLE roles TO school_auth;

-- membership_roles: كاتب واحد (school_auth). school_app يقرأ فقط.
REVOKE INSERT, UPDATE, DELETE ON TABLE membership_roles FROM school_app;
GRANT SELECT, INSERT, DELETE ON TABLE membership_roles TO school_auth;

-- العضويات: تعطيل/تفعيل فقط (سياسة العزل القياسية تقصرها على المدرسة الحالية).
GRANT UPDATE (status) ON TABLE school_memberships TO school_auth;
-- عضوية المالك لا يعدّلها school_auth (كل تعديلاته بسياق مدرسة بحكم سياسة العزل)، ولا بيد مالك
-- آخر. نقل الملكية وتعطيل المالك (04p) يمران بمسار المنصة، ويعرّفان سياستهما صراحة.
CREATE POLICY auth_owner_membership_locked ON school_memberships
  AS RESTRICTIVE FOR UPDATE TO school_auth
  USING (NOT is_owner) WITH CHECK (NOT is_owner);

-- التدقيق داخل المدرسة في معاملة العملية نفسها: إضافة فقط.
GRANT INSERT ON TABLE audit_logs TO school_auth;

-- طلبات إعادة التعيين: الإغلاق والتحويل إلى المنصة.
GRANT UPDATE (routed_to, target_tenant_id, resolved_at, resolved_by_user_id)
  ON TABLE password_reset_requests TO school_auth;

-- ─── 9) الأدوار الافتراضية لكل مدرسة موجودة ───
-- school_owner يخضع لـ FORCE على tenants فلا يرى المدارس دون سياق. داخل هذه المعاملة فقط:
-- NO FORCE لقراءة المعرفات، ثم FORCE فوراً، ثم الإدراج بسياق كل مدرسة (سياسة العزل تتحقق).
DO $$
DECLARE
  ids uuid[];
  t uuid;
BEGIN
  ALTER TABLE tenants NO FORCE ROW LEVEL SECURITY;
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO ids FROM tenants;
  ALTER TABLE tenants FORCE ROW LEVEL SECURITY;

  FOREACH t IN ARRAY ids LOOP
    PERFORM set_config('app.tenant_id', t::text, true);
    PERFORM app_seed_default_roles();
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END
$$;

-- migrate:down
REVOKE UPDATE (routed_to, target_tenant_id, resolved_at, resolved_by_user_id)
  ON TABLE password_reset_requests FROM school_auth;
REVOKE INSERT ON TABLE audit_logs FROM school_auth;
REVOKE UPDATE (status) ON TABLE school_memberships FROM school_auth;

-- NOT VALID: سجلات التدقيق لا تُحذف بالتراجع؛ القيد القديم يسري على الصفوف الجديدة فقط.
ALTER TABLE auth_audit_logs DROP CONSTRAINT auth_audit_logs_event_check;
ALTER TABLE auth_audit_logs ADD CONSTRAINT auth_audit_logs_event_check CHECK (event IN (
  'login_succeeded', 'login_failed', 'login_rate_limited', 'logout', 'password_changed',
  'school_selected', 'password_reset_requested', 'password_reset_rate_limited',
  'platform_admin_bootstrapped', 'school_owner_created', 'platform_admin_password_reset'
)) NOT VALID;

DROP POLICY IF EXISTS auth_school_requests_update ON password_reset_requests;
DROP POLICY IF EXISTS auth_school_requests_read ON password_reset_requests;
DROP POLICY IF EXISTS auth_school_target_sessions_revoke ON sessions;
DROP POLICY IF EXISTS auth_school_target_sessions_read ON sessions;
DROP POLICY IF EXISTS auth_school_credentials_update ON users;
DROP POLICY IF EXISTS auth_school_members_read ON users;
DROP POLICY IF EXISTS auth_no_school_context ON password_reset_requests;
DROP POLICY IF EXISTS auth_no_school_context ON sessions;
DROP POLICY IF EXISTS auth_no_school_context ON users;
ALTER TABLE password_reset_requests DISABLE ROW LEVEL SECURITY;
ALTER TABLE sessions DISABLE ROW LEVEL SECURITY;
ALTER TABLE users DISABLE ROW LEVEL SECURITY;

DROP FUNCTION IF EXISTS app_auth_school_may_reset(uuid);
DROP TABLE IF EXISTS membership_roles, roles;
DROP FUNCTION IF EXISTS app_seed_default_roles();
DROP FUNCTION IF EXISTS app_permission_holders(text);
DROP FUNCTION IF EXISTS app_member_grants(uuid);
DROP POLICY IF EXISTS auth_owner_membership_locked ON school_memberships;
DROP POLICY IF EXISTS auth_target_memberships ON school_memberships;
DROP FUNCTION IF EXISTS app_current_target_user_id();
