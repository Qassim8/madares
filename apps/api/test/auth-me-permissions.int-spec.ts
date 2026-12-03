import type { INestApplication } from '@nestjs/common';
import { PERMISSION_KEYS, type AuthMeResponse } from '@school/shared';
import { createTestApp } from './create-test-app.js';
import { createTestUser, setMembershipStatus, TestClient } from './support/auth.js';
import {
  assignRole,
  createMember,
  grantPermissions,
  schoolClient,
  seedDefaultRoles,
  systemRoleId,
} from './support/rbac.js';
import { createTenantPair } from './support/tenants.js';

describe('permissions في GET /api/auth/me (الخطوة 03)', () => {
  let app: INestApplication;
  let tenantA: string;
  let tenantB: string;

  beforeAll(async () => {
    app = await createTestApp();
    const { a, b } = await createTenantPair();
    tenantA = a.id;
    tenantB = b.id;
    await seedDefaultRoles(tenantA);
    await seedDefaultRoles(tenantB);
  });

  afterAll(async () => {
    await app.close();
  });

  it('فارغة قبل اختيار المدرسة', async () => {
    const user = await createMember(tenantA, { permissions: ['users.read'] });
    const client = new TestClient(app);
    const login = await client.loginOk(user);
    expect(login.me.permissions).toEqual([]);
    const me = (await client.get('/api/auth/me').expect(200)).body as AuthMeResponse;
    expect(me.permissions).toEqual([]);
  });

  it('المالك يحصل على الكتالوج كاملاً', async () => {
    const owner = await createMember(tenantA, { isOwner: true });
    const client = await schoolClient(app, owner, tenantA);
    const me = (await client.get('/api/auth/me').expect(200)).body as AuthMeResponse;
    expect(me.permissions).toEqual([...PERMISSION_KEYS].sort());
  });

  it('العضو يحصل على صلاحيات أدواره فقط، ويرد select-school بها أيضاً', async () => {
    const user = await createMember(tenantA, {
      permissions: ['users.read', 'roles.read'],
    });
    const client = new TestClient(app);
    await client.loginOk(user);
    const selected = await client
      .post('/api/auth/select-school', { schoolId: tenantA })
      .expect(200);
    expect((selected.body as AuthMeResponse).permissions).toEqual(['roles.read', 'users.read']);
  });

  it('تُحسب للمدرسة المختارة فقط (عزل بين مدرستين)', async () => {
    const user = await createTestUser({
      memberships: [{ tenantId: tenantA }, { tenantId: tenantB }],
    });
    await grantPermissions(tenantA, user.id, ['users.read']);
    const teacherB = await systemRoleId(tenantB, 'general_manager');
    await assignRole(tenantB, user.id, teacherB);

    const client = new TestClient(app);
    await client.loginOk(user);
    const inA = (await client.post('/api/auth/select-school', { schoolId: tenantA }).expect(200))
      .body as AuthMeResponse;
    expect(inA.permissions).toEqual(['users.read']);

    const inB = (await client.post('/api/auth/select-school', { schoolId: tenantB }).expect(200))
      .body as AuthMeResponse;
    expect(inB.permissions).toEqual([
      'roles.read',
      'settings.manage',
      'settings.read',
      'users.manage',
      'users.read',
      'users.reset_password',
    ]);
  });

  it('عضوية معطّلة لا تظهر لها مدرسة ولا صلاحيات', async () => {
    const user = await createMember(tenantA, { permissions: ['users.read'] });
    const client = await schoolClient(app, user, tenantA);
    await setMembershipStatus(tenantA, user.id, 'disabled');
    await client
      .get('/api/auth/me')
      .expect(200)
      .then((response) => {
        const me = response.body as AuthMeResponse;
        expect(me.permissions).toEqual([]);
      });
  });
});
