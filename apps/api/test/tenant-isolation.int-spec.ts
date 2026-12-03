import { sql, type Kysely } from 'kysely';
import type { Database, TenantTransaction } from '../src/database/database.types.js';
import type { TenantDatabase } from '../src/database/tenant-database.js';
import { TenantContextError } from '../src/database/tenant-id.js';
import { createAppKysely, createTenantDatabase } from './support/db.js';
import {
  createIsolationTables,
  dropIsolationTables,
  ISOLATION_CHILDREN,
  ISOLATION_ITEMS,
} from './support/isolation-tables.js';
import { createTenantPair, type TenantPair } from './support/tenants.js';

// رموز أخطاء PostgreSQL المتوقعة
const INSUFFICIENT_PRIVILEGE = '42501'; // يشمل رفض سياسة RLS لصف جديد
const INVALID_TEXT_REPRESENTATION = '22P02';
const FOREIGN_KEY_VIOLATION = '23503';

const items = sql.table(ISOLATION_ITEMS);
const children = sql.table(ISOLATION_CHILDREN);

interface ItemRow {
  id: string;
  tenant_id: string;
  label: string;
}

async function insertItem(
  trx: TenantTransaction | Kysely<Database>,
  tenantId: string,
  label: string,
): Promise<string> {
  const result = await sql<{ id: string }>`
    insert into ${items} (tenant_id, branch_id, label)
    values (${tenantId}, (select id from branches where is_main), ${label}) returning id
  `.execute(trx);
  const row = result.rows[0];
  if (!row) throw new Error('لم يُرجع الإدراج صفاً');
  return row.id;
}

async function selectItems(trx: TenantTransaction | Kysely<Database>): Promise<ItemRow[]> {
  const result = await sql<ItemRow>`select id, tenant_id, label from ${items}`.execute(trx);
  return result.rows;
}

describe('عزل المدارس في قاعدة البيانات (دور school_app)', () => {
  // مجمّع باتصال واحد: كل استعلام يعيد استعمال الاتصال نفسه، فيُكشف أي تسرب للسياق.
  let db: Kysely<Database>;
  let tenantDb: TenantDatabase;
  let tenants: TenantPair;
  let itemA: string;
  let itemB: string;

  beforeAll(async () => {
    await createIsolationTables();
    tenants = await createTenantPair();
    db = createAppKysely(1);
    tenantDb = createTenantDatabase(db);

    itemA = await tenantDb.withTenant(tenants.a.id, (trx) => insertItem(trx, tenants.a.id, 'A-1'));
    itemB = await tenantDb.withTenant(tenants.b.id, (trx) => insertItem(trx, tenants.b.id, 'B-1'));
  });

  afterAll(async () => {
    await db.destroy();
    await dropIsolationTables();
  });

  describe('في سياق المدرسة A', () => {
    it('SELECT لا يعيد صفوف B، حتى بطلبها بمعرّفها صراحة', async () => {
      const { all, byId } = await tenantDb.withTenant(tenants.a.id, async (trx) => ({
        all: await selectItems(trx),
        byId: await sql`select id from ${items} where id = ${itemB}`.execute(trx),
      }));

      expect(all.map((row) => row.id)).toContain(itemA);
      expect(all.every((row) => row.tenant_id === tenants.a.id)).toBe(true);
      expect(byId.rows).toHaveLength(0);
    });

    it('UPDATE وDELETE على صفوف B تؤثر على 0 صفوف، وتبقى B سليمة', async () => {
      const { updated, deleted } = await tenantDb.withTenant(tenants.a.id, async (trx) => ({
        updated: await sql`update ${items} set label = 'hacked' where id = ${itemB}`.execute(trx),
        deleted: await sql`delete from ${items} where id = ${itemB}`.execute(trx),
      }));

      expect(updated.numAffectedRows).toBe(0n);
      expect(deleted.numAffectedRows).toBe(0n);

      const rowsInB = await tenantDb.withTenant(tenants.b.id, (trx) => selectItems(trx));
      expect(rowsInB).toEqual([{ id: itemB, tenant_id: tenants.b.id, label: 'B-1' }]);
    });

    it('INSERT بـ tenant_id = B يُرفض', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) => insertItem(trx, tenants.b.id, 'smuggled')),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    });

    it('UPDATE ينقل صفاً من A إلى B يُرفض (WITH CHECK)', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) =>
          sql`update ${items} set tenant_id = ${tenants.b.id} where id = ${itemA}`.execute(trx),
        ),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    });

    it('جدول tenants يُظهر صف المدرسة A وحدها', async () => {
      const rows = await tenantDb.withTenant(tenants.a.id, (trx) =>
        trx.selectFrom('tenants').select(['id']).execute(),
      );

      expect(rows).toEqual([{ id: tenants.a.id }]);
    });
  });

  describe('دون سياق مدرسة', () => {
    it('SELECT يعيد 0 صفوف دون خطأ، على الجدول التابع وعلى tenants', async () => {
      expect(await selectItems(db)).toEqual([]);
      expect(await db.selectFrom('tenants').selectAll().execute()).toEqual([]);
    });

    it('INSERT يُرفض', async () => {
      await expect(insertItem(db, tenants.a.id, 'no-context')).rejects.toMatchObject({
        code: INSUFFICIENT_PRIVILEGE,
      });
    });

    it('UPDATE وDELETE تؤثر على 0 صفوف', async () => {
      const updated = await sql`update ${items} set label = 'x'`.execute(db);
      const deleted = await sql`delete from ${items}`.execute(db);

      expect(updated.numAffectedRows).toBe(0n);
      expect(deleted.numAffectedRows).toBe(0n);
    });
  });

  describe('قيمة سياق غير صالحة', () => {
    it('السياق الفارغ يعيد 0 صفوف', async () => {
      const rows = await db.transaction().execute(async (trx) => {
        await sql`select set_config('app.tenant_id', '', true)`.execute(trx);
        return selectItems(trx);
      });

      expect(rows).toEqual([]);
    });

    it('قيمة ليست uuid يُضبطها أحد مباشرة تُفشل الاستعلام ولا تعرض أي صف', async () => {
      await expect(
        db.transaction().execute(async (trx) => {
          await sql`select set_config('app.tenant_id', 'not-a-uuid', true)`.execute(trx);
          return selectItems(trx);
        }),
      ).rejects.toMatchObject({ code: INVALID_TEXT_REPRESENTATION });
    });

    it.each([
      ['نص عادي', 'school-a'],
      ['فارغ', ''],
      ['محاولة حقن', "00000000-0000-0000-0000-000000000000' or '1'='1"],
      ['uuid بأقواس', `{${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}}`],
    ])('withTenant يرفض %s قبل أي استعلام', async (_label, value) => {
      const fn = vi.fn(() => Promise.resolve());

      await expect(tenantDb.withTenant(value, fn)).rejects.toBeInstanceOf(TenantContextError);
      expect(fn).not.toHaveBeenCalled();
    });
  });

  describe('تسرب السياق عبر الـ pool', () => {
    it('بعد انتهاء withTenant(A)، استعلام جديد على الاتصال نفسه لا يحمل سياق A', async () => {
      const inside = await tenantDb.withTenant(tenants.a.id, async (trx) => {
        const result = await sql<{ pid: number; tenant: string }>`
          select pg_backend_pid() as pid, current_setting('app.tenant_id', true) as tenant
        `.execute(trx);
        return result.rows[0];
      });
      const after = await sql<{ pid: number; tenant: string | null }>`
        select pg_backend_pid() as pid, current_setting('app.tenant_id', true) as tenant
      `.execute(db);

      expect(inside?.tenant).toBe(tenants.a.id);
      expect(after.rows[0]?.pid).toBe(inside?.pid); // الاتصال نفسه فعلاً
      expect(after.rows[0]?.tenant ?? '').toBe('');
      expect(await selectItems(db)).toEqual([]);
    });

    it('بعد فشل withTenant(A) وتراجعه، لا يبقى السياق ولا الإدراج', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, async (trx) => {
          await insertItem(trx, tenants.a.id, 'rolled-back');
          throw new Error('فشل مقصود');
        }),
      ).rejects.toThrow('فشل مقصود');

      expect(await selectItems(db)).toEqual([]);
      const labels = await tenantDb.withTenant(tenants.a.id, async (trx) =>
        (await selectItems(trx)).map((row) => row.label),
      );
      expect(labels).not.toContain('rolled-back');
    });
  });

  describe('withTenant المتداخل', () => {
    it('يرمي خطأ واضحاً، سواء لمدرسة أخرى أو للمدرسة نفسها', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, () =>
          tenantDb.withTenant(tenants.b.id, () => Promise.resolve('leak')),
        ),
      ).rejects.toThrow(/withTenant متداخل غير مدعوم/);

      await expect(
        tenantDb.withTenant(tenants.a.id, () =>
          tenantDb.withTenant(tenants.a.id, () => Promise.resolve('nested')),
        ),
      ).rejects.toBeInstanceOf(TenantContextError);
    });

    it('يكشف التداخل حتى عبر نسخة أخرى من الخدمة', async () => {
      const otherInstance = createTenantDatabase(db);

      await expect(
        tenantDb.withTenant(tenants.a.id, () =>
          otherInstance.withTenant(tenants.b.id, () => Promise.resolve('leak')),
        ),
      ).rejects.toBeInstanceOf(TenantContextError);
    });

    it('الاستدعاءات المتتالية والمتوازية (غير المتداخلة) تعمل، ولكل منها سياقها', async () => {
      const [inA, inB] = await Promise.all([
        tenantDb.withTenant(tenants.a.id, (trx) => selectItems(trx)),
        tenantDb.withTenant(tenants.b.id, (trx) => selectItems(trx)),
      ]);

      expect(inA.every((row) => row.tenant_id === tenants.a.id)).toBe(true);
      expect(inB.every((row) => row.tenant_id === tenants.b.id)).toBe(true);
      expect(inB.map((row) => row.id)).toContain(itemB);
    });
  });

  describe('المفتاح الأجنبي المركب (tenant_id, item_id)', () => {
    it('يربط سجلاً في A بسجل في A', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) =>
          sql`insert into ${children} (tenant_id, branch_id, item_id)
          values (${tenants.a.id}, (select id from branches where is_main), ${itemA})`.execute(trx),
        ),
      ).resolves.toBeDefined();
    });

    it('لا يمكن ربط سجل في A بسجل في B', async () => {
      await expect(
        tenantDb.withTenant(tenants.a.id, (trx) =>
          sql`insert into ${children} (tenant_id, branch_id, item_id)
          values (${tenants.a.id}, (select id from branches where is_main), ${itemB})`.execute(trx),
        ),
      ).rejects.toMatchObject({ code: FOREIGN_KEY_VIOLATION });
    });
  });
});
