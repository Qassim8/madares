import type { Client } from 'pg';

/**
 * الجداول العامة (بلا tenant_id) المسموحة في schema public.
 * أي جدول عام جديد (مثل currencies في الخطوة 05) يُضاف هنا بقرار صريح مكتوب في خطة خطوته.
 */
export const GLOBAL_TABLES: readonly string[] = ['schema_migrations', 'tenants'];

/** دوال SECURITY DEFINER المسموحة في public. فارغة: أي دالة كهذه تحتاج قراراً صريحاً. */
export const SECURITY_DEFINER_ALLOWLIST: readonly string[] = [];

/** أدوار التشغيل التي لا يجوز أن تملك DDL أو تتجاوز RLS. */
export const RUNTIME_ROLES = ['school_app', 'school_platform'] as const;

interface TenantTableRow {
  table_name: string;
  rls: boolean;
  forced: boolean;
  not_null: boolean;
  has_tenants_fk: boolean;
  has_tenant_id_unique: boolean;
  isolating_policies: number;
  loose_policies: number;
}

/**
 * يعيد مخالفات نمط الجداول التابعة لمدرسة في public: كل جدول فيه tenant_id يجب أن يكون
 * عليه RLS مفعّل ومفروض، وسياسة تقارن tenant_id بـ app_current_tenant_id() في USING وWITH CHECK،
 * ولا سياسة أخرى لا تقيّد بالمدرسة، وأن يكون tenant_id NOT NULL ومفتاحاً أجنبياً إلى tenants،
 * وأن يوجد UNIQUE (tenant_id, id).
 */
export async function findTenantTableViolations(client: Client): Promise<string[]> {
  const { rows } = await client.query<TenantTableRow>(`
    SELECT c.relname AS table_name,
           c.relrowsecurity AS rls,
           c.relforcerowsecurity AS forced,
           a.attnotnull AS not_null,
           EXISTS (
             SELECT 1 FROM pg_constraint k
             WHERE k.conrelid = c.oid AND k.contype = 'f'
               AND k.confrelid = 'public.tenants'::regclass AND k.conkey = ARRAY[a.attnum]
           ) AS has_tenants_fk,
           EXISTS (
             SELECT 1 FROM pg_constraint k
             WHERE k.conrelid = c.oid AND k.contype IN ('u', 'p')
               AND (SELECT array_agg(x.attname::text ORDER BY x.attname::text)
                    FROM unnest(k.conkey) AS u(n)
                    JOIN pg_attribute x ON x.attrelid = c.oid AND x.attnum = u.n)
                   = ARRAY['id', 'tenant_id']
           ) AS has_tenant_id_unique,
           (SELECT count(*)::int FROM pg_policy p
            WHERE p.polrelid = c.oid AND p.polcmd = '*' AND p.polpermissive
              AND pg_get_expr(p.polqual, p.polrelid) = '(tenant_id = app_current_tenant_id())'
              AND pg_get_expr(p.polwithcheck, p.polrelid) = '(tenant_id = app_current_tenant_id())'
           ) AS isolating_policies,
           (SELECT count(*)::int FROM pg_policy p
            WHERE p.polrelid = c.oid AND p.polpermissive
              AND (p.polqual IS NULL
                   OR position('app_current_tenant_id()' in pg_get_expr(p.polqual, p.polrelid)) = 0)
              AND (p.polwithcheck IS NULL
                   OR position('app_current_tenant_id()' in pg_get_expr(p.polwithcheck, p.polrelid)) = 0)
           ) AS loose_policies
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
  `);

  return rows.flatMap((row) => {
    const problems: string[] = [];
    if (!row.rls) problems.push('RLS غير مفعّل');
    if (!row.forced) problems.push('RLS غير مفروض (FORCE)');
    if (row.isolating_policies === 0) problems.push('لا سياسة tenant_isolation');
    if (row.loose_policies > 0) problems.push('سياسة متساهلة لا تقيّد بالمدرسة');
    if (!row.not_null) problems.push('tenant_id يقبل NULL');
    if (!row.has_tenants_fk) problems.push('tenant_id ليس مفتاحاً أجنبياً إلى tenants');
    if (!row.has_tenant_id_unique) problems.push('لا UNIQUE (tenant_id, id)');
    return problems.map((problem) => `${row.table_name}: ${problem}`);
  });
}

/** جداول public بلا tenant_id وليست في GLOBAL_TABLES. */
export async function findUnlistedGlobalTables(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ table_name: string }>(`
    SELECT c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
      AND NOT EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
      )
    ORDER BY c.relname
  `);
  return rows.map((row) => row.table_name).filter((name) => !GLOBAL_TABLES.includes(name));
}

/** views تتجاوز RLS بصلاحيات مالكها ما لم تكن security_invoker؛ والـ materialized views دائماً. */
export async function findUnsafeViews(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ view_name: string }>(`
    SELECT c.relname AS view_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND (c.relkind = 'm'
           OR (c.relkind = 'v' AND NOT EXISTS (
                 SELECT 1 FROM unnest(coalesce(c.reloptions, '{}')) AS o
                 WHERE lower(o) IN ('security_invoker=true', 'security_invoker=on', 'security_invoker=1'))))
    ORDER BY c.relname
  `);
  return rows.map((row) => row.view_name);
}

/** دوال SECURITY DEFINER في public خارج القائمة المسموحة. */
export async function findUnlistedSecurityDefinerFunctions(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ signature: string }>(`
    SELECT p.oid::regprocedure::text AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
    ORDER BY 1
  `);
  return rows
    .map((row) => row.signature)
    .filter((signature) => !SECURITY_DEFINER_ALLOWLIST.includes(signature));
}
