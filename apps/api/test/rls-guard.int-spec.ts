import type { Client } from 'pg';
import { asApp, asOwner } from './support/db.js';
import {
  createIsolationTables,
  dropIsolationTables,
  ISOLATION_ITEMS,
} from './support/isolation-tables.js';
import {
  AUTH_ONLY_TABLES,
  findMissingBranchColumns,
  findTenantTableViolations,
  findUnlistedGlobalTables,
  findUnlistedSecurityDefinerFunctions,
  findUnsafeViews,
  RUNTIME_ROLES,
} from './support/rls-guard.js';

/**
 * حارس للمستقبل: يفحص pg_catalog فعلياً بعد كل الترحيلات، فيحمي كل خطوة قادمة تلقائياً.
 * إن فشل بعد ترحيل جديد: طبّق النمط على الجدول (app_enable_tenant_isolation)، أو أضفه إلى
 * GLOBAL_TABLES بقرار صريح مكتوب في خطة الخطوة. انظر docs/codebase-map.md.
 */
/** مخالفات نمط العزل دون قاعدة branch_id (لها اختبارات مستقلة أدناه)، كي تبقى توقعات الجداول التجريبية دقيقة. */
async function findIsolationViolations(client: Client): Promise<string[]> {
  return (await findTenantTableViolations(client)).filter((v) => !v.includes('branch_id'));
}

describe('حارس RLS على schema public', () => {
  // الجداول التجريبية موجودة أثناء الفحص كي يُرى أن النمط نفسه يجتاز الحارس.
  beforeAll(createIsolationTables);
  afterAll(dropIsolationTables);

  it('كل جدول فيه tenant_id: RLS مفعّل ومفروض، وسياسة عزل، وقيود النمط', async () => {
    const tables = await asApp(async (client) => {
      const { rows } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace s ON s.oid = c.relnamespace
         WHERE s.nspname = 'public' AND a.attname = 'tenant_id' AND c.relkind = 'r'`,
      );
      return rows[0]?.n ?? 0;
    });
    expect(tables).toBeGreaterThan(0); // الفحص ليس فارغاً

    expect(await asApp(findTenantTableViolations)).toEqual([]);
  });

  it('لا جدول عاماً (بلا tenant_id) خارج القائمة المسموحة', async () => {
    expect(await asApp(findUnlistedGlobalTables)).toEqual([]);
  });

  it('جدول tenants نفسه عليه RLS مفعّل ومفروض', async () => {
    const row = await asApp(async (client) => {
      const { rows } = await client.query<{ rls: boolean; forced: boolean }>(
        `SELECT relrowsecurity AS rls, relforcerowsecurity AS forced
         FROM pg_class WHERE oid = 'public.tenants'::regclass`,
      );
      return rows[0];
    });
    expect(row).toEqual({ rls: true, forced: true });
  });

  it('لا view يتجاوز RLS (security_invoker إلزامي، ولا materialized views)', async () => {
    expect(await asApp(findUnsafeViews)).toEqual([]);
  });

  it('لا دالة SECURITY DEFINER في public، وapp_enable_tenant_isolation تعمل بصلاحيات المستدعي', async () => {
    expect(await asApp(findUnlistedSecurityDefinerFunctions)).toEqual([]);

    const helper = await asApp(async (client) => {
      const { rows } = await client.query<{ definer: boolean; app_can_execute: boolean }>(
        `SELECT prosecdef AS definer,
                has_function_privilege('school_app', oid, 'EXECUTE') AS app_can_execute
         FROM pg_proc WHERE oid = 'public.app_enable_tenant_isolation(regclass)'::regprocedure`,
      );
      return rows[0];
    });
    expect(helper).toEqual({ definer: false, app_can_execute: false });
  });

  it.each(RUNTIME_ROLES)(
    '%s: لا CREATE على schema public، ولا CREATE أو TEMPORARY على القاعدة',
    async (role) => {
      const privileges = await asApp(async (client) => {
        const { rows } = await client.query<Record<string, boolean>>(
          `SELECT has_schema_privilege($1, 'public', 'CREATE') AS schema_create,
                  has_database_privilege($1, current_database(), 'CREATE') AS database_create,
                  has_database_privilege($1, current_database(), 'TEMPORARY') AS database_temp`,
          [role],
        );
        return rows[0];
      });
      expect(privileges).toEqual({
        schema_create: false,
        database_create: false,
        database_temp: false,
      });
    },
  );

  it.each(RUNTIME_ROLES)('%s: لا TRUNCATE ولا TRIGGER ولا REFERENCES على أي جدول', async (role) => {
    const tables = await asApp(async (client) => {
      const { rows } = await client.query<{ table_name: string }>(
        `SELECT c.relname AS table_name FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
           AND has_table_privilege($1, c.oid, 'TRUNCATE, TRIGGER, REFERENCES')`,
        [role],
      );
      return rows.map((row) => row.table_name);
    });
    expect(tables).toEqual([]);
  });

  /** صلاحيات دور على كل جداول public، بصيغة 'table:PRIV' (يشمل صلاحيات الأعمدة). */
  async function privilegesOf(role: string): Promise<string[]> {
    return asApp(async (client) => {
      const { rows } = await client.query<{ grant: string }>(
        `SELECT c.relname || ':' || p.priv AS grant
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS p(priv)
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
           -- has_any_column_privilege يشمل صلاحية الجدول كاملاً، ولا يقبل DELETE (لا أعمدة له).
           AND CASE WHEN p.priv = 'DELETE' THEN has_table_privilege($1, c.oid, p.priv)
                    ELSE has_any_column_privilege($1, c.oid, p.priv) END
         ORDER BY 1`,
        [role],
      );
      return rows.map((row) => row.grant);
    });
  }

  it('school_app: لا أي صلاحية على جداول الهوية العامة، وقراءة فقط للعضويات، وإضافة فقط للتدقيق', async () => {
    const grants = await privilegesOf('school_app');
    for (const table of AUTH_ONLY_TABLES) {
      expect(grants.filter((g) => g.startsWith(`${table}:`))).toEqual([]);
    }
    expect(grants.filter((g) => g.startsWith('school_memberships:'))).toEqual([
      'school_memberships:SELECT',
    ]);
    expect(grants.filter((g) => g.startsWith('audit_logs:'))).toEqual(['audit_logs:INSERT']);
    expect(grants.filter((g) => g.startsWith('tenants:'))).toEqual(['tenants:SELECT']);
    // 02b: كاتب membership_roles الوحيد هو school_auth.
    expect(grants.filter((g) => g.startsWith('membership_roles:'))).toEqual([
      'membership_roles:SELECT',
    ]);
    expect(grants.filter((g) => g.startsWith('roles:'))).toEqual([
      'roles:DELETE',
      'roles:INSERT',
      'roles:SELECT',
      'roles:UPDATE',
    ]);
    const roleColumns = await asApp(async (client) => {
      const { rows } = await client.query<{ col: string }>(
        `SELECT a.attname AS col FROM pg_attribute a
         WHERE a.attrelid = 'public.roles'::regclass AND a.attnum > 0 AND NOT a.attisdropped
           AND has_column_privilege('school_app', a.attrelid, a.attnum, 'UPDATE')
         ORDER BY 1`,
      );
      return rows.map((row) => row.col);
    });
    expect(roleColumns).toEqual(['description', 'name', 'permissions']);
  });

  it('school_auth: الصلاحيات المعتمدة بالضبط (DELETE على membership_roles وحده، والتدقيق إضافة فقط)', async () => {
    expect(await privilegesOf('school_auth')).toEqual([
      'audit_logs:INSERT',
      'auth_audit_logs:INSERT',
      'auth_rate_limits:INSERT',
      'auth_rate_limits:SELECT',
      'auth_rate_limits:UPDATE',
      'membership_roles:DELETE',
      'membership_roles:INSERT',
      'membership_roles:SELECT',
      'password_reset_requests:INSERT',
      'password_reset_requests:SELECT',
      'password_reset_requests:UPDATE',
      'roles:SELECT',
      'school_memberships:INSERT',
      'school_memberships:SELECT',
      'school_memberships:UPDATE',
      'sessions:INSERT',
      'sessions:SELECT',
      'sessions:UPDATE',
      'tenants:SELECT',
      'users:INSERT',
      'users:SELECT',
      'users:UPDATE',
    ]);

    // UPDATE على أعمدة محددة فقط.
    const updatable = await asApp(async (client) => {
      const { rows } = await client.query<{ col: string }>(
        `SELECT c.relname || '.' || a.attname AS col
         FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
         WHERE c.relname IN ('users', 'sessions', 'password_reset_requests', 'school_memberships')
           AND a.attnum > 0 AND NOT a.attisdropped
           AND has_column_privilege('school_auth', c.oid, a.attnum, 'UPDATE')
         ORDER BY 1`,
      );
      return rows.map((row) => row.col);
    });
    expect(updatable).toEqual([
      'password_reset_requests.resolved_at',
      'password_reset_requests.resolved_by_user_id',
      'password_reset_requests.routed_to',
      'password_reset_requests.status',
      'password_reset_requests.target_tenant_id',
      'school_memberships.status',
      'sessions.last_seen_at',
      'sessions.revoke_reason',
      'sessions.revoked_at',
      'sessions.selected_tenant_id',
      'users.failed_login_count',
      'users.full_name',
      'users.last_login_at',
      'users.locked_until',
      'users.must_change_password',
      'users.password_changed_at',
      'users.password_hash',
      'users.temp_password_expires_at',
    ]);
  });

  it('استثناء auth_target_memberships (02b) بشكله المعتمد بالضبط', async () => {
    const policy = await asApp(async (client) => {
      const { rows } = await client.query<Record<string, unknown>>(
        `SELECT p.polcmd::text AS cmd, p.polpermissive AS permissive,
                array(SELECT rolname FROM pg_roles WHERE oid = ANY (p.polroles))::text[] AS roles,
                pg_get_expr(p.polqual, p.polrelid) AS using_expr,
                pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
         FROM pg_policy p
         WHERE p.polrelid = 'public.school_memberships'::regclass
           AND p.polname = 'auth_target_memberships'`,
      );
      return rows[0];
    });
    expect(policy).toEqual({
      cmd: 'r',
      permissive: true,
      roles: ['school_auth'],
      using_expr: '(user_id = app_current_target_user_id())',
      check_expr: null,
    });
  });

  it('استثناء auth_user_memberships بشكله المعتمد بالضبط', async () => {
    const policy = await asApp(async (client) => {
      const { rows } = await client.query<Record<string, unknown>>(
        `SELECT p.polcmd::text AS cmd, p.polpermissive AS permissive,
                array(SELECT rolname FROM pg_roles WHERE oid = ANY (p.polroles))::text[] AS roles,
                pg_get_expr(p.polqual, p.polrelid) AS using_expr,
                pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
         FROM pg_policy p
         WHERE p.polrelid = 'public.school_memberships'::regclass
           AND p.polname = 'auth_user_memberships'`,
      );
      return rows[0];
    });
    expect(policy).toEqual({
      cmd: 'r',
      permissive: true,
      roles: ['school_auth'],
      using_expr: '(user_id = app_current_user_id())',
      check_expr: null,
    });
  });

  it('school_platform: لا صلاحية له على أي جدول غير tenants', async () => {
    const tables = await asApp(async (client) => {
      const { rows } = await client.query<{ table_name: string }>(
        `SELECT c.relname AS table_name FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname <> 'tenants'
           AND has_table_privilege('school_platform', c.oid, 'SELECT, INSERT, UPDATE, DELETE')`,
      );
      return rows.map((row) => row.table_name);
    });
    expect(tables).toEqual([]);
  });

  describe('الحارس نفسه يكشف المخالفات (ليس فحصاً فارغاً)', () => {
    // كل مخالفة تُنشأ داخل معاملة للمالك ثم يُتراجع عنها، فلا تبقى في القاعدة.
    async function inRolledBackOwnerTx<T>(
      ddl: string,
      check: (client: Client) => Promise<T>,
    ): Promise<T> {
      return asOwner(async (client) => {
        await client.query('BEGIN');
        try {
          await client.query(ddl);
          return await check(client);
        } finally {
          await client.query('ROLLBACK');
        }
      });
    }

    it('جدول بـ tenant_id دون RLS', async () => {
      const violations = await inRolledBackOwnerTx(
        'CREATE TABLE test_guard_bad (id uuid PRIMARY KEY, tenant_id uuid)',
        findIsolationViolations,
      );
      expect(violations).toEqual(
        expect.arrayContaining([
          'test_guard_bad: RLS غير مفعّل',
          'test_guard_bad: RLS غير مفروض (FORCE)',
          'test_guard_bad: لا سياسة tenant_isolation',
          'test_guard_bad: tenant_id يقبل NULL',
        ]),
      );
    });

    describe('السياسات: كل PERMISSIVE تطابق النمط تماماً', () => {
      it('سياسة FOR SELECT USING (true)', async () => {
        const violations = await inRolledBackOwnerTx(
          `CREATE POLICY open_door ON ${ISOLATION_ITEMS} FOR SELECT USING (true)`,
          findIsolationViolations,
        );
        expect(violations).toContain(
          `${ISOLATION_ITEMS}: سياسة open_door PERMISSIVE لا تطابق النمط: ليست FOR ALL، USING true، WITH CHECK (لا شيء)`,
        );
      });

      it('شرط USING صحيح لكن WITH CHECK (true)', async () => {
        const violations = await inRolledBackOwnerTx(
          `CREATE POLICY half_open ON ${ISOLATION_ITEMS} FOR ALL TO PUBLIC
             USING (tenant_id = app_current_tenant_id()) WITH CHECK (true)`,
          findIsolationViolations,
        );
        expect(violations).toEqual([
          `${ISOLATION_ITEMS}: سياسة half_open PERMISSIVE لا تطابق النمط: WITH CHECK true`,
        ]);
      });

      it('التعبير القياسي لكن لدور محدد بدل PUBLIC', async () => {
        const violations = await inRolledBackOwnerTx(
          `CREATE POLICY app_only ON ${ISOLATION_ITEMS} FOR ALL TO school_app
             USING (tenant_id = app_current_tenant_id())
             WITH CHECK (tenant_id = app_current_tenant_id())`,
          findIsolationViolations,
        );
        expect(violations).toEqual([
          `${ISOLATION_ITEMS}: سياسة app_only PERMISSIVE لا تطابق النمط: ليست TO PUBLIC`,
        ]);
      });

      it('سياسة RESTRICTIVE مسموحة لأنها تضيّق فقط', async () => {
        const violations = await inRolledBackOwnerTx(
          `CREATE POLICY narrow ON ${ISOLATION_ITEMS} AS RESTRICTIVE FOR SELECT USING (label <> 'hidden')`,
          findIsolationViolations,
        );
        expect(violations).toEqual([]);
      });
    });

    describe('المفاتيح الأجنبية بين جداول تابعة: مركبة بـ tenant_id في الطرفين', () => {
      const childTable = (fk: string): string => `
        CREATE TABLE test_guard_child (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id uuid NOT NULL REFERENCES tenants (id),
          item_id uuid NOT NULL,
          UNIQUE (tenant_id, id),
          ${fk}
        );
        SELECT app_enable_tenant_isolation('test_guard_child');`;

      it('يلتقط مفتاحاً أجنبياً عادياً (item_id) → (id)', async () => {
        const violations = await inRolledBackOwnerTx(
          childTable(
            `CONSTRAINT test_guard_child_item_fk FOREIGN KEY (item_id) REFERENCES ${ISOLATION_ITEMS} (id)`,
          ),
          findIsolationViolations,
        );
        expect(violations).toEqual([
          `test_guard_child: المفتاح الأجنبي test_guard_child_item_fk إلى ${ISOLATION_ITEMS} ليس مركباً بـ (tenant_id, ...) في الطرفين`,
        ]);
      });

      it('يلتقط مفتاحاً مركباً لا يربط tenant_id بـ tenant_id', async () => {
        const violations = await inRolledBackOwnerTx(
          childTable(
            `CONSTRAINT test_guard_child_item_fk FOREIGN KEY (item_id, tenant_id)
               REFERENCES ${ISOLATION_ITEMS} (tenant_id, id)`,
          ),
          findIsolationViolations,
        );
        expect(violations).toHaveLength(1);
      });

      it('يقبل (tenant_id, item_id) → (tenant_id, id)', async () => {
        const violations = await inRolledBackOwnerTx(
          childTable(
            `FOREIGN KEY (tenant_id, item_id) REFERENCES ${ISOLATION_ITEMS} (tenant_id, id)`,
          ),
          findIsolationViolations,
        );
        expect(violations).toEqual([]);
      });
    });

    describe('UNIQUE دون tenant_id', () => {
      it.each([
        [
          'قيد UNIQUE',
          `ALTER TABLE ${ISOLATION_ITEMS} ADD CONSTRAINT test_guard_label_key UNIQUE (label)`,
        ],
        ['فهرس فريد', `CREATE UNIQUE INDEX test_guard_label_key ON ${ISOLATION_ITEMS} (label)`],
        [
          'فهرس تعبيري',
          `CREATE UNIQUE INDEX test_guard_label_key ON ${ISOLATION_ITEMS} (lower(label))`,
        ],
        [
          'tenant_id في INCLUDE فقط',
          `CREATE UNIQUE INDEX test_guard_label_key ON ${ISOLATION_ITEMS} (label) INCLUDE (tenant_id)`,
        ],
      ])('يلتقط %s', async (_label, ddl) => {
        const violations = await inRolledBackOwnerTx(ddl, findTenantTableViolations);
        expect(violations).toEqual([
          `${ISOLATION_ITEMS}: UNIQUE test_guard_label_key لا يتضمن tenant_id`,
        ]);
      });

      it('يقبل UNIQUE (tenant_id, label)', async () => {
        const violations = await inRolledBackOwnerTx(
          `ALTER TABLE ${ISOLATION_ITEMS} ADD CONSTRAINT test_guard_label_key UNIQUE (tenant_id, label)`,
          findIsolationViolations,
        );
        expect(violations).toEqual([]);
      });
    });

    it('جدول عام غير مُدرج، وview دون security_invoker، ودالة SECURITY DEFINER', async () => {
      const found = await inRolledBackOwnerTx(
        `CREATE TABLE test_guard_global (id int);
         CREATE VIEW test_guard_view AS SELECT id FROM tenants;
         CREATE FUNCTION test_guard_definer() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';`,
        async (client) => ({
          globals: await findUnlistedGlobalTables(client),
          views: await findUnsafeViews(client),
          definers: await findUnlistedSecurityDefinerFunctions(client),
        }),
      );
      expect(found.globals).toContain('test_guard_global');
      expect(found.views).toContain('test_guard_view');
      expect(found.definers).toContain('test_guard_definer()');
    });

    describe('DEC-020: كل جدول تشغيلي يحمل branch_id NOT NULL بمفتاح مركب إلى branches', () => {
      const branchTable = (branchColumn: string, fk: string): string => `
        CREATE TABLE test_guard_branch (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id uuid NOT NULL REFERENCES tenants (id),
          ${branchColumn}
          UNIQUE (tenant_id, id)${fk}
        );
        SELECT app_enable_tenant_isolation('test_guard_branch');`;
      const GOOD_FK = ', FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id)';

      it('يقبل branch_id uuid NOT NULL بمفتاح مركب (tenant_id, branch_id) → branches', async () => {
        const violations = await inRolledBackOwnerTx(
          branchTable('branch_id uuid NOT NULL,', GOOD_FK),
          findTenantTableViolations,
        );
        expect(violations).toEqual([]);
      });

      it('يفشل عند غياب branch_id', async () => {
        const violations = await inRolledBackOwnerTx(
          branchTable('', ''),
          findTenantTableViolations,
        );
        expect(violations).toEqual([
          'test_guard_branch: لا عمود branch_id (DEC-020)',
          'test_guard_branch: لا مفتاح أجنبي مركب (tenant_id, branch_id) → branches (tenant_id, id)',
        ]);
      });

      it('يفشل إذا كان branch_id يقبل NULL', async () => {
        const violations = await inRolledBackOwnerTx(
          branchTable('branch_id uuid,', GOOD_FK),
          findTenantTableViolations,
        );
        expect(violations).toEqual(['test_guard_branch: branch_id يقبل NULL']);
      });

      it('يفشل إذا كان المفتاح غير مركب: (branch_id) → (id)', async () => {
        const violations = await inRolledBackOwnerTx(
          branchTable(
            'branch_id uuid NOT NULL,',
            ', FOREIGN KEY (branch_id) REFERENCES branches (id)',
          ),
          findMissingBranchColumns,
        );
        expect(violations).toEqual([
          'test_guard_branch: لا مفتاح أجنبي مركب (tenant_id, branch_id) → branches (tenant_id, id)',
        ]);
      });

      it('يفشل إذا كان المفتاح المركب بترتيب معكوس (branch_id, tenant_id)', async () => {
        const violations = await inRolledBackOwnerTx(
          branchTable(
            'branch_id uuid NOT NULL,',
            ', FOREIGN KEY (branch_id, tenant_id) REFERENCES branches (id, tenant_id)',
          ),
          findMissingBranchColumns,
        );
        expect(violations).toEqual([
          'test_guard_branch: لا مفتاح أجنبي مركب (tenant_id, branch_id) → branches (tenant_id, id)',
        ]);
      });

      it('يفشل إذا كان branch_id ليس uuid', async () => {
        const violations = await inRolledBackOwnerTx(
          branchTable('branch_id text NOT NULL,', ''),
          findMissingBranchColumns,
        );
        expect(violations).toEqual([
          'test_guard_branch: branch_id ليس uuid',
          'test_guard_branch: لا مفتاح أجنبي مركب (tenant_id, branch_id) → branches (tenant_id, id)',
        ]);
      });

      it('الجداول المعفاة محددة بأسباب، وكلها موجودة فعلاً', async () => {
        const { BRANCH_EXEMPT_TABLES } = await import('./support/rls-guard.js');
        const existing = await asApp(async (client) => {
          const { rows } = await client.query<{ relname: string }>(
            `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`,
          );
          return rows.map((row) => row.relname);
        });
        for (const [table, reason] of Object.entries(BRANCH_EXEMPT_TABLES)) {
          expect(existing).toContain(table);
          expect(reason.length).toBeGreaterThan(5);
        }
      });
    });

    it('app_enable_tenant_isolation ترفض جدولاً ينقصه النمط', async () => {
      await expect(
        inRolledBackOwnerTx(
          `CREATE TABLE test_guard_incomplete (id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants (id));
           SELECT app_enable_tenant_isolation('test_guard_incomplete');`,
          () => Promise.resolve(),
        ),
      ).rejects.toThrow(/UNIQUE \(tenant_id, id\)/);
    });
  });
});
