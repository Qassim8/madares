-- migrate:up
-- الخطوة 04 (الجزء 1)، قرار DEC-020: الفروع المتعددة مؤجلة إلى إصدار المنتج 1.2، لكن لكل مدرسة فرع
-- رئيسي واحد مخفي من الآن، وكل جدول تشغيلي قادم يحمل branch_id (يفرضه الحارس). يعمل بدور school_owner.
-- docs/features/STEP-04-users-settings.md. لا عمود دولة ولا منطقة زمنية ولا عملة هنا: الفرع يرث
-- المدرسة، وتُضاف أعمدة التجاوز القابلة لـ NULL في 1.2 بلا كلفة (OPEN-022).

CREATE TABLE branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  name text NOT NULL,
  is_main boolean NOT NULL DEFAULT false,
  -- الأرشفة نفسها مؤجلة إلى 1.2؛ العمود الآن كي لا يلزم DDL حينها.
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT branches_name_check CHECK (btrim(name) <> '' AND char_length(name) <= 200),
  CONSTRAINT branches_status_check CHECK (status IN ('active', 'archived'))
);
-- فرع رئيسي واحد فقط لكل مدرسة، على مستوى القاعدة.
CREATE UNIQUE INDEX branches_one_main_per_tenant ON branches (tenant_id) WHERE is_main;
SELECT app_enable_tenant_isolation('branches');

CREATE TRIGGER branches_set_updated_at
  BEFORE UPDATE ON branches
  FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

-- لا فرع غير رئيسي من أي دور تشغيل قبل 1.2 (RESTRICTIVE تضيّق فقط). مع الفهرس الجزئي أعلاه:
-- فرع رئيسي واحد بالضبط، ولا تعديل ولا حذف (الصلاحيات أدناه). 1.2 يرفع القيد بترحيل صريح.
CREATE POLICY branches_main_only_insert ON branches
  AS RESTRICTIVE FOR INSERT TO PUBLIC
  WITH CHECK (is_main);
REVOKE UPDATE, DELETE ON TABLE branches FROM school_app;

-- الفرع الرئيسي للمدرسة الحالية (باسمها وقت الإنشاء). لا تكرر الموجود، فإعادة المحاولة آمنة.
-- تُستدعى هنا لكل مدرسة موجودة، ومن SchoolProvisioningService لكل مدرسة جديدة.
CREATE FUNCTION app_ensure_main_branch() RETURNS void
  LANGUAGE sql VOLATILE SECURITY INVOKER
  SET search_path = pg_catalog, public
  AS $$
    INSERT INTO public.branches (tenant_id, name, is_main)
    SELECT t.id, left(t.name, 200), true
    FROM public.tenants t
    WHERE t.id = public.app_current_tenant_id()
    ON CONFLICT DO NOTHING
  $$;
REVOKE ALL ON FUNCTION app_ensure_main_branch() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_ensure_main_branch() TO school_app;

-- الفرع الرئيسي لكل مدرسة موجودة (نمط ترحيلات البيانات العابرة للمدارس، D-5 في 02b).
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
    PERFORM app_ensure_main_branch();
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END
$$;

-- migrate:down
DROP FUNCTION IF EXISTS app_ensure_main_branch();
DROP TABLE IF EXISTS branches;
