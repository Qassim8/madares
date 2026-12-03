import type { Client } from 'pg';

/**
 * الجداول العامة (بلا tenant_id) المسموحة في schema public.
 * أي جدول عام جديد (مثل currencies في الخطوة 05) يُضاف هنا بقرار صريح مكتوب في خطة خطوته.
 * الخطوة 02a (docs/features/STEP-02a-identity-sessions.md، القرار أ): جداول الهوية تُقرأ قبل اختيار
 * المدرسة، فهي عامة، ويصل إليها school_auth وحده (school_app بلا أي صلاحية؛ يتحقق منه الحارس).
 */
export const GLOBAL_TABLES: readonly string[] = [
  'schema_migrations',
  'tenants',
  'users',
  'sessions',
  'password_reset_requests',
  'auth_audit_logs',
  'auth_rate_limits',
];

/** جداول الهوية العامة: لا صلاحية لـ school_app عليها إطلاقاً (الخطوة 02a). */
export const AUTH_ONLY_TABLES: readonly string[] = [
  'users',
  'sessions',
  'password_reset_requests',
  'auth_audit_logs',
  'auth_rate_limits',
];

/** دوال SECURITY DEFINER المسموحة في public. فارغة: أي دالة كهذه تحتاج قراراً صريحاً. */
export const SECURITY_DEFINER_ALLOWLIST: readonly string[] = [];

/** أدوار التشغيل التي لا يجوز أن تملك DDL أو تتجاوز RLS. */
export const RUNTIME_ROLES = ['school_app', 'school_platform', 'school_auth'] as const;

/**
 * سياسات PERMISSIVE مستثناة من القاعدة الصارمة، بصيغة 'table.policy'. أي استثناء يحتاج قراراً صريحاً.
 * (سياسات RESTRICTIVE مسموحة دائماً لأنها تضيّق فقط.)
 * - school_memberships.auth_user_memberships (الخطوة 02a): FOR SELECT، لـ school_auth وحده، ومقيدة
 *   بـ app.user_id: مسار الدخول يقرأ عضويات مستخدم واحد عبر المدارس قبل اختيار المدرسة.
 *   الحارس يتحقق من شكلها بالضبط (rls-guard.int-spec.ts).
 * - school_memberships.auth_target_memberships (الخطوة 02b): مثلها بالضبط لكن بـ app.target_user_id
 *   (المستخدم المستهدف بعملية إدارية): حساب توجيه إعادة التعيين على كل عضوياته لحظة التنفيذ.
 */
export const PERMISSIVE_POLICY_ALLOWLIST: readonly string[] = [
  'school_memberships.auth_user_memberships',
  'school_memberships.auth_target_memberships',
];

/**
 * قيود/فهارس UNIQUE على جداول تابعة لمدرسة لا تتضمن tenant_id، بصيغة 'table.index'. فارغة:
 * التفرد العابر للمدارس يكشف وجود بيانات مدرسة أخرى عبر أخطاء التكرار.
 */
export const UNIQUE_WITHOUT_TENANT_ALLOWLIST: readonly string[] = [];

/**
 * جداول تابعة لمدرسة معفاة من إلزام branch_id (DEC-020، البند 7.7 في المرجع)، بصيغة 'table: السبب'.
 * كل جدول تشغيلي جديد يحمل `branch_id uuid NOT NULL` ومفتاحاً مركباً (tenant_id, branch_id) → branches،
 * فيُفعَّل تعدد الفروع في 1.2 دون ترحيل بيانات تشغيلية. أي إضافة هنا بقرار صريح في خطة خطوتها.
 */
export const BRANCH_EXEMPT_TABLES: Readonly<Record<string, string>> = {
  branches: 'جدول الفروع نفسه',
  school_memberships: 'هوية: العضوية على مستوى المدرسة (النطاق في membership_roles)',
  roles: 'صلاحيات: الأدوار على مستوى المدرسة',
  membership_roles: 'صلاحيات: إسناد الأدوار، ونطاق branch يُفعَّل في 1.2',
  audit_logs: 'تدقيق على مستوى المدرسة',
  school_work_settings: 'إعدادات المدرسة (ORG-010): الفرع الرئيسي يرثها، والتجاوز لكل فرع في 1.2',
  school_holidays: 'عطلات المدرسة (ORG-010): الفرع الرئيسي يرثها، والتجاوز لكل فرع في 1.2',
};

/** التعبير القياسي لسياسة العزل كما يعيده pg_get_expr. */
export const ISOLATION_EXPRESSION = '(tenant_id = app_current_tenant_id())';

/** الجداول التابعة لمدرسة: كل جدول عادي/مقسّم في public فيه عمود tenant_id. */
const TENANT_TABLES_CTE = `
  WITH tenant_tables AS (
    SELECT c.oid, c.relname, a.attnum AS tenant_attnum, a.attnotnull AS tenant_not_null
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  )
`;

interface TenantTableRow {
  table_name: string;
  rls: boolean;
  forced: boolean;
  not_null: boolean;
  has_tenants_fk: boolean;
  has_tenant_id_unique: boolean;
  isolating_policies: number;
}

/**
 * يعيد كل مخالفات نمط الجداول التابعة لمدرسة في public. لكل جدول فيه tenant_id:
 * - RLS مفعّل ومفروض، وسياسة عزل قياسية واحدة على الأقل.
 * - tenant_id NOT NULL ومفتاح أجنبي إلى tenants، وUNIQUE (tenant_id, id).
 * - كل سياسة PERMISSIVE تطابق النمط تماماً (findLoosePolicies).
 * - كل مفتاح أجنبي إلى جدول تابع آخر مركب يربط tenant_id بـ tenant_id (findCrossTenantForeignKeys).
 * - كل جدول خارج BRANCH_EXEMPT_TABLES يحمل branch_id NOT NULL بمفتاح مركب (findMissingBranchColumns).
 * - لا UNIQUE دون tenant_id عدا المفتاح الأساسي (id) (findUniqueWithoutTenant).
 */
export async function findTenantTableViolations(client: Client): Promise<string[]> {
  const { rows } = await client.query<TenantTableRow>(
    `
    ${TENANT_TABLES_CTE}
    SELECT t.relname AS table_name,
           c.relrowsecurity AS rls,
           c.relforcerowsecurity AS forced,
           t.tenant_not_null AS not_null,
           EXISTS (
             SELECT 1 FROM pg_constraint k
             WHERE k.conrelid = t.oid AND k.contype = 'f'
               AND k.confrelid = 'public.tenants'::regclass AND k.conkey = ARRAY[t.tenant_attnum]
           ) AS has_tenants_fk,
           EXISTS (
             SELECT 1 FROM pg_constraint k
             WHERE k.conrelid = t.oid AND k.contype IN ('u', 'p')
               AND (SELECT array_agg(x.attname::text ORDER BY x.attname::text)
                    FROM unnest(k.conkey) AS u(n)
                    JOIN pg_attribute x ON x.attrelid = t.oid AND x.attnum = u.n)
                   = ARRAY['id', 'tenant_id']
           ) AS has_tenant_id_unique,
           (SELECT count(*)::int FROM pg_policy p
            WHERE p.polrelid = t.oid AND p.polpermissive AND p.polcmd = '*'
              AND p.polroles = '{0}'::oid[]
              AND pg_get_expr(p.polqual, p.polrelid) = $1
              AND pg_get_expr(p.polwithcheck, p.polrelid) = $1
           ) AS isolating_policies
    FROM tenant_tables t
    JOIN pg_class c ON c.oid = t.oid
    ORDER BY t.relname
  `,
    [ISOLATION_EXPRESSION],
  );

  const base = rows.flatMap((row) => {
    const problems: string[] = [];
    if (!row.rls) problems.push('RLS غير مفعّل');
    if (!row.forced) problems.push('RLS غير مفروض (FORCE)');
    if (row.isolating_policies === 0) problems.push('لا سياسة tenant_isolation');
    if (!row.not_null) problems.push('tenant_id يقبل NULL');
    if (!row.has_tenants_fk) problems.push('tenant_id ليس مفتاحاً أجنبياً إلى tenants');
    if (!row.has_tenant_id_unique) problems.push('لا UNIQUE (tenant_id, id)');
    return problems.map((problem) => `${row.table_name}: ${problem}`);
  });

  return [
    ...base,
    ...(await findMissingBranchColumns(client)),
    ...(await findLoosePolicies(client)),
    ...(await findCrossTenantForeignKeys(client)),
    ...(await findUniqueWithoutTenant(client)),
  ];
}

/**
 * DEC-020: كل جدول تابع لمدرسة (خارج BRANCH_EXEMPT_TABLES) يحمل `branch_id uuid NOT NULL` ومفتاحاً
 * أجنبياً مركباً (tenant_id, branch_id) → branches (tenant_id, id) بهذا الترتيب بالضبط.
 */
export async function findMissingBranchColumns(client: Client): Promise<string[]> {
  const exempt = Object.keys(BRANCH_EXEMPT_TABLES);
  const { rows } = await client.query<{
    table_name: string;
    col_type: string | null;
    col_not_null: boolean | null;
    has_composite_fk: boolean;
  }>(
    `
    ${TENANT_TABLES_CTE}
    SELECT t.relname AS table_name,
           (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a
            WHERE a.attrelid = t.oid AND a.attname = 'branch_id' AND NOT a.attisdropped) AS col_type,
           (SELECT a.attnotnull FROM pg_attribute a
            WHERE a.attrelid = t.oid AND a.attname = 'branch_id' AND NOT a.attisdropped) AS col_not_null,
           EXISTS (
             SELECT 1 FROM pg_constraint k
             WHERE k.conrelid = t.oid AND k.contype = 'f'
               AND k.confrelid = 'public.branches'::regclass
               AND (SELECT array_agg(x.attname::text ORDER BY u.ord)
                    FROM unnest(k.conkey) WITH ORDINALITY AS u(n, ord)
                    JOIN pg_attribute x ON x.attrelid = t.oid AND x.attnum = u.n)
                   = ARRAY['tenant_id', 'branch_id']
               AND (SELECT array_agg(x.attname::text ORDER BY u.ord)
                    FROM unnest(k.confkey) WITH ORDINALITY AS u(n, ord)
                    JOIN pg_attribute x ON x.attrelid = k.confrelid AND x.attnum = u.n)
                   = ARRAY['tenant_id', 'id']
           ) AS has_composite_fk
    FROM tenant_tables t
    WHERE NOT (t.relname = ANY ($1::text[]))
    ORDER BY t.relname
  `,
    [exempt],
  );
  return rows.flatMap((row) => {
    const problems: string[] = [];
    if (row.col_type === null) problems.push('لا عمود branch_id (DEC-020)');
    else {
      if (row.col_type !== 'uuid') problems.push('branch_id ليس uuid');
      if (!row.col_not_null) problems.push('branch_id يقبل NULL');
    }
    if (!row.has_composite_fk) {
      problems.push('لا مفتاح أجنبي مركب (tenant_id, branch_id) → branches (tenant_id, id)');
    }
    return problems.map((problem) => `${row.table_name}: ${problem}`);
  });
}

/**
 * قاعدة صارمة: على جدول تابع لمدرسة، كل سياسة PERMISSIVE يجب أن تكون FOR ALL، وTO PUBLIC،
 * وUSING وWITH CHECK كلاهما بالتعبير القياسي. السياسات المتساهلة تُجمع بـ OR، فأي سياسة
 * أخرى توسّع الوصول. RESTRICTIVE مسموحة (تُجمع بـ AND فتضيّق فقط).
 */
export async function findLoosePolicies(client: Client): Promise<string[]> {
  const { rows } = await client.query<{
    table_name: string;
    policy_name: string;
    cmd: string;
    to_public: boolean;
    using_expr: string | null;
    check_expr: string | null;
  }>(`
    ${TENANT_TABLES_CTE}
    SELECT t.relname AS table_name, p.polname AS policy_name, p.polcmd::text AS cmd,
           p.polroles = '{0}'::oid[] AS to_public,
           pg_get_expr(p.polqual, p.polrelid) AS using_expr,
           pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
    FROM tenant_tables t
    JOIN pg_policy p ON p.polrelid = t.oid
    WHERE p.polpermissive
    ORDER BY t.relname, p.polname
  `);

  return rows.flatMap((row) => {
    if (PERMISSIVE_POLICY_ALLOWLIST.includes(`${row.table_name}.${row.policy_name}`)) return [];
    const problems: string[] = [];
    if (row.cmd !== '*') problems.push('ليست FOR ALL');
    if (!row.to_public) problems.push('ليست TO PUBLIC');
    if (row.using_expr !== ISOLATION_EXPRESSION)
      problems.push(`USING ${row.using_expr ?? '(لا شيء)'}`);
    if (row.check_expr !== ISOLATION_EXPRESSION) {
      problems.push(`WITH CHECK ${row.check_expr ?? '(لا شيء)'}`);
    }
    return problems.length === 0
      ? []
      : [
          `${row.table_name}: سياسة ${row.policy_name} PERMISSIVE لا تطابق النمط: ${problems.join('، ')}`,
        ];
  });
}

/**
 * فحص المفاتيح الأجنبية لا يخضع لـ RLS، فمفتاح عادي (x_id) → (id) بين جدولين تابعين يسمح
 * بربط سجل مدرسة بسجل مدرسة أخرى. المطلوب: (tenant_id, x_id) → (tenant_id, id).
 */
export async function findCrossTenantForeignKeys(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ table_name: string; fk_name: string; target: string }>(`
    ${TENANT_TABLES_CTE}
    SELECT src.relname AS table_name, k.conname AS fk_name, dst.relname AS target
    FROM pg_constraint k
    JOIN tenant_tables src ON src.oid = k.conrelid
    JOIN tenant_tables dst ON dst.oid = k.confrelid
    WHERE k.contype = 'f'
      AND NOT EXISTS (
        SELECT 1 FROM unnest(k.conkey, k.confkey) AS pair(src_attnum, dst_attnum)
        WHERE pair.src_attnum = src.tenant_attnum AND pair.dst_attnum = dst.tenant_attnum
      )
    ORDER BY src.relname, k.conname
  `);
  return rows.map(
    (row) =>
      `${row.table_name}: المفتاح الأجنبي ${row.fk_name} إلى ${row.target} ليس مركباً بـ (tenant_id, ...) في الطرفين`,
  );
}

/**
 * قيود وفهارس UNIQUE (بما فيها الجزئية والتعبيرية) على جداول تابعة لمدرسة لا تتضمن tenant_id،
 * عدا المفتاح الأساسي (id) وحده.
 */
export async function findUniqueWithoutTenant(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ table_name: string; index_name: string }>(`
    ${TENANT_TABLES_CTE}
    SELECT t.relname AS table_name, ic.relname AS index_name
    FROM tenant_tables t
    JOIN pg_index i ON i.indrelid = t.oid AND i.indisunique
    JOIN pg_class ic ON ic.oid = i.indexrelid
    -- أعمدة المفتاح فقط (أعمدة INCLUDE لا تقيّد التفرد).
    WHERE NOT EXISTS (
        SELECT 1 FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS key(attnum, ord)
        WHERE key.ord <= i.indnkeyatts AND key.attnum = t.tenant_attnum
      )
      AND NOT (
        i.indisprimary AND i.indnkeyatts = 1 AND i.indexprs IS NULL
        AND (SELECT a.attname FROM pg_attribute a
             WHERE a.attrelid = t.oid AND a.attnum = i.indkey[0]) = 'id'
      )
    ORDER BY t.relname, ic.relname
  `);
  return rows
    .filter(
      (row) => !UNIQUE_WITHOUT_TENANT_ALLOWLIST.includes(`${row.table_name}.${row.index_name}`),
    )
    .map((row) => `${row.table_name}: UNIQUE ${row.index_name} لا يتضمن tenant_id`);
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
