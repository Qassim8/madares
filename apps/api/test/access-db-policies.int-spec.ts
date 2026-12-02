import { DEFAULT_ROLES } from '@school/shared';
import type { Client } from 'pg';
import { routeResetRequest } from '../src/modules/auth/password-reset.service.js';
import { createTestUser, type TestMembership } from './support/auth.js';
import { asApp, asAuth, asOwner } from './support/db.js';
import { createRole, seedDefaultRoles, systemRoleId } from './support/rbac.js';
import { createTenantPair } from './support/tenants.js';

/**
 * الحاجز الثاني في القاعدة (02b): ما تفرضه الخدمات مفروض أيضاً بسياسات RLS والصلاحيات، فلا
 * يكفي خطأ في الكود لتجاوزه. كل كتابة هنا مِجسّ داخل معاملة تُلغى دائماً (ROLLBACK).
 */

interface Context {
  tenantId?: string;
  userId?: string;
  targetUserId?: string;
}

async function probe<T>(
  client: Client,
  context: Context,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    const settings: Array<[string, string | undefined]> = [
      ['app.tenant_id', context.tenantId],
      ['app.user_id', context.userId],
      ['app.target_user_id', context.targetUserId],
    ];
    for (const [name, value] of settings) {
      if (value !== undefined) {
        await client.query('SELECT set_config($1, $2, true)', [name, value]);
      }
    }
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
  }
}

const authProbe = <T>(context: Context, fn: (client: Client) => Promise<T>): Promise<T> =>
  asAuth((client) => probe(client, context, fn));
const appProbe = <T>(context: Context, fn: (client: Client) => Promise<T>): Promise<T> =>
  asApp((client) => probe(client, context, fn));

/** محاولة فك القفل (أبسط تعديل على بيانات الاعتماد). يعيد عدد الصفوف المعدلة. */
async function unlockCount(client: Client, userId: string): Promise<number> {
  const result = await client.query('UPDATE users SET locked_until = NULL WHERE id = $1', [userId]);
  return result.rowCount ?? 0;
}

async function revokeSessionsCount(client: Client, userId: string): Promise<number> {
  const result = await client.query(
    `UPDATE sessions SET revoked_at = now(), revoke_reason = 'admin_reset'
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
  return result.rowCount ?? 0;
}

async function insertSession(userId: string): Promise<void> {
  await asOwner((client) =>
    client.query(
      `INSERT INTO sessions (user_id, token_hash, absolute_expires_at)
       VALUES ($1, sha256(convert_to(gen_random_uuid()::text, 'UTF8')), now() + interval '1 day')`,
      [userId],
    ),
  );
}

describe('سياسات القاعدة للأدوار وإدارة الهوية من سياق مدرسة', () => {
  let tenantA: string;
  let tenantB: string;

  beforeAll(async () => {
    const pair = await createTenantPair();
    tenantA = pair.a.id;
    tenantB = pair.b.id;
    await seedDefaultRoles(tenantA);
    await seedDefaultRoles(tenantB);
  });

  describe('users وsessions لـ school_auth بسياق مدرسة', () => {
    it('دليل المستخدمين = أعضاء المدرسة الحالية فقط', async () => {
      const inA = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const inB = await createTestUser({ memberships: [{ tenantId: tenantB }] });
      const noSchool = await createTestUser();
      const visible = await authProbe({ tenantId: tenantA }, async (c) => {
        const { rows } = await c.query<{ id: string }>(
          'SELECT id FROM users WHERE id = ANY($1::uuid[])',
          [[inA.id, inB.id, noSchool.id]],
        );
        return rows.map((r) => r.id);
      });
      expect(visible).toEqual([inA.id]);
    });

    it('app.user_id وحده (دون app.target_user_id) لا يسمح بأي تعديل على مستخدم آخر', async () => {
      const target = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      await insertSession(target.id);
      // حتى لو ضُبط app.user_id على الهدف نفسه: هذا "المستخدم المسجّل"، لا "الهدف".
      for (const userId of [target.id, undefined]) {
        const counts = await authProbe({ tenantId: tenantA, userId }, async (c) => ({
          unlock: await unlockCount(c, target.id),
          password: (
            await c.query('UPDATE users SET must_change_password = true WHERE id = $1', [target.id])
          ).rowCount,
          sessions: await revokeSessionsCount(c, target.id),
        }));
        expect(counts).toEqual({ unlock: 0, password: 0, sessions: 0 });
      }
      // ومع app.target_user_id للهدف نفسه: صف واحد (الشرط الذي تستعمله الخدمات).
      const allowed = await authProbe(
        { tenantId: tenantA, targetUserId: target.id },
        async (c) => ({
          unlock: await unlockCount(c, target.id),
          sessions: await revokeSessionsCount(c, target.id),
        }),
      );
      expect(allowed).toEqual({ unlock: 1, sessions: 1 });
    });

    it('app.target_user_id لمستخدم لا يفتح تعديل مستخدم آخر', async () => {
      const target = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const other = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const count = await authProbe({ tenantId: tenantA, targetUserId: target.id }, (c) =>
        unlockCount(c, other.id),
      );
      expect(count).toBe(0);
    });

    it('هدف بعضويتين، أو مالك، أو مدير منصة، أو عضو في B: صفر صفوف من سياق A', async () => {
      const targets = [
        await createTestUser({ memberships: [{ tenantId: tenantA }, { tenantId: tenantB }] }),
        await createTestUser({ memberships: [{ tenantId: tenantA, isOwner: true }] }),
        await createTestUser({ isPlatformAdmin: true, memberships: [{ tenantId: tenantA }] }),
        await createTestUser({ memberships: [{ tenantId: tenantB }] }),
        await createTestUser({ memberships: [{ tenantId: tenantA, status: 'disabled' }] }),
      ];
      for (const target of targets) {
        const count = await authProbe({ tenantId: tenantA, targetUserId: target.id }, (c) =>
          unlockCount(c, target.id),
        );
        expect({ target: target.email, count }).toEqual({ target: target.email, count: 0 });
      }
    });

    it('عضوية المالك لا يعدّلها school_auth من سياق مدرسة (RESTRICTIVE)، وعضوية غيره نعم', async () => {
      const owner = await createTestUser({ memberships: [{ tenantId: tenantA, isOwner: true }] });
      const member = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const disable = (c: Client, userId: string): Promise<number> =>
        c
          .query(`UPDATE school_memberships SET status = 'disabled' WHERE user_id = $1`, [userId])
          .then((result) => result.rowCount ?? 0);
      const counts = await authProbe(
        { tenantId: tenantA, userId: owner.id, targetUserId: owner.id },
        async (c) => ({ owner: await disable(c, owner.id), member: await disable(c, member.id) }),
      );
      expect(counts).toEqual({ owner: 0, member: 1 });
      // ولا ترقية عضو إلى مالك (العمود غير ممنوح أصلاً).
      await expect(
        authProbe({ tenantId: tenantA }, (c) =>
          c.query('UPDATE school_memberships SET is_owner = true WHERE user_id = $1', [member.id]),
        ),
      ).rejects.toMatchObject({ code: '42501' });
    });

    it('لا إنشاء مستخدم ولا تغيير بريد أو حالة مدير منصة من سياق مدرسة', async () => {
      const target = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      await expect(
        authProbe({ tenantId: tenantA }, (c) =>
          c.query(
            `INSERT INTO users (email, full_name, password_hash) VALUES ('x@example.test', 'س', 'h')`,
          ),
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        authProbe({ tenantId: tenantA, targetUserId: target.id }, (c) =>
          c.query('UPDATE users SET is_platform_admin = true WHERE id = $1', [target.id]),
        ),
      ).rejects.toMatchObject({ code: '42501' });
    });
  });

  describe('طلبات إعادة التعيين بسياق مدرسة', () => {
    async function openRequest(userId: string, tenantId: string | null): Promise<string> {
      return asOwner(async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO password_reset_requests (user_id, routed_to, target_tenant_id, expires_at)
           VALUES ($1, $2, $3, now() + interval '1 day') RETURNING id`,
          [userId, tenantId === null ? 'platform' : 'school', tenantId],
        );
        const id = rows[0]?.id;
        if (!id) throw new Error('لم يُنشأ الطلب');
        return id;
      });
    }

    it('A ترى طلباتها فقط: لا طلبات B ولا طلبات المنصة', async () => {
      const userA = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const userB = await createTestUser({ memberships: [{ tenantId: tenantB }] });
      const ownRequest = await openRequest(userA.id, tenantA);
      const ofB = await openRequest(userB.id, tenantB);
      const platformUser = await createTestUser({
        memberships: [{ tenantId: tenantA }, { tenantId: tenantB }],
      });
      const ofPlatform = await openRequest(platformUser.id, null);
      const visible = await authProbe({ tenantId: tenantA }, async (c) => {
        const { rows } = await c.query<{ id: string }>(
          'SELECT id FROM password_reset_requests WHERE id = ANY($1::uuid[])',
          [[ownRequest, ofB, ofPlatform]],
        );
        return rows.map((r) => r.id);
      });
      expect(visible).toEqual([ownRequest]);
    });

    it('سياق المدرسة لا يحوّل طلباً إلى المنصة ولا إلى مدرسة أخرى (يتم بلا سياق مدرسة)', async () => {
      const user = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const requestId = await openRequest(user.id, tenantA);
      for (const [routedTo, target] of [
        ['platform', null],
        ['school', tenantB],
      ] as const) {
        await expect(
          authProbe({ tenantId: tenantA, targetUserId: user.id }, (c) =>
            c.query(
              'UPDATE password_reset_requests SET routed_to = $2, target_tenant_id = $3 WHERE id = $1',
              [requestId, routedTo, target],
            ),
          ),
        ).rejects.toMatchObject({ code: '42501' });
      }
    });

    it('الإغلاق يحتاج app.target_user_id للمستخدم صاحب الطلب', async () => {
      const user = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const requestId = await openRequest(user.id, tenantA);
      const close = (c: Client): Promise<unknown> =>
        c.query(
          `UPDATE password_reset_requests SET status = 'approved', resolved_at = now() WHERE id = $1`,
          [requestId],
        );
      await expect(authProbe({ tenantId: tenantA, userId: user.id }, close)).rejects.toMatchObject({
        code: '42501',
      });
      await expect(
        authProbe({ tenantId: tenantA, targetUserId: user.id }, close),
      ).resolves.toBeDefined();
    });
  });

  describe('تطابق القاعدتين: routeResetRequest (الخدمة) = app_auth_school_may_reset (القاعدة)', () => {
    const CASES: Array<{
      name: string;
      admin?: boolean;
      memberships: (a: string, b: string) => TestMembership[];
    }> = [
      { name: 'عضوية واحدة نشطة', memberships: (a) => [{ tenantId: a }] },
      { name: 'عضوية واحدة معطلة', memberships: (a) => [{ tenantId: a, status: 'disabled' }] },
      { name: 'مالك بعضوية واحدة', memberships: (a) => [{ tenantId: a, isOwner: true }] },
      { name: 'عضويتان نشطتان', memberships: (a, b) => [{ tenantId: a }, { tenantId: b }] },
      {
        name: 'عضويتان إحداهما معطلة',
        memberships: (a, b) => [{ tenantId: a }, { tenantId: b, status: 'disabled' }],
      },
      { name: 'مدير منصة بعضوية واحدة', admin: true, memberships: (a) => [{ tenantId: a }] },
      { name: 'بلا عضويات', memberships: () => [] },
    ];

    for (const testCase of CASES) {
      it(testCase.name, async () => {
        const memberships = testCase.memberships(tenantA, tenantB);
        const user = await createTestUser({
          isPlatformAdmin: testCase.admin ?? false,
          memberships,
        });
        const routing = routeResetRequest(
          testCase.admin ?? false,
          memberships.map((m) => ({
            tenantId: m.tenantId,
            isOwner: m.isOwner ?? false,
            isActive: (m.status ?? 'active') === 'active',
          })),
        );
        for (const tenantId of [tenantA, tenantB]) {
          const service = routing?.routedTo === 'school' && routing.targetTenantId === tenantId;
          const database = await authProbe({ tenantId, targetUserId: user.id }, async (c) => {
            const { rows } = await c.query<{ allowed: boolean }>(
              `SELECT app_auth_school_may_reset($1) AND NOT u.is_platform_admin AS allowed
               FROM users u WHERE u.id = $1`,
              [user.id],
            );
            return rows[0]?.allowed ?? false;
          });
          expect({ tenantId, database }).toEqual({ tenantId, database: service });
        }
      });
    }
  });

  describe('roles وmembership_roles: عزل A عن B', () => {
    it('A لا تقرأ ولا تعدّل ولا تحذف أدوار B، ولا تُدرج دوراً باسم B', async () => {
      const roleOfB = await createRole(tenantB, ['users.read']);
      const result = await appProbe({ tenantId: tenantA }, async (c) => ({
        read: (await c.query('SELECT 1 FROM roles WHERE id = $1', [roleOfB])).rowCount,
        update: (await c.query(`UPDATE roles SET name = 'مخترق' WHERE id = $1`, [roleOfB]))
          .rowCount,
        delete: (await c.query('DELETE FROM roles WHERE id = $1', [roleOfB])).rowCount,
      }));
      expect(result).toEqual({ read: 0, update: 0, delete: 0 });
      await expect(
        appProbe({ tenantId: tenantA }, (c) =>
          c.query(`INSERT INTO roles (tenant_id, name) VALUES ($1, 'دور في ب')`, [tenantB]),
        ),
      ).rejects.toMatchObject({ code: '42501' });
    });

    it('school_app لا يكتب الإسناد ولا ينقل دوراً بين المدارس أو يغيّر مفتاحه', async () => {
      const role = await createRole(tenantA, []);
      for (const statement of [
        `INSERT INTO membership_roles (tenant_id, membership_id, role_id)
         SELECT tenant_id, id, '${role}' FROM school_memberships LIMIT 1`,
        `UPDATE roles SET tenant_id = '${tenantB}' WHERE id = '${role}'`,
        `UPDATE roles SET system_key = 'teacher' WHERE id = '${role}'`,
      ]) {
        await expect(
          appProbe({ tenantId: tenantA }, (c) => c.query(statement)),
        ).rejects.toMatchObject({ code: '42501' });
      }
    });

    it('إسناد دور من B لعضوية في A يرفضه المفتاح المركب (23503)', async () => {
      const user = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const roleOfB = await systemRoleId(tenantB, 'teacher');
      await expect(
        authProbe({ tenantId: tenantA }, (c) =>
          c.query(
            `INSERT INTO membership_roles (tenant_id, membership_id, role_id)
             SELECT $1, id, $2 FROM school_memberships WHERE user_id = $3`,
            [tenantA, roleOfB, user.id],
          ),
        ),
      ).rejects.toMatchObject({ code: '23503' });
    });

    it('A لا ترى إسنادات B ولا صلاحيات أعضائها عبر app_member_grants', async () => {
      const user = await createTestUser({ memberships: [{ tenantId: tenantB }] });
      const role = await createRole(tenantB, ['users.read']);
      await asAuth((c) =>
        probe(c, { tenantId: tenantB }, async (client) => {
          await client.query(
            `INSERT INTO membership_roles (tenant_id, membership_id, role_id)
             SELECT $1, id, $2 FROM school_memberships WHERE user_id = $3`,
            [tenantB, role, user.id],
          );
          const fromB = await client.query('SELECT * FROM app_member_grants($1)', [user.id]);
          await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantA]);
          const fromA = await client.query('SELECT * FROM app_member_grants($1)', [user.id]);
          const rowsA = await client.query('SELECT 1 FROM membership_roles WHERE role_id = $1', [
            role,
          ]);
          expect({ b: fromB.rowCount, a: fromA.rowCount, rowsA: rowsA.rowCount }).toEqual({
            b: 1,
            a: 0,
            rowsA: 0,
          });
        }),
      );
    });

    it('القاعدة نفسها ترفض حذف دور افتراضي (صفر صفوف)', async () => {
      const teacher = await systemRoleId(tenantA, 'teacher');
      const deleted = await appProbe(
        { tenantId: tenantA },
        async (c) => (await c.query('DELETE FROM roles WHERE id = $1', [teacher])).rowCount,
      );
      expect(deleted).toBe(0);
    });

    it('النطاق tenant فقط الآن: نطاق آخر أو معرف نطاق مع tenant يُرفض (23514)', async () => {
      const user = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      const role = await createRole(tenantA, []);
      for (const [scopeType, scopeId] of [
        ['branch', tenantA],
        ['tenant', tenantA],
      ] as const) {
        await expect(
          authProbe({ tenantId: tenantA }, (c) =>
            c.query(
              `INSERT INTO membership_roles (tenant_id, membership_id, role_id, scope_type, scope_id)
               SELECT $1, id, $2, $4, $5 FROM school_memberships WHERE user_id = $3`,
              [tenantA, role, user.id, scopeType, scopeId],
            ),
          ),
        ).rejects.toMatchObject({ code: '23514' });
      }
    });
  });

  describe('الأدوار الافتراضية', () => {
    it('ما تزرعه القاعدة = DEFAULT_ROLES في الكود حرفياً، والزرع مرة ثانية لا يغيّر شيئاً', async () => {
      await seedDefaultRoles(tenantA);
      const rows = await appProbe({ tenantId: tenantA }, async (c) => {
        const { rows: stored } = await c.query<{
          system_key: string;
          name: string;
          description: string;
          permissions: string[];
          is_system: boolean;
        }>(
          `SELECT system_key, name, description, permissions, is_system
           FROM roles WHERE system_key IS NOT NULL ORDER BY system_key`,
        );
        return stored;
      });
      const expected = [...DEFAULT_ROLES]
        .sort((x, y) => (x.systemKey < y.systemKey ? -1 : 1))
        .map((role) => ({
          system_key: role.systemKey,
          name: role.name,
          description: role.description,
          permissions: [...role.permissions],
          is_system: true,
        }));
      expect(rows).toEqual(expected);
    });
  });

  it('نمط النطاقات المستقبلية: عمود مولّد + مفتاح مركب يرفض نطاقاً من مدرسة أخرى', async () => {
    // إثبات للتصميم الموثق في codebase-map (جداول مؤقتة تُلغى مع المعاملة).
    await asOwner((client) =>
      probe(client, {}, async (c) => {
        await c.query(`CREATE TABLE scratch_branches (
          tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
          PRIMARY KEY (id), UNIQUE (tenant_id, id))`);
        await c.query(`CREATE TABLE scratch_assignments (
          tenant_id uuid NOT NULL,
          scope_type text NOT NULL CHECK (scope_type IN ('tenant', 'branch')),
          scope_id uuid,
          branch_id uuid GENERATED ALWAYS AS (CASE WHEN scope_type = 'branch' THEN scope_id END) STORED,
          FOREIGN KEY (tenant_id, branch_id) REFERENCES scratch_branches (tenant_id, id))`);
        const { rows } = await c.query<{ id: string }>(
          'INSERT INTO scratch_branches (tenant_id) VALUES ($1) RETURNING id',
          [tenantB],
        );
        const branchOfB = rows[0]?.id;
        await c.query(
          `INSERT INTO scratch_assignments (tenant_id, scope_type, scope_id) VALUES ($1, 'branch', $2)`,
          [tenantB, branchOfB],
        );
        await c.query('SAVEPOINT cross_tenant');
        await expect(
          c.query(
            `INSERT INTO scratch_assignments (tenant_id, scope_type, scope_id) VALUES ($1, 'branch', $2)`,
            [tenantA, branchOfB],
          ),
        ).rejects.toMatchObject({ code: '23503' });
        await c.query('ROLLBACK TO SAVEPOINT cross_tenant');
      }),
    );
  });
});
