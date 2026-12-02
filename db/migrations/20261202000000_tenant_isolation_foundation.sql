-- migrate:up
-- الخطوة 01: أساس عزل المدارس.
-- يعمل بدور school_owner. الأدوار نفسها تُنشأ خارج الترحيلات (db/init/01-roles.sql)،
-- وهذا الترحيل يفشل عمداً إن لم تكن موجودة.

-- ─── 1) schema public: لا وصول لـ PUBLIC، والاستعمال (دون CREATE) لدوري التشغيل صراحة ───
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO school_app, school_platform;

-- ─── 2) صلاحيات افتراضية لكل ما ينشئه school_owner لاحقاً ───
-- كل جدول جديد يحصل عليها school_app تلقائياً (لا TRUNCATE: يتجاوز RLS).
-- الجداول المالية تسحب DELETE صراحة في ترحيلها (لا حذف مالي).
ALTER DEFAULT PRIVILEGES FOR ROLE school_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO school_app;
ALTER DEFAULT PRIVILEGES FOR ROLE school_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO school_app;
-- لا EXECUTE افتراضياً لأحد على الدوال الجديدة: كل دالة تُمنح صراحة.
ALTER DEFAULT PRIVILEGES FOR ROLE school_owner
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- جدول dbmate للمالك وحده.
REVOKE ALL ON TABLE schema_migrations FROM PUBLIC, school_app, school_platform;

-- ─── 3) سياق المدرسة ───
-- غياب السياق (NULL أو '' بعد انتهاء معاملة سابقة على الاتصال نفسه) = NULL = صفر صفوف.
-- قيمة غير صالحة كـ uuid = خطأ تحويل، فيفشل الاستعلام كاملاً ولا يعرض شيئاً.
-- لا SET search_path هنا عمداً كي تبقى الدالة قابلة للدمج (inline) في السياسات.
CREATE FUNCTION app_current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY INVOKER
  AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;
REVOKE ALL ON FUNCTION app_current_tenant_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_current_tenant_id() TO school_app, school_platform;

-- ─── 4) updated_at مشترك لكل جدول ───
CREATE FUNCTION app_set_updated_at() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app_set_updated_at() FROM PUBLIC;

-- ─── 5) النمط: تفعيل العزل على جدول تابع لمدرسة ───
-- تُستدعى في كل ترحيل بعد CREATE TABLE: SELECT app_enable_tenant_isolation('students');
-- تتحقق من الأعمدة والقيود (وترمي خطأ إن نقص شيء)، ثم تفعّل RLS وFORCE وتنشئ السياسة.
-- SECURITY INVOKER: تعمل بصلاحيات من يشغّلها (المالك أثناء الترحيل)، ولا EXECUTE لغيره.
CREATE FUNCTION app_enable_tenant_isolation(tbl regclass) RETURNS void
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  tenant_attnum smallint;
BEGIN
  SELECT a.attnum INTO tenant_attnum
  FROM pg_attribute a
  WHERE a.attrelid = tbl AND a.attname = 'tenant_id' AND NOT a.attisdropped
    AND a.atttypid = 'uuid'::regtype AND a.attnotnull;

  IF tenant_attnum IS NULL THEN
    RAISE EXCEPTION '%: يجب أن يحتوي العمود tenant_id uuid NOT NULL', tbl;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid = tbl AND c.contype = 'f'
      AND c.confrelid = 'public.tenants'::regclass
      AND c.conkey = ARRAY[tenant_attnum]
  ) THEN
    RAISE EXCEPTION '%: يجب أن يكون tenant_id مفتاحاً أجنبياً إلى tenants(id)', tbl;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conrelid = tbl AND c.contype IN ('u', 'p')
      AND (
        SELECT array_agg(a.attname::text ORDER BY a.attname::text)
        FROM unnest(c.conkey) AS k(attnum)
        JOIN pg_attribute a ON a.attrelid = tbl AND a.attnum = k.attnum
      ) = ARRAY['id', 'tenant_id']
  ) THEN
    RAISE EXCEPTION '%: يجب وجود UNIQUE (tenant_id, id) لتمكين المفاتيح الأجنبية المركبة', tbl;
  END IF;

  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', tbl);
  -- TO PUBLIC: تنطبق على كل دور لا يتجاوز RLS (حتى المالك بسبب FORCE)، فالافتراض هو المنع.
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s AS PERMISSIVE FOR ALL TO PUBLIC '
    'USING (tenant_id = app_current_tenant_id()) '
    'WITH CHECK (tenant_id = app_current_tenant_id())',
    tbl);
END
$$;
REVOKE ALL ON FUNCTION app_enable_tenant_isolation(regclass) FROM PUBLIC;

-- ─── 6) جدول المدارس ───
CREATE TABLE tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  default_timezone text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenants_slug_key UNIQUE (slug),
  CONSTRAINT tenants_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT tenants_slug_format CHECK (
    slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 50
  ),
  CONSTRAINT tenants_status_check CHECK (status IN ('active', 'suspended'))
);

-- المنطقة الزمنية اسم IANA معروف للخادم (مثل Asia/Riyadh). CHECK لا يقبل استعلاماً، فالفحص في trigger.
CREATE FUNCTION app_validate_tenant_timezone() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog
  AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.default_timezone) THEN
    RAISE EXCEPTION 'منطقة زمنية غير معروفة: %', NEW.default_timezone
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tenants_default_timezone_check';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app_validate_tenant_timezone() FROM PUBLIC;

CREATE TRIGGER tenants_validate_timezone
  BEFORE INSERT OR UPDATE OF default_timezone ON tenants
  FOR EACH ROW EXECUTE FUNCTION app_validate_tenant_timezone();

CREATE TRIGGER tenants_set_updated_at
  BEFORE UPDATE ON tenants
  FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;

-- داخل سياق مدرسة: يرى كل دور صف مدرسته فقط.
CREATE POLICY tenant_self_read ON tenants
  AS PERMISSIVE FOR SELECT TO PUBLIC
  USING (id = app_current_tenant_id());

-- مسار مدير المنصة: عابر للمدارس على هذا الجدول وحده (لا صلاحية له على غيره).
CREATE POLICY platform_manage ON tenants
  AS PERMISSIVE FOR ALL TO school_platform
  USING (true) WITH CHECK (true);

-- school_app: قراءة فقط (والسياسة تقصرها على مدرسته). لا إنشاء ولا تعديل ولا حذف.
REVOKE ALL ON TABLE tenants FROM school_app;
GRANT SELECT ON TABLE tenants TO school_app;

-- school_platform: إنشاء وقراءة، وتعديل أعمدة محددة. slug ثابت، ولا حذف.
GRANT SELECT, INSERT ON TABLE tenants TO school_platform;
GRANT UPDATE (name, status, default_timezone) ON TABLE tenants TO school_platform;

-- migrate:down
DROP TABLE IF EXISTS tenants;
DROP FUNCTION IF EXISTS app_validate_tenant_timezone();
DROP FUNCTION IF EXISTS app_enable_tenant_isolation(regclass);
DROP FUNCTION IF EXISTS app_set_updated_at();
DROP FUNCTION IF EXISTS app_current_tenant_id();

ALTER DEFAULT PRIVILEGES FOR ROLE school_owner
  GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE school_owner IN SCHEMA public
  REVOKE USAGE, SELECT ON SEQUENCES FROM school_app;
ALTER DEFAULT PRIVILEGES FOR ROLE school_owner IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM school_app;

REVOKE USAGE ON SCHEMA public FROM school_app, school_platform;
GRANT USAGE ON SCHEMA public TO PUBLIC;
