import type { INestApplication } from '@nestjs/common';
import {
  DEFAULT_ROLES,
  HIDDEN_SYSTEM_ROLES_UNTIL_1_2,
  type ApiErrorBody,
  type RoleView,
} from '@school/shared';
import { createTestApp } from './create-test-app.js';
import { uniqueEmail, type TestClient } from './support/auth.js';
import { asApp } from './support/db.js';
import {
  assignRole,
  createMember,
  schoolClient,
  seedDefaultRoles,
  systemRoleId,
} from './support/rbac.js';
import { createTestTenant } from './support/tenants.js';

const codeOf = (response: { body: unknown }) => (response.body as ApiErrorBody).code;

describe('دور branch_manager مخفي في الإصدار 1 (OQ-1، DEC-020)', () => {
  let app: INestApplication;
  let tenant: string;
  let owner: TestClient;
  let hiddenId: string;
  let teacherId: string;

  beforeAll(async () => {
    app = await createTestApp();
    tenant = (await createTestTenant()).id;
    await seedDefaultRoles(tenant);
    const user = await createMember(tenant, { isOwner: true });
    owner = await schoolClient(app, user, tenant);
    hiddenId = await systemRoleId(tenant, 'branch_manager');
    teacherId = await systemRoleId(tenant, 'teacher');
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/roles لا يعيده، ويعيد بقية الأدوار الافتراضية', async () => {
    const roles = (await owner.get('/api/roles').expect(200)).body as RoleView[];
    expect(roles.map((r) => r.id)).not.toContain(hiddenId);
    expect(roles.map((r) => r.systemKey)).not.toContain('branch_manager');
    const expected = DEFAULT_ROLES.map((r) => r.systemKey).filter(
      (key) => !(HIDDEN_SYSTEM_ROLES_UNTIL_1_2 as readonly string[]).includes(key),
    );
    expect(roles.filter((r) => r.isSystem).map((r) => r.systemKey)).toEqual(
      expect.arrayContaining(expected),
    );
    expect(roles.filter((r) => r.isSystem)).toHaveLength(expected.length);
  });

  it('يبقى في قاعدة البيانات ودالة البذر (وإعادة البذر آمنة)', async () => {
    await seedDefaultRoles(tenant);
    const seen = await asApp(async (client) => {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
      const result = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM roles WHERE system_key = 'branch_manager'`,
      );
      await client.query('COMMIT');
      return result.rows[0]?.n;
    });
    expect(seen).toBe(1);
  });

  it('إنشاء مستخدم بالدور المخفي: 400 ROLE_NOT_ASSIGNABLE، ولا يُنشأ المستخدم', async () => {
    const email = uniqueEmail('hidden-create');
    const response = await owner
      .post('/api/users', { email, fullName: 'مستخدم', roleIds: [hiddenId] })
      .expect(400);
    expect(codeOf(response)).toBe('ROLE_NOT_ASSIGNABLE');
    const users = (await owner.get('/api/users?pageSize=100').expect(200)).body as {
      items: Array<{ email: string }>;
    };
    expect(users.items.map((u) => u.email)).not.toContain(email);
  });

  it('تعديل أدوار عضو بإضافة المخفي: 400 ولا يتغير شيء', async () => {
    const member = await createMember(tenant, {});
    const rejected = await owner
      .put(`/api/users/${member.id}/roles`, { roleIds: [teacherId, hiddenId] })
      .expect(400);
    expect(codeOf(rejected)).toBe('ROLE_NOT_ASSIGNABLE');
    const users = (await owner.get('/api/users?pageSize=100').expect(200)).body as {
      items: Array<{ userId: string; roles: Array<{ id: string }> }>;
    };
    expect(users.items.find((u) => u.userId === member.id)?.roles).toEqual([]);
  });

  it('عضو يحمل الدور المخفي من بيانات سابقة: يمكن سحبه، ولا تعاد إضافته', async () => {
    const member = await createMember(tenant, {});
    await assignRole(tenant, member.id, hiddenId);
    await owner.put(`/api/users/${member.id}/roles`, { roleIds: [teacherId] }).expect(200);
    const after = (await owner.get('/api/users?pageSize=100').expect(200)).body as {
      items: Array<{ userId: string; roles: Array<{ id: string }> }>;
    };
    expect(after.items.find((u) => u.userId === member.id)?.roles.map((r) => r.id)).toEqual([
      teacherId,
    ]);
    // وإعادة إسناده بعد السحب مرفوضة.
    const again = await owner
      .put(`/api/users/${member.id}/roles`, { roleIds: [teacherId, hiddenId] })
      .expect(400);
    expect(codeOf(again)).toBe('ROLE_NOT_ASSIGNABLE');
  });

  it('تعديل الدور المخفي أو حذفه بمعرّفه: 404 كأنه غير موجود', async () => {
    expect(codeOf(await owner.patch(`/api/roles/${hiddenId}`, { name: 'x' }).expect(404))).toBe(
      'ROLE_NOT_FOUND',
    );
    expect(codeOf(await owner.delete(`/api/roles/${hiddenId}`).expect(404))).toBe('ROLE_NOT_FOUND');
  });
});
