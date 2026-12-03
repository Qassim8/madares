-- migrate:up
-- الخطوة 04 (الجزء 2): إعدادات المدرسة (أيام الدوام والعطلات) وصلاحيتا settings.read/settings.manage.
-- docs/features/STEP-04-users-settings.md. يعمل بدور school_owner.
--
-- الجدولان على مستوى المدرسة، والفرع الرئيسي يرثهما (DEC-020، ORG-010)؛ فهما في BRANCH_EXEMPT_TABLES
-- بسبب موثق، وتجاوزهما لكل فرع في 1.2 بجدول إضافي. لا يحسب بهما شيء قبل الحضور (الخطوة 11).

-- أيام الدوام الأسبوعية: صف واحد لكل مدرسة، بترقيم ISO (1 الاثنين ... 7 الأحد). غياب الصف = الافتراضي
-- (الأحد إلى الخميس) في الخدمة. التفرد وصحة القيم في zod؛ القاعدة تضمن المدى والحجم.
CREATE TABLE school_work_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  work_days smallint[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT school_work_settings_tenant_key UNIQUE (tenant_id),
  CONSTRAINT school_work_settings_days_check CHECK (
    cardinality(work_days) BETWEEN 1 AND 7
    AND work_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]
  )
);
SELECT app_enable_tenant_isolation('school_work_settings');
CREATE TRIGGER school_work_settings_set_updated_at
  BEFORE UPDATE ON school_work_settings
  FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

-- العطلات والإجازات (اسم وتاريخ بداية ونهاية شاملان).
CREATE TABLE school_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  name text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT school_holidays_name_check CHECK (btrim(name) <> '' AND char_length(name) <= 100),
  CONSTRAINT school_holidays_range_check CHECK (ends_on >= starts_on)
);
CREATE INDEX school_holidays_tenant_starts_idx ON school_holidays (tenant_id, starts_on);
SELECT app_enable_tenant_isolation('school_holidays');
CREATE TRIGGER school_holidays_set_updated_at
  BEFORE UPDATE ON school_holidays
  FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

-- ─── الصلاحيات الجديدة في الأدوار الافتراضية ───
-- general_manager: settings.read وsettings.manage. branch_manager: settings.read فقط (قرار 04).
CREATE OR REPLACE FUNCTION app_seed_default_roles() RETURNS void
  LANGUAGE sql VOLATILE SECURITY INVOKER
  SET search_path = pg_catalog, public
  AS $$
    INSERT INTO public.roles (tenant_id, system_key, name, description, permissions)
    SELECT public.app_current_tenant_id(), d.system_key, d.name, d.description, d.permissions
    FROM (VALUES
      ('general_manager', 'المدير العام',
       'الإشراف على العمليات والتقارير وفق ما يسمح به المالك',
       ARRAY['roles.read', 'settings.manage', 'settings.read', 'users.manage', 'users.read',
             'users.reset_password']),
      ('branch_manager', 'مدير الفرع',
       'متابعة الطلاب والموظفين والحضور والجداول والتقارير',
       ARRAY['settings.read', 'users.read']),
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

-- المدارس القائمة: تُضاف الصلاحيات إلى الدورين الافتراضيين (الأدوار الافتراضية لا يعدّلها أحد، وإضافة
-- بلا تكرار تحفظ أي ترتيب). الأدوار المخصصة لا تُمس. نمط ترحيلات البيانات العابرة للمدارس (D-5).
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
    UPDATE roles SET permissions = (
      SELECT array_agg(DISTINCT p ORDER BY p)
      FROM unnest(permissions || ARRAY['settings.manage', 'settings.read']) AS p
    ) WHERE system_key = 'general_manager';
    UPDATE roles SET permissions = (
      SELECT array_agg(DISTINCT p ORDER BY p)
      FROM unnest(permissions || ARRAY['settings.read']) AS p
    ) WHERE system_key = 'branch_manager';
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END
$$;

-- migrate:down
-- إرجاع الدالة والأدوار إلى ما بعد 02b.
CREATE OR REPLACE FUNCTION app_seed_default_roles() RETURNS void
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
    UPDATE roles SET permissions = array_remove(array_remove(permissions, 'settings.manage'), 'settings.read')
    WHERE system_key IN ('general_manager', 'branch_manager');
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END
$$;

DROP TABLE IF EXISTS school_holidays, school_work_settings;
