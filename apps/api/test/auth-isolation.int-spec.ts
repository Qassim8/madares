import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Client } from 'pg';
import type { Database, TenantTransaction } from '../src/database/database.types.js';
import type { TenantDatabase } from '../src/database/tenant-database.js';
import { createTestUser } from './support/auth.js';
import { asApp, asAuth, asOwner, createAppKysely, createTenantDatabase } from './support/db.js';
import { createTenantPair, type TenantPair } from './support/tenants.js';

/** الجداول العامة للهوية: school_app بلا أي صلاحية عليها (القرار أ). */
const AUTH_GLOBAL_TABLES = [
  'users',
  'sessions',
  'password_reset_requests',
  'auth_audit_logs',
  'auth_rate_limits',
] as const;

async function sqlStateOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

describe('عزل الهوية: وحدة أعمال (school_app) لا تصل إلى بيانات الهوية', () => {
  let pair: TenantPair;
  let userA: { id: string };
  let userB: { id: string };
  let db: Kysely<Database>;
  let tenantDb: TenantDatabase;

  beforeAll(async () => {
    pair = await createTenantPair();
    userA = await createTestUser({ memberships: [{ tenantId: pair.a.id }] });
    userB = await createTestUser({ memberships: [{ tenantId: pair.b.id, isOwner: true }] });
    db = createAppKysely();
    tenantDb = createTenantDatabase(db);
  });

  afterAll(async () => {
    await db.destroy();
  });

  it.each(AUTH_GLOBAL_TABLES)('%s: SELECT مرفوض (42501) خاماً وداخل withTenant', async (table) => {
    expect(await sqlStateOf(asApp((c) => c.query(`SELECT * FROM ${table} LIMIT 1`)))).toBe('42501');
    expect(
      await sqlStateOf(
        tenantDb.withTenant(pair.a.id, (trx) =>
          sql`SELECT * FROM ${sql.table(table)} LIMIT 1`.execute(trx),
        ),
      ),
    ).toBe('42501');
  });

  it('password_hash والبريد والأسماء والرموز: مرفوضة حتى بأعمدة محددة', async () => {
    for (const query of [
      'SELECT password_hash FROM users',
      'SELECT email, full_name FROM users',
      'SELECT token_hash FROM sessions',
      'SELECT count(*) FROM users',
    ]) {
      expect(await sqlStateOf(asApp((c: Client) => c.query(query)))).toBe('42501');
    }
  });

  it('school_app: لا كتابة على الجداول العامة', async () => {
    expect(
      await sqlStateOf(
        asApp((c) =>
          c.query(`UPDATE users SET is_platform_admin = true WHERE id = $1`, [userA.id]),
        ),
      ),
    ).toBe('42501');
    expect(
      await sqlStateOf(
        asApp((c) => c.query(`DELETE FROM sessions WHERE user_id = $1`, [userA.id])),
      ),
    ).toBe('42501');
  });

  describe('school_memberships (تابع لمدرسة)', () => {
    it('سياق A يرى عضويات A فقط، وبلا سياق لا شيء', async () => {
      const rows = await tenantDb.withTenant(pair.a.id, (trx) =>
        trx.selectFrom('school_memberships').select(['tenant_id', 'user_id']).execute(),
      );
      expect(rows).toEqual([{ tenant_id: pair.a.id, user_id: userA.id }]);

      const noContext = await asApp(
        async (c) => (await c.query('SELECT * FROM school_memberships')).rowCount,
      );
      expect(noContext).toBe(0);
    });

    it('school_app لا يضيف ولا يعدّل ولا يحذف عضوية، حتى في مدرسته', async () => {
      const attempts: Array<(trx: TenantTransaction) => Promise<unknown>> = [
        (trx: TenantTransaction) =>
          trx
            .insertInto('school_memberships')
            .values({ tenant_id: pair.a.id, user_id: userB.id })
            .execute(),
        (trx: TenantTransaction) =>
          trx.updateTable('school_memberships').set({ is_owner: true }).execute(),
        (trx: TenantTransaction) => trx.deleteFrom('school_memberships').execute(),
      ];
      for (const attempt of attempts) {
        expect(await sqlStateOf(tenantDb.withTenant(pair.a.id, attempt))).toBe('42501');
      }
    });
  });

  describe('school_auth نفسه مقيد بالمستخدم الحالي (app.user_id)', () => {
    async function asAuthUser<T>(userId: string, fn: (c: Client) => Promise<T>): Promise<T> {
      return asAuth(async (c) => {
        await c.query('BEGIN');
        try {
          await c.query(`SELECT set_config('app.user_id', $1, true)`, [userId]);
          return await fn(c);
        } finally {
          await c.query('ROLLBACK');
        }
      });
    }

    it('سياق المستخدم A لا يرى عضويات B ولا اسم مدرسة B', async () => {
      const seen = await asAuthUser(userA.id, async (c) => {
        const memberships = await c.query<{ user_id: string }>(
          'SELECT user_id FROM school_memberships',
        );
        const tenants = await c.query<{ id: string }>('SELECT id FROM tenants');
        return {
          memberships: memberships.rows.map((r) => r.user_id),
          tenants: tenants.rows.map((r) => r.id),
        };
      });
      expect(seen).toEqual({ memberships: [userA.id], tenants: [pair.a.id] });
    });

    it('بلا سياق مستخدم: لا عضويات ولا مدارس', async () => {
      const seen = await asAuth(async (c) => ({
        memberships: (await c.query('SELECT * FROM school_memberships')).rowCount,
        tenants: (await c.query('SELECT * FROM tenants')).rowCount,
      }));
      expect(seen).toEqual({ memberships: 0, tenants: 0 });
    });

    it('لا يعدّل is_active ولا is_platform_admin ولا البريد (لإدارة 02b والمنصة)', async () => {
      for (const column of ['is_active = false', 'is_platform_admin = true', `email = 'x@y.z'`]) {
        expect(
          await sqlStateOf(
            asAuth((c) => c.query(`UPDATE users SET ${column} WHERE id = $1`, [userA.id])),
          ),
        ).toBe('42501');
      }
    });

    it('لا يحذف مستخدمين ولا جلسات', async () => {
      expect(await sqlStateOf(asAuth((c) => c.query('DELETE FROM users WHERE false')))).toBe(
        '42501',
      );
      expect(await sqlStateOf(asAuth((c) => c.query('DELETE FROM sessions WHERE false')))).toBe(
        '42501',
      );
    });
  });
});

describe('سجلات التدقيق: للإضافة فقط (7.6)', () => {
  let pair: TenantPair;
  let db: Kysely<Database>;
  let tenantDb: TenantDatabase;

  beforeAll(async () => {
    pair = await createTenantPair();
    db = createAppKysely();
    tenantDb = createTenantDatabase(db);
  });

  afterAll(async () => {
    await db.destroy();
  });

  it('audit_logs: school_app يضيف في مدرسته فقط، ولا يقرأ ولا يعدّل ولا يحذف', async () => {
    await tenantDb.withTenant(pair.a.id, (trx) =>
      trx
        .insertInto('audit_logs')
        .values({ tenant_id: pair.a.id, action: 'test.created', entity_type: 'test' })
        .execute(),
    );

    // إدراج لمدرسة أخرى: سياسة العزل ترفضه.
    expect(
      await sqlStateOf(
        tenantDb.withTenant(pair.a.id, (trx) =>
          trx
            .insertInto('audit_logs')
            .values({ tenant_id: pair.b.id, action: 'test.created', entity_type: 'test' })
            .execute(),
        ),
      ),
    ).toBe('42501');

    for (const statement of [
      'SELECT * FROM audit_logs',
      `UPDATE audit_logs SET reason = 'x'`,
      'DELETE FROM audit_logs',
      'TRUNCATE audit_logs',
    ]) {
      expect(
        await sqlStateOf(tenantDb.withTenant(pair.a.id, (trx) => sql.raw(statement).execute(trx))),
      ).toBe('42501');
    }
  });

  it('auth_audit_logs: school_auth يضيف فقط، وschool_app بلا صلاحية', async () => {
    await asAuth((c) => c.query(`INSERT INTO auth_audit_logs (event) VALUES ('logout')`));
    for (const statement of [
      'SELECT * FROM auth_audit_logs',
      `UPDATE auth_audit_logs SET request_id = 'x'`,
      'DELETE FROM auth_audit_logs',
      'TRUNCATE auth_audit_logs',
    ]) {
      expect(await sqlStateOf(asAuth((c) => c.query(statement)))).toBe('42501');
      expect(await sqlStateOf(asApp((c) => c.query(statement)))).toBe('42501');
    }
  });

  it('trigger يرفض التعديل والحذف حتى للمالك (حماية ثانية فوق الصلاحيات)', async () => {
    const ownerAttempt = (statement: string, tenantId?: string) =>
      asOwner(async (c) => {
        await c.query('BEGIN');
        try {
          if (tenantId) await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
          await c.query(statement);
        } finally {
          await c.query('ROLLBACK');
        }
      });

    expect(await sqlStateOf(ownerAttempt(`UPDATE auth_audit_logs SET request_id = 'x'`))).toBe(
      '42501',
    );
    expect(await sqlStateOf(ownerAttempt('DELETE FROM auth_audit_logs'))).toBe('42501');
    expect(await sqlStateOf(ownerAttempt('TRUNCATE auth_audit_logs'))).toBe('42501');
    // audit_logs عليه RLS مفروض حتى للمالك، فالسياق يجعل الصفوف مرئية ليُثبت أن الـ trigger يرفض.
    expect(await sqlStateOf(ownerAttempt(`UPDATE audit_logs SET reason = 'x'`, pair.a.id))).toBe(
      '42501',
    );
    expect(await sqlStateOf(ownerAttempt('DELETE FROM audit_logs', pair.a.id))).toBe('42501');
    expect(await sqlStateOf(ownerAttempt('TRUNCATE audit_logs'))).toBe('42501');
  });
});
