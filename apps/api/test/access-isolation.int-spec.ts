import type { INestApplication } from '@nestjs/common';
import type {
  ApiErrorBody,
  RoleView,
  SchoolMembersPage,
  SchoolResetRequestView,
} from '@school/shared';
import { createTestApp } from './create-test-app.js';
import { TestClient } from './support/auth.js';
import { asApp, asOwner } from './support/db.js';
import {
  createMember,
  createRole,
  isLocked,
  lockUser,
  requestReset,
  resetRequestsOf,
  schoolAudit,
  schoolClient,
  seedDefaultRoles,
  systemRoleId,
  type ResetRequestRow,
} from './support/rbac.js';
import { createTenantPair } from './support/tenants.js';

const REASON = { reason: 'محاولة عبر المدارس' };

/**
 * عزل A عن B عبر كل نقاط 02b: مالك A (كل الصلاحيات في A) لا يرى أعضاء B ولا أدوارها ولا
 * طلباتها، ولا يعدّل أياً منها، والرد 404 دون كشف الوجود. ثم يُتحقق أن بيانات B لم تتغير.
 */
describe('عزل إدارة المستخدمين والأدوار بين مدرستين', () => {
  let app: INestApplication;
  let tenantA: string;
  let tenantB: string;
  let ownerA: TestClient;
  let memberOfA: string;
  let memberOfB: { id: string; email: string; password: string };
  let roleOfB: string;
  let requestOfB: ResetRequestRow;

  beforeAll(async () => {
    app = await createTestApp();
    const pair = await createTenantPair();
    tenantA = pair.a.id;
    tenantB = pair.b.id;
    await seedDefaultRoles(tenantA);
    await seedDefaultRoles(tenantB);
    ownerA = await schoolClient(app, await createMember(tenantA, { isOwner: true }), tenantA);
    memberOfA = (await createMember(tenantA)).id;
    memberOfB = await createMember(tenantB, { fullName: 'عضو المدرسة ب' });
    roleOfB = await createRole(tenantB, ['users.read'], 'دور خاص بالمدرسة ب');
    await lockUser(memberOfB.id);
    requestOfB = await requestReset(app, memberOfB);
  });

  afterAll(async () => {
    await app.close();
  });

  const expectNotFound = (body: unknown, code: string): void => {
    expect((body as ApiErrorBody).code).toBe(code);
  };

  it('القوائم في A لا تُظهر أعضاء B ولا أدوارها ولا طلباتها', async () => {
    const users = ((await ownerA.get('/api/users').expect(200)).body as SchoolMembersPage).items;
    expect(users.map((u) => u.userId)).not.toContain(memberOfB.id);
    expect(users.map((u) => u.userId)).toContain(memberOfA);

    const roles = (await ownerA.get('/api/roles').expect(200)).body as RoleView[];
    expect(roles.map((r) => r.id)).not.toContain(roleOfB);
    expect(roles.map((r) => r.id)).toContain(await systemRoleId(tenantA, 'teacher'));

    const requests = (await ownerA.get('/api/password-reset-requests').expect(200))
      .body as SchoolResetRequestView[];
    expect(requests.map((r) => r.id)).not.toContain(requestOfB.id);
  });

  it('كل نقاط تعديل العضو على عضو في B: 404', async () => {
    const base = `/api/users/${memberOfB.id}`;
    const responses = [
      await ownerA.put(`${base}/roles`, { roleIds: [] }),
      await ownerA.post(`${base}/disable`, REASON),
      await ownerA.post(`${base}/enable`, REASON),
      await ownerA.post(`${base}/reset-password`, REASON),
      await ownerA.post(`${base}/unlock`, REASON),
    ];
    for (const response of responses) {
      expect(response.status).toBe(404);
      expectNotFound(response.body, 'NOT_FOUND');
    }
  });

  it('تعديل دور B أو حذفه أو إسناده لعضو في A: 404 ROLE_NOT_FOUND', async () => {
    const responses = [
      await ownerA.patch(`/api/roles/${roleOfB}`, { name: 'اسم جديد' }),
      await ownerA.delete(`/api/roles/${roleOfB}`),
      await ownerA.put(`/api/users/${memberOfA}/roles`, { roleIds: [roleOfB] }),
    ];
    for (const response of responses) {
      expect(response.status).toBe(404);
      expectNotFound(response.body, 'ROLE_NOT_FOUND');
    }
  });

  it('معالجة طلب B من A: 404', async () => {
    for (const action of ['approve', 'reject']) {
      const response = await ownerA.post(
        `/api/password-reset-requests/${requestOfB.id}/${action}`,
        REASON,
      );
      expect(response.status).toBe(404);
      expectNotFound(response.body, 'NOT_FOUND');
    }
  });

  it('بيانات B لم تتغير، ولا تدقيق في B من A', async () => {
    const role = await asApp(async (client) => {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantB]);
      const { rows } = await client.query<{ name: string; tenant_id: string }>(
        'SELECT name, tenant_id FROM roles WHERE id = $1',
        [roleOfB],
      );
      await client.query('ROLLBACK');
      return rows[0];
    });
    expect(role).toEqual({ name: 'دور خاص بالمدرسة ب', tenant_id: tenantB });
    expect(await isLocked(memberOfB.id)).toBe(true);
    expect((await resetRequestsOf(memberOfB.id)).find((r) => r.id === requestOfB.id)).toMatchObject(
      { status: 'open', routed_to: 'school', target_tenant_id: tenantB },
    );
    expect(await schoolAudit(tenantB)).toEqual([]);

    // الكلمة القديمة ما زالت تعمل بعد انتهاء القفل (لم تُعَد كتابتها).
    await asOwner((client) =>
      client.query('UPDATE users SET locked_until = NULL WHERE id = $1', [memberOfB.id]),
    );
    const { me } = await new TestClient(app).loginOk(memberOfB);
    expect(me.schools.map((s) => s.id)).toEqual([tenantB]);
  });
});
