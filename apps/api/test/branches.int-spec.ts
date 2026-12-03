import { sql } from 'kysely';
import { DEFAULT_ROLES } from '@school/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../src/database/database.types.js';
import type { TenantDatabase } from '../src/database/tenant-database.js';
import { BranchesService } from '../src/modules/branches/branches.service.js';
import { SchoolProvisioningService } from '../src/modules/branches/school-provisioning.service.js';
import { asApp, createAppKysely, createTenantDatabase } from './support/db.js';
import {
  createIsolationTables,
  dropIsolationTables,
  ISOLATION_ITEMS,
} from './support/isolation-tables.js';
import {
  createTenantPair,
  withPlatformTenants,
  uniqueSlug,
  type TenantPair,
} from './support/tenants.js';

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const INSUFFICIENT_PRIVILEGE = '42501';

/** الفرع الرئيسي المخفي (04، DEC-020): الأساس الذي يحمله كل جدول تشغيلي قادم. */
describe('الفرع الرئيسي المخفي (branches)', () => {
  let db: Kysely<Database>;
  let tenantDb: TenantDatabase;
  let tenants: TenantPair;
  const branches = new BranchesService();

  beforeAll(async () => {
    await createIsolationTables();
    tenants = await createTenantPair();
    db = createAppKysely(1);
    tenantDb = createTenantDatabase(db);
  });

  afterAll(async () => {
    await db.destroy();
    await dropIsolationTables();
  });

  const listBranches = (tenantId: string) =>
    tenantDb.withTenant(tenantId, (trx) => trx.selectFrom('branches').selectAll().execute());

  it('كل مدرسة لها فرع رئيسي واحد بالضبط باسمها، وmainBranchId يعيده', async () => {
    for (const tenant of [tenants.a, tenants.b]) {
      const rows = await listBranches(tenant.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        tenant_id: tenant.id,
        name: tenant.name,
        is_main: true,
        status: 'active',
      });
      const id = await tenantDb.withTenant(tenant.id, (trx) => branches.mainBranchId(trx));
      expect(id).toBe(rows[0]?.id);
    }
  });

  it('mainBranchId يرمي خطأ صريحاً إن لم تُهيَّأ المدرسة', async () => {
    const bare = await withPlatformTenants((service) =>
      service.createTenant({
        name: 'بلا فرع',
        slug: uniqueSlug('no-branch'),
        defaultTimezone: 'Asia/Riyadh',
      }),
    );
    await expect(tenantDb.withTenant(bare.id, (trx) => branches.mainBranchId(trx))).rejects.toThrow(
      /لا فرع رئيسي/,
    );
  });

  it('SchoolProvisioningService يهيّئ الأدوار والفرع، وإعادة التشغيل لا تكرر شيئاً', async () => {
    const provisioning = new SchoolProvisioningService(tenantDb);
    const fresh = await withPlatformTenants((service) =>
      service.createTenant({
        name: 'مدرسة جديدة',
        slug: uniqueSlug('prov'),
        defaultTimezone: 'Asia/Riyadh',
      }),
    );
    await provisioning.provision(fresh.id);
    await provisioning.provision(fresh.id);

    const rows = await listBranches(fresh.id);
    expect(rows.map((r) => ({ name: r.name, is_main: r.is_main }))).toEqual([
      { name: 'مدرسة جديدة', is_main: true },
    ]);
    const roles = await tenantDb.withTenant(fresh.id, (trx) =>
      trx.selectFrom('roles').select('system_key').orderBy('system_key').execute(),
    );
    expect(roles.map((r) => r.system_key)).toEqual(DEFAULT_ROLES.map((r) => r.systemKey).sort());
  });

  describe('قيود القاعدة', () => {
    it('فرع رئيسي ثانٍ في المدرسة نفسها يُرفض (23505)', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) =>
          trx
            .insertInto('branches')
            .values({ tenant_id: tenants.a.id, name: 'ثانٍ', is_main: true })
            .execute(),
        ),
      ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    });

    it('فرع غير رئيسي يُرفض قبل 1.2 (سياسة RESTRICTIVE)', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) =>
          trx
            .insertInto('branches')
            .values({ tenant_id: tenants.a.id, name: 'فرعي', is_main: false })
            .execute(),
        ),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    });

    it('school_app لا يعدّل ولا يحذف الفروع', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) =>
          trx.updateTable('branches').set({ name: 'x' }).execute(),
        ),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) => trx.deleteFrom('branches').execute()),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      expect(await listBranches(tenants.a.id)).toHaveLength(1);
    });

    it('الحالة والاسم محكومان بقيود CHECK', async () => {
      await asApp(async (client) => {
        await client.query('BEGIN');
        try {
          await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenants.a.id]);
          await expect(
            client.query(
              `INSERT INTO branches (tenant_id, name, is_main, status)
                          VALUES ($1, 'x', true, 'weird')`,
              [tenants.a.id],
            ),
          ).rejects.toMatchObject({ code: '23514' });
        } finally {
          await client.query('ROLLBACK');
        }
      });
    });
  });

  describe('العزل بين مدرستين', () => {
    it('سياق A لا يرى فرع B، وإدراج فرع بـ tenant_id = B في سياق A يُرفض (42501)', async () => {
      const seenByA = await listBranches(tenants.a.id);
      expect(seenByA.every((row) => row.tenant_id === tenants.a.id)).toBe(true);
      expect(seenByA).toHaveLength(1);

      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) =>
          trx
            .insertInto('branches')
            .values({ tenant_id: tenants.b.id, name: 'مسرّب', is_main: true })
            .execute(),
        ),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    });

    it('المفتاح المركب: لا يُربط سجل في A بفرع من B (23503)', async () => {
      const branchB = await tenantDb.withTenant(tenants.b.id, (trx) => branches.mainBranchId(trx));
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) =>
          sql`insert into ${sql.table(ISOLATION_ITEMS)} (tenant_id, branch_id, label)
              values (${tenants.a.id}, ${branchB}, 'cross')`.execute(trx),
        ),
      ).rejects.toMatchObject({ code: FOREIGN_KEY_VIOLATION });
    });
  });

  it('صلاحيات school_app على branches: SELECT وINSERT فقط', async () => {
    const grants = await asApp(async (client) => {
      const { rows } = await client.query<{ priv: string }>(
        `SELECT p.priv FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS p(priv)
         WHERE has_table_privilege('school_app', 'public.branches', p.priv) ORDER BY 1`,
      );
      return rows.map((row) => row.priv);
    });
    expect(grants).toEqual(['INSERT', 'SELECT']);
  });
});
