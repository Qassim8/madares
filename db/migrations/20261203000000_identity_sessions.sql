-- migrate:up
-- الخطوة 02a: الهوية والجلسات وسجل التدقيق.
-- يعمل بدور school_owner. الدور school_auth يُنشأ خارج الترحيلات (db/init/01-roles.sql)،
-- وهذا الترحيل يفشل عمداً إن لم يكن موجوداً.
--
-- الجداول العامة (users، sessions، password_reset_requests، auth_audit_logs، auth_rate_limits)
-- تُقرأ قبل اختيار المدرسة، فلا يحميها RLS المبني على app.tenant_id. لذلك (القرار أ في
-- docs/features/STEP-02a-identity-sessions.md): يصل إليها school_auth وحده (AuthModule)،
-- ولا يملك school_app أي صلاحية عليها.

-- ─── 1) الدور school_auth: استعمال schema public دون CREATE ───
GRANT USAGE ON SCHEMA public TO school_auth;
-- سياسات العزل القياسية (TO PUBLIC) تُقيَّم لـ school_auth أيضاً.
GRANT EXECUTE ON FUNCTION app_current_tenant_id() TO school_auth;

-- ─── 2) سياق المستخدم (لمسار المصادقة فقط) ───
-- على نمط app_current_tenant_id: غياب السياق = NULL = صفر صفوف.
CREATE FUNCTION app_current_user_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY INVOKER
  AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
REVOKE ALL ON FUNCTION app_current_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_current_user_id() TO school_auth;

-- ─── 3) المستخدمون (عام على مستوى المنصة) ───
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- يُخزن مُطبَّعاً (trim + lowercase)، والفهرس الفريد على lower(email) يمنع التكرار بأي حالة أحرف.
  email text NOT NULL,
  full_name text NOT NULL,
  -- argon2id بصيغة PHC. لا يقرؤه إلا school_auth.
  password_hash text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT false,
  temp_password_expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  is_platform_admin boolean NOT NULL DEFAULT false,
  failed_login_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email))),
  CONSTRAINT users_email_format CHECK (
    char_length(email) BETWEEN 3 AND 254 AND email ~ '^[^@\s]+@[^@\s]+$'
  ),
  CONSTRAINT users_full_name_check CHECK (btrim(full_name) <> '' AND char_length(full_name) <= 200),
  CONSTRAINT users_failed_login_count_check CHECK (failed_login_count >= 0),
  -- الكلمة المؤقتة لها صلاحية فقط حين يُجبر المستخدم على تغييرها.
  CONSTRAINT users_temp_password_check CHECK (temp_password_expires_at IS NULL OR must_change_password)
);
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

-- ─── 4) العضويات (تابع لمدرسة، يتبع النمط) ───
CREATE TABLE school_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  user_id uuid NOT NULL REFERENCES users (id),
  status text NOT NULL DEFAULT 'active',
  is_owner boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT school_memberships_tenant_user_key UNIQUE (tenant_id, user_id),
  CONSTRAINT school_memberships_status_check CHECK (status IN ('active', 'disabled'))
);
CREATE INDEX school_memberships_user_idx ON school_memberships (user_id);
SELECT app_enable_tenant_isolation('school_memberships');

CREATE TRIGGER school_memberships_set_updated_at
  BEFORE UPDATE ON school_memberships
  FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

-- مسار المصادقة يقرأ عضويات مستخدم واحد عبر المدارس (قبل اختيار المدرسة).
-- قرار مكتوب (PERMISSIVE_POLICY_ALLOWLIST): FOR SELECT، لـ school_auth وحده، ومقيدة بـ app.user_id.
CREATE POLICY auth_user_memberships ON school_memberships
  AS PERMISSIVE FOR SELECT TO school_auth
  USING (user_id = app_current_user_id());

-- ─── 5) الجلسات (عام) ───
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- SHA-256 لرمز الجلسة (32 بايت عشوائية). الرمز نفسه لا يُخزن أبداً.
  token_hash bytea NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id),
  selected_tenant_id uuid REFERENCES tenants (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  absolute_expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoke_reason text,
  ip inet,
  user_agent text,
  CONSTRAINT sessions_token_hash_key UNIQUE (token_hash),
  CONSTRAINT sessions_token_hash_length CHECK (octet_length(token_hash) = 32),
  CONSTRAINT sessions_revoked_check CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL)),
  CONSTRAINT sessions_revoke_reason_check CHECK (
    revoke_reason IN (
      'logout', 'password_changed', 'expired', 'user_inactive', 'admin_reset', 'superseded'
    )
  ),
  CONSTRAINT sessions_user_agent_length CHECK (char_length(user_agent) <= 512)
);
CREATE INDEX sessions_active_user_idx ON sessions (user_id) WHERE revoked_at IS NULL;

-- ─── 6) طلبات إعادة تعيين كلمة المرور (عام). المعالجة في 02b ───
CREATE TABLE password_reset_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id),
  status text NOT NULL DEFAULT 'open',
  -- school: عضوية نشطة واحدة بالضبط، وليس مالكاً، وليس مدير منصة. غير ذلك: platform.
  routed_to text NOT NULL,
  target_tenant_id uuid REFERENCES tenants (id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  requester_ip inet,
  resolved_at timestamptz,
  resolved_by_user_id uuid REFERENCES users (id),
  CONSTRAINT password_reset_requests_status_check CHECK (
    status IN ('open', 'approved', 'rejected', 'expired')
  ),
  CONSTRAINT password_reset_requests_routed_to_check CHECK (routed_to IN ('school', 'platform')),
  CONSTRAINT password_reset_requests_target_check CHECK (
    (routed_to = 'school') = (target_tenant_id IS NOT NULL)
  ),
  CONSTRAINT password_reset_requests_resolution_check CHECK (
    resolved_by_user_id IS NULL OR resolved_at IS NOT NULL
  )
);
-- لا تتضاعف الطلبات المفتوحة للمستخدم نفسه (AUTH-004).
CREATE UNIQUE INDEX password_reset_requests_one_open_key
  ON password_reset_requests (user_id) WHERE status = 'open';
CREATE INDEX password_reset_requests_open_target_idx
  ON password_reset_requests (routed_to, target_tenant_id) WHERE status = 'open';

-- ─── 7) سجل التدقيق داخل المدرسة (تابع، النمط) ───
CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid REFERENCES users (id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  reason text,
  before jsonb,
  after jsonb,
  request_id text,
  UNIQUE (tenant_id, id),
  CONSTRAINT audit_logs_action_check CHECK (btrim(action) <> ''),
  CONSTRAINT audit_logs_entity_type_check CHECK (btrim(entity_type) <> '')
);
CREATE INDEX audit_logs_tenant_time_idx ON audit_logs (tenant_id, occurred_at DESC);
SELECT app_enable_tenant_isolation('audit_logs');

-- ─── 8) سجل تدقيق الهوية (عام): أحداث ما قبل اختيار المدرسة ───
CREATE TABLE auth_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  event text NOT NULL,
  user_id uuid REFERENCES users (id),
  selected_tenant_id uuid REFERENCES tenants (id),
  session_id uuid REFERENCES sessions (id),
  ip inet,
  user_agent text,
  request_id text,
  -- السبب وما شابه فقط. لا كلمات مرور ولا رموز ولا بريد غير مسجل.
  details jsonb NOT NULL DEFAULT '{}',
  CONSTRAINT auth_audit_logs_event_check CHECK (event IN (
    'login_succeeded', 'login_failed', 'login_rate_limited', 'logout', 'password_changed',
    'school_selected', 'password_reset_requested', 'password_reset_rate_limited',
    'platform_admin_bootstrapped', 'school_owner_created', 'platform_admin_password_reset'
  )),
  CONSTRAINT auth_audit_logs_user_agent_length CHECK (char_length(user_agent) <= 512)
);
CREATE INDEX auth_audit_logs_user_time_idx ON auth_audit_logs (user_id, occurred_at DESC);

-- append-only مزدوج: الصلاحيات أدناه، ثم trigger يرفض UPDATE/DELETE/TRUNCATE حتى للمالك.
CREATE FUNCTION app_forbid_audit_mutation() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog
  AS $$
BEGIN
  RAISE EXCEPTION 'سجل التدقيق % للإضافة فقط: لا تعديل ولا حذف', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END
$$;
REVOKE ALL ON FUNCTION app_forbid_audit_mutation() FROM PUBLIC;

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION app_forbid_audit_mutation();
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION app_forbid_audit_mutation();
CREATE TRIGGER auth_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON auth_audit_logs
  FOR EACH ROW EXECUTE FUNCTION app_forbid_audit_mutation();
CREATE TRIGGER auth_audit_logs_no_truncate
  BEFORE TRUNCATE ON auth_audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION app_forbid_audit_mutation();

-- ─── 9) عدادات حد المعدل (عام). المفتاح مجزأ: لا بريد ولا IP نصاً ───
CREATE TABLE auth_rate_limits (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window_start),
  CONSTRAINT auth_rate_limits_count_check CHECK (count > 0)
);

-- ─── 10) الصلاحيات ───
-- DEFAULT PRIVILEGES تمنح school_app CRUD على كل جدول جديد؛ تُسحب هنا صراحة.
REVOKE ALL ON TABLE users, sessions, password_reset_requests, auth_audit_logs, auth_rate_limits
  FROM school_app;
-- العضويات: قراءة فقط (RLS يقصرها على مدرسته). الإدارة في 02b.
REVOKE ALL ON TABLE school_memberships FROM school_app;
GRANT SELECT ON TABLE school_memberships TO school_app;
-- التدقيق داخل المدرسة: إضافة فقط. القراءة تُمنح في خطوة شاشة التدقيق.
REVOKE ALL ON TABLE audit_logs FROM school_app;
GRANT INSERT ON TABLE audit_logs TO school_app;

-- school_auth: الهوية فقط، وبأقل الصلاحيات.
GRANT SELECT, INSERT ON TABLE users TO school_auth;
GRANT UPDATE (
  full_name, password_hash, must_change_password, temp_password_expires_at,
  failed_login_count, locked_until, password_changed_at, last_login_at
) ON TABLE users TO school_auth;

GRANT SELECT, INSERT ON TABLE sessions TO school_auth;
GRANT UPDATE (last_seen_at, selected_tenant_id, revoked_at, revoke_reason)
  ON TABLE sessions TO school_auth;

GRANT SELECT, INSERT ON TABLE password_reset_requests TO school_auth;
GRANT UPDATE (status) ON TABLE password_reset_requests TO school_auth;

-- القراءة عبر auth_user_memberships، والإدراج بسياسة العزل القياسية (مع app.tenant_id).
GRANT SELECT, INSERT ON TABLE school_memberships TO school_auth;

GRANT INSERT ON TABLE auth_audit_logs TO school_auth;
-- بلا DELETE: تنظيف النوافذ القديمة مؤجل (دين تقني في docs/codebase-map.md).
GRANT SELECT, INSERT, UPDATE ON TABLE auth_rate_limits TO school_auth;

-- أسماء المدارس التي ينتمي إليها المستخدم الحالي فقط (/me). الاستعلام الفرعي نفسه مقيد بـ RLS.
GRANT SELECT ON TABLE tenants TO school_auth;
CREATE POLICY auth_member_tenants ON tenants
  AS PERMISSIVE FOR SELECT TO school_auth
  USING (EXISTS (SELECT 1 FROM school_memberships m WHERE m.tenant_id = tenants.id));

-- migrate:down
DROP POLICY IF EXISTS auth_member_tenants ON tenants;
REVOKE ALL ON TABLE tenants FROM school_auth;
DROP TABLE IF EXISTS
  auth_rate_limits, auth_audit_logs, audit_logs, password_reset_requests, sessions,
  school_memberships, users;
DROP FUNCTION IF EXISTS app_forbid_audit_mutation();
DROP FUNCTION IF EXISTS app_current_user_id();
REVOKE EXECUTE ON FUNCTION app_current_tenant_id() FROM school_auth;
REVOKE USAGE ON SCHEMA public FROM school_auth;
