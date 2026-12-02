import type { Client } from 'pg';
import { asApp, asOwner } from './support/db.js';
import {
  createIsolationTables,
  dropIsolationTables,
  ISOLATION_ITEMS,
} from './support/isolation-tables.js';
import {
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
        findTenantTableViolations,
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
          findTenantTableViolations,
        );
        expect(violations).toContain(
          `${ISOLATION_ITEMS}: سياسة open_door PERMISSIVE لا تطابق النمط: ليست FOR ALL، USING true، WITH CHECK (لا شيء)`,
        );
      });

      it('شرط USING صحيح لكن WITH CHECK (true)', async () => {
        const violations = await inRolledBackOwnerTx(
          `CREATE POLICY half_open ON ${ISOLATION_ITEMS} FOR ALL TO PUBLIC
             USING (tenant_id = app_current_tenant_id()) WITH CHECK (true)`,
          findTenantTableViolations,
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
          findTenantTableViolations,
        );
        expect(violations).toEqual([
          `${ISOLATION_ITEMS}: سياسة app_only PERMISSIVE لا تطابق النمط: ليست TO PUBLIC`,
        ]);
      });

      it('سياسة RESTRICTIVE مسموحة لأنها تضيّق فقط', async () => {
        const violations = await inRolledBackOwnerTx(
          `CREATE POLICY narrow ON ${ISOLATION_ITEMS} AS RESTRICTIVE FOR SELECT USING (label <> 'hidden')`,
          findTenantTableViolations,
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
          findTenantTableViolations,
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
          findTenantTableViolations,
        );
        expect(violations).toHaveLength(1);
      });

      it('يقبل (tenant_id, item_id) → (tenant_id, id)', async () => {
        const violations = await inRolledBackOwnerTx(
          childTable(
            `FOREIGN KEY (tenant_id, item_id) REFERENCES ${ISOLATION_ITEMS} (tenant_id, id)`,
          ),
          findTenantTableViolations,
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
          findTenantTableViolations,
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
