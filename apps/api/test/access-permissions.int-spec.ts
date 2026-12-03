import type { INestApplication } from '@nestjs/common';
import type { ApiErrorBody, PermissionKey } from '@school/shared';
import type request from 'supertest';
import { createTestApp } from './create-test-app.js';
import { TestClient, uniqueEmail } from './support/auth.js';
import {
  assignRole,
  createMember,
  createRole,
  schoolClient,
  seedDefaultRoles,
} from './support/rbac.js';
import { createTestTenant } from './support/tenants.js';
import { asApp } from './support/db.js';

/**
 * كل صلاحية في الكتالوج: مسموحة لمن يملكها، و403 PERMISSION_DENIED لمن لا يملكها، والمالك مسموح
 * دائماً. والتعديل يسري في الطلب التالي مباشرة (لا كاش).
 */
describe('الصلاحيات: فحص على الخادم في كل طلب', () => {
  let app: INestApplication;
  let tenantId: string;

  beforeAll(async () => {
    app = await createTestApp();
    tenantId = (await createTestTenant()).id;
    await seedDefaultRoles(tenantId);
  });

  afterAll(async () => {
    await app.close();
  });

  /** نقطة نهاية ممثلة لكل صلاحية (الأمر يُنفَّذ بعميل مسجّل). */
  const PROBES: Record<PermissionKey, (client: TestClient) => request.Test> = {
    'users.read': (client) => client.get('/api/users'),
    'users.manage': (client) =>
      client.post('/api/users', { email: uniqueEmail('probe'), fullName: 'مستخدم تجريبي' }),
    'users.reset_password': (client) => client.get('/api/password-reset-requests'),
    'roles.read': (client) => client.get('/api/roles'),
    'roles.manage': (client) =>
      client.post('/api/roles', { name: `دور ${uniqueEmail('r')}`, permissions: [] }),
    'settings.read': (client) => client.get('/api/school'),
    'settings.manage': (client) =>
      client.put('/api/school/work-days', { workDays: [7, 1, 2, 3, 4] }),
  };

  for (const [permission, probe] of Object.entries(PROBES) as Array<
    [PermissionKey, (client: TestClient) => request.Test]
  >) {
    describe(permission, () => {
      it('مسموح لمن يملكها', async () => {
        const user = await createMember(tenantId, { permissions: [permission] });
        const response = await probe(await schoolClient(app, user, tenantId));
        expect(response.status).toBeLessThan(300);
      });

      it('403 PERMISSION_DENIED لمن لا يملكها (حتى مع كل الصلاحيات الأخرى)', async () => {
        const others = Object.keys(PROBES).filter((p) => p !== permission) as PermissionKey[];
        const user = await createMember(tenantId, { permissions: others });
        const response = await probe(await schoolClient(app, user, tenantId));
        expect(response.status).toBe(403);
        expect((response.body as ApiErrorBody).code).toBe('PERMISSION_DENIED');
      });

      it('المالك مسموح دائماً دون أي دور', async () => {
        const owner = await createMember(tenantId, { isOwner: true });
        const response = await probe(await schoolClient(app, owner, tenantId));
        expect(response.status).toBeLessThan(300);
      });
    });
  }

  it('GET /api/permissions (roles.read) يعيد الكتالوج كاملاً بأوصافه', async () => {
    const user = await createMember(tenantId, { permissions: ['roles.read'] });
    const response = await (
      await schoolClient(app, user, tenantId)
    )
      .get('/api/permissions')
      .expect(200);
    expect((response.body as Array<{ key: string }>).map((p) => p.key)).toEqual(
      Object.keys(PROBES).sort(),
    );
  });

  it('بلا مدرسة مختارة: 403 SCHOOL_NOT_SELECTED قبل فحص الصلاحية', async () => {
    const user = await createMember(tenantId, { permissions: ['users.read'] });
    const client = new TestClient(app);
    await client.loginOk(user);
    const response = await client.get('/api/users').expect(403);
    expect((response.body as ApiErrorBody).code).toBe('SCHOOL_NOT_SELECTED');
  });

  it('سحب الدور يسري في الطلب التالي مباشرة', async () => {
    const user = await createMember(tenantId);
    const roleId = await createRole(tenantId, ['users.read']);
    const client = await schoolClient(app, user, tenantId);

    await client.get('/api/users').expect(403);
    await assignRole(tenantId, user.id, roleId);
    await client.get('/api/users').expect(200);

    const admin = await createMember(tenantId, { isOwner: true });
    await (
      await schoolClient(app, admin, tenantId)
    )
      .put(`/api/users/${user.id}/roles`, { roleIds: [] })
      .expect(200);
    await client.get('/api/users').expect(403);
  });

  it('تعديل صلاحيات الدور يسري في الطلب التالي لكل من يحمله', async () => {
    const user = await createMember(tenantId);
    const roleId = await createRole(tenantId, ['users.read']);
    await assignRole(tenantId, user.id, roleId);
    const client = await schoolClient(app, user, tenantId);
    await client.get('/api/users').expect(200);

    const owner = await createMember(tenantId, { isOwner: true });
    await (
      await schoolClient(app, owner, tenantId)
    )
      .patch(`/api/roles/${roleId}`, { permissions: ['roles.read'] })
      .expect(200);
    await client.get('/api/users').expect(403);
    await client.get('/api/roles').expect(200);
  });

  it('صلاحية مخزنة خارج الكتالوج لا تمنح شيئاً', async () => {
    const user = await createMember(tenantId);
    const roleId = await createRole(tenantId, ['users.read']);
    await asApp(async (client) => {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
      await client.query(`UPDATE roles SET permissions = '{users.everything}' WHERE id = $1`, [
        roleId,
      ]);
      await client.query('COMMIT');
    });
    await assignRole(tenantId, user.id, roleId);
    await (await schoolClient(app, user, tenantId)).get('/api/users').expect(403);
  });
});
