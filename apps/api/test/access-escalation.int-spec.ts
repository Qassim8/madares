import type { INestApplication } from '@nestjs/common';
import type { ApiErrorBody, TempPasswordIssued } from '@school/shared';
import { createTestApp } from './create-test-app.js';
import { TestClient, uniqueEmail } from './support/auth.js';
import {
  assignRole,
  createMember,
  createRole,
  lockUser,
  schoolAudit,
  schoolClient,
  seedDefaultRoles,
  systemRoleId,
} from './support/rbac.js';
import { createTestTenant } from './support/tenants.js';

function codeOf(response: { body: unknown }): string {
  return (response.body as ApiErrorBody).code;
}

const REASON = { reason: 'سبب اختباري' };

describe('منع تصعيد الصلاحيات', () => {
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

  describe('المنح: لا يمنح أحد صلاحية لا يملكها', () => {
    it('إسناد دور فيه صلاحية لا يملكها المانح: 403 PERMISSION_ESCALATION، ولا تغيير', async () => {
      const admin = await createMember(tenantId, { permissions: ['users.manage'] });
      const target = await createMember(tenantId);
      const powerful = await createRole(tenantId, ['roles.manage']);
      const client = await schoolClient(app, admin, tenantId);

      const response = await client
        .put(`/api/users/${target.id}/roles`, { roleIds: [powerful] })
        .expect(403);
      expect(codeOf(response)).toBe('PERMISSION_ESCALATION');
      expect((response.body as ApiErrorBody).details).toEqual({ missing: ['roles.manage'] });
      await (await schoolClient(app, target, tenantId)).get('/api/roles').expect(403);
    });

    it('المانح لا يرفع نفسه: إسناد دور أقوى لنفسه مرفوض', async () => {
      const admin = await createMember(tenantId, { permissions: ['users.manage'] });
      const gm = await systemRoleId(tenantId, 'general_manager');
      const client = await schoolClient(app, admin, tenantId);
      const response = await client
        .put(`/api/users/${admin.id}/roles`, { roleIds: [gm] })
        .expect(403);
      expect(codeOf(response)).toBe('PERMISSION_ESCALATION');
    });

    it('إنشاء مستخدم بدور فيه صلاحية لا يملكها المنشئ: مرفوض، ولا يُنشأ الحساب', async () => {
      const admin = await createMember(tenantId, { permissions: ['users.manage'] });
      const gm = await systemRoleId(tenantId, 'general_manager');
      const email = uniqueEmail('escalate');
      const client = await schoolClient(app, admin, tenantId);
      const response = await client
        .post('/api/users', { email, fullName: 'موظف', roleIds: [gm] })
        .expect(403);
      expect(codeOf(response)).toBe('PERMISSION_ESCALATION');
      // المعاملة تراجعت كاملة: البريد غير موجود، فإنشاؤه من المالك يعيد كلمة مؤقتة.
      const owner = await createMember(tenantId, { isOwner: true });
      const created = await (
        await schoolClient(app, owner, tenantId)
      )
        .post('/api/users', { email, fullName: 'موظف' })
        .expect(201);
      expect((created.body as { accountExisted: boolean }).accountExisted).toBe(false);
    });

    it('إسناد دور يملك المانح كل صلاحياته: مسموح', async () => {
      const admin = await createMember(tenantId, { permissions: ['users.manage', 'users.read'] });
      const target = await createMember(tenantId);
      const reader = await createRole(tenantId, ['users.read']);
      await (
        await schoolClient(app, admin, tenantId)
      )
        .put(`/api/users/${target.id}/roles`, { roleIds: [reader] })
        .expect(200);
      await (await schoolClient(app, target, tenantId)).get('/api/users').expect(200);
    });

    it('roles.manage: لا ينشئ دوراً ولا يعدّل دوراً بصلاحية لا يملكها', async () => {
      const admin = await createMember(tenantId, { permissions: ['roles.manage'] });
      const client = await schoolClient(app, admin, tenantId);

      const create = await client
        .post('/api/roles', { name: `دور ${uniqueEmail('x')}`, permissions: ['users.manage'] })
        .expect(403);
      expect(codeOf(create)).toBe('PERMISSION_ESCALATION');

      const own = await client
        .post('/api/roles', { name: `دور ${uniqueEmail('y')}`, permissions: ['roles.manage'] })
        .expect(201);
      const ownId = (own.body as { id: string }).id;
      const raise = await client
        .patch(`/api/roles/${ownId}`, { permissions: ['roles.manage', 'users.read'] })
        .expect(403);
      expect(codeOf(raise)).toBe('PERMISSION_ESCALATION');

      // دور فيه ما لا يملكه لا يعدّله ولا يحذفه (ولو خفضاً).
      const gm = await systemRoleId(tenantId, 'general_manager');
      const lower = await client.patch(`/api/roles/${gm}`, { permissions: [] }).expect(403);
      expect(codeOf(lower)).toBe('PERMISSION_ESCALATION');
    });

    it('صلاحية غير موجودة في الكتالوج: 400 VALIDATION_FAILED', async () => {
      const owner = await createMember(tenantId, { isOwner: true });
      const response = await (
        await schoolClient(app, owner, tenantId)
      )
        .post('/api/roles', { name: `دور ${uniqueEmail('z')}`, permissions: ['users.everything'] })
        .expect(400);
      expect(codeOf(response)).toBe('VALIDATION_FAILED');
    });
  });

  describe('المالك محمي', () => {
    it('غير المالك لا يعطّل عضوية المالك، ولا يغيّر أدواره، ولا يعيد تعيين كلمة مروره', async () => {
      const owner = await createMember(tenantId, { isOwner: true });
      const admin = await createMember(tenantId, {
        permissions: ['users.manage', 'users.reset_password', 'users.read'],
      });
      const client = await schoolClient(app, admin, tenantId);

      expect(codeOf(await client.post(`/api/users/${owner.id}/disable`, REASON).expect(403))).toBe(
        'OWNER_PROTECTED',
      );
      expect(
        codeOf(await client.put(`/api/users/${owner.id}/roles`, { roleIds: [] }).expect(403)),
      ).toBe('OWNER_PROTECTED');
      expect(
        codeOf(await client.post(`/api/users/${owner.id}/reset-password`, REASON).expect(403)),
      ).toBe('OWNER_PROTECTED');
      expect(codeOf(await client.post(`/api/users/${owner.id}/unlock`, REASON).expect(403))).toBe(
        'OWNER_PROTECTED',
      );
      // المالك ما زال يدخل ويعمل.
      await (await schoolClient(app, owner, tenantId)).get('/api/users').expect(200);
    });

    it('كلمة مرور المالك لا تُعاد من المدرسة حتى بيد مالك آخر (المنصة فقط، AUTH-003b)', async () => {
      const owner = await createMember(tenantId, { isOwner: true });
      const coOwner = await createMember(tenantId, { isOwner: true });
      const response = await (
        await schoolClient(app, coOwner, tenantId)
      )
        .post(`/api/users/${owner.id}/reset-password`, REASON)
        .expect(409);
      expect(codeOf(response)).toBe('RESET_ROUTED_TO_PLATFORM');
    });

    it('عضوية المالك لا تُعطَّل ولا تُفعَّل من المدرسة حتى بيد مالك آخر (نقل الملكية عبر المنصة)', async () => {
      const owner = await createMember(tenantId, { isOwner: true });
      const coOwner = await schoolClient(
        app,
        await createMember(tenantId, { isOwner: true }),
        tenantId,
      );
      for (const action of ['disable', 'enable']) {
        const response = await coOwner.post(`/api/users/${owner.id}/${action}`, REASON).expect(403);
        expect(codeOf(response)).toBe('OWNER_PROTECTED');
      }
      await (await schoolClient(app, owner, tenantId)).get('/api/users').expect(200);
    });
  });

  describe('الإجراءات على النفس', () => {
    it('لا يعطّل المستخدم عضويته بنفسه، ولا المالك', async () => {
      const admin = await createMember(tenantId, { permissions: ['users.manage'] });
      const response = await (
        await schoolClient(app, admin, tenantId)
      )
        .post(`/api/users/${admin.id}/disable`, REASON)
        .expect(403);
      expect(codeOf(response)).toBe('SELF_ACTION_FORBIDDEN');

      const owner = await createMember(tenantId, { isOwner: true });
      await (
        await schoolClient(app, owner, tenantId)
      )
        .post(`/api/users/${owner.id}/disable`, REASON)
        .expect(403);
    });

    it('لا يعيد تعيين كلمة مروره بنفسه (تغيير الكلمة له مساره)', async () => {
      const admin = await createMember(tenantId, {
        permissions: ['users.reset_password', 'users.read'],
      });
      const response = await (
        await schoolClient(app, admin, tenantId)
      )
        .post(`/api/users/${admin.id}/reset-password`, REASON)
        .expect(403);
      expect(codeOf(response)).toBe('SELF_ACTION_FORBIDDEN');
    });
  });

  describe('آخر من يملك users.manage أو roles.manage بجانب المالك', () => {
    it('لا يزيلها عن نفسه بتعديل أدواره، ويستطيع إن وُجد غيره', async () => {
      const tenant = (await createTestTenant()).id;
      const admin = await createMember(tenant, { permissions: ['users.manage'] });
      await createMember(tenant, { isOwner: true });
      const client = await schoolClient(app, admin, tenant);

      const response = await client
        .put(`/api/users/${admin.id}/roles`, { roleIds: [] })
        .expect(409);
      expect(codeOf(response)).toBe('LAST_PERMISSION_HOLDER');
      expect((response.body as ApiErrorBody).details).toEqual({ permissions: ['users.manage'] });
      // لم يتغير شيء: ما زال يملك users.manage.
      await client.put(`/api/users/${admin.id}/roles`, { roleIds: [] }).expect(409);

      await createMember(tenant, { permissions: ['users.manage'] });
      await client.put(`/api/users/${admin.id}/roles`, { roleIds: [] }).expect(200);
    });

    it('لا يزيل roles.manage عن نفسه بتعديل دوره', async () => {
      const tenant = (await createTestTenant()).id;
      const admin = await createMember(tenant, { permissions: ['roles.manage', 'roles.read'] });
      const client = await schoolClient(app, admin, tenant);
      const roles = (await client.get('/api/roles').expect(200)).body as Array<{
        id: string;
        permissions: string[];
      }>;
      const own = roles.find((r) => r.permissions.includes('roles.manage'));
      if (!own) throw new Error('لا دور');
      const response = await client
        .patch(`/api/roles/${own.id}`, { permissions: ['roles.read'] })
        .expect(409);
      expect(codeOf(response)).toBe('LAST_PERMISSION_HOLDER');
    });

    it('طلبان متزامنان من آخر اثنين: ينجح واحد فقط (القفل الاستشاري للمدرسة)', async () => {
      const tenant = (await createTestTenant()).id;
      const role = await createRole(tenant, ['users.manage']);
      const first = await createMember(tenant);
      const second = await createMember(tenant);
      await assignRole(tenant, first.id, role);
      await assignRole(tenant, second.id, role);
      const [a, b] = await Promise.all([
        schoolClient(app, first, tenant),
        schoolClient(app, second, tenant),
      ]);

      const results = await Promise.all([
        a.put(`/api/users/${first.id}/roles`, { roleIds: [] }),
        b.put(`/api/users/${second.id}/roles`, { roleIds: [] }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });
  });

  describe('إدارة من يملك صلاحيات أكبر', () => {
    it('التعطيل وتعديل الأدوار: صلاحيات الهدف جزء من صلاحيات المنفذ (subset)', async () => {
      const admin = await createMember(tenantId, { permissions: ['users.manage'] });
      const stronger = await createMember(tenantId, {
        permissions: ['users.manage', 'roles.manage'],
      });
      const equal = await createMember(tenantId, { permissions: ['users.manage'] });
      const client = await schoolClient(app, admin, tenantId);

      expect(
        codeOf(await client.post(`/api/users/${stronger.id}/disable`, REASON).expect(403)),
      ).toBe('PERMISSION_ESCALATION');
      expect(
        codeOf(await client.put(`/api/users/${stronger.id}/roles`, { roleIds: [] }).expect(403)),
      ).toBe('PERMISSION_ESCALATION');
      // المساوي مسموح في التعطيل (subset).
      await client.post(`/api/users/${equal.id}/disable`, REASON).expect(204);
      await client.post(`/api/users/${equal.id}/enable`, REASON).expect(204);
    });

    it('تفعيل عضو معطّل أقوى من المنفذ مرفوض (صلاحياته المسندة تُحسب ولو معطلاً)', async () => {
      const owner = await createMember(tenantId, { isOwner: true });
      const admin = await createMember(tenantId, { permissions: ['users.manage'] });
      const stronger = await createMember(tenantId, {
        permissions: ['users.manage', 'roles.manage'],
      });
      await (
        await schoolClient(app, owner, tenantId)
      )
        .post(`/api/users/${stronger.id}/disable`, REASON)
        .expect(204);
      const response = await (
        await schoolClient(app, admin, tenantId)
      )
        .post(`/api/users/${stronger.id}/enable`, REASON)
        .expect(403);
      expect(codeOf(response)).toBe('PERMISSION_ESCALATION');
    });

    it('مديران عامان متساويان: لا يعيد أحدهما تعيين الآخر ولا يفك قفله، والمالك يستطيع', async () => {
      const gmRole = await systemRoleId(tenantId, 'general_manager');
      const gm1 = await createMember(tenantId);
      const gm2 = await createMember(tenantId);
      await assignRole(tenantId, gm1.id, gmRole);
      await assignRole(tenantId, gm2.id, gmRole);
      await lockUser(gm2.id);
      const client = await schoolClient(app, gm1, tenantId);

      expect(
        codeOf(await client.post(`/api/users/${gm2.id}/reset-password`, REASON).expect(403)),
      ).toBe('PERMISSION_ESCALATION');
      expect(codeOf(await client.post(`/api/users/${gm2.id}/unlock`, REASON).expect(403))).toBe(
        'PERMISSION_ESCALATION',
      );

      // وطلبه (الموجّه لهذه المدرسة) لا يوافق عليه نظيره.
      await new TestClient(app)
        .post('/api/auth/password-reset-requests', { email: gm2.email })
        .expect(202);
      const list = await client.get('/api/password-reset-requests').expect(200);
      const request = (list.body as Array<{ id: string; userId: string }>).find(
        (r) => r.userId === gm2.id,
      );
      if (!request) throw new Error('الطلب غير ظاهر');
      expect(
        codeOf(
          await client.post(`/api/password-reset-requests/${request.id}/approve`, {}).expect(403),
        ),
      ).toBe('PERMISSION_ESCALATION');

      const owner = await createMember(tenantId, { isOwner: true });
      const ownerClient = await schoolClient(app, owner, tenantId);
      await ownerClient.post(`/api/users/${gm2.id}/unlock`, REASON).expect(204);
      const reset = await ownerClient
        .post(`/api/users/${gm2.id}/reset-password`, REASON)
        .expect(200);
      expect((reset.body as TempPasswordIssued).tempPassword).toHaveLength(16);
    });

    it('صلاحيات الهدف أصغر فعلاً (strict subset): إعادة التعيين وفك القفل مسموحان', async () => {
      const gmRole = await systemRoleId(tenantId, 'general_manager');
      const gm = await createMember(tenantId);
      await assignRole(tenantId, gm.id, gmRole);
      const teacher = await createMember(tenantId, { permissions: ['users.read'] });
      await lockUser(teacher.id);
      const client = await schoolClient(app, gm, tenantId);
      await client.post(`/api/users/${teacher.id}/unlock`, REASON).expect(204);
      await client.post(`/api/users/${teacher.id}/reset-password`, REASON).expect(200);
    });
  });

  describe('حذف الأدوار', () => {
    it('دور مخصص مسند لأعضاء: 409 ROLE_IN_USE برسالة واضحة، وغير المسند يُحذف', async () => {
      const owner = await createMember(tenantId, { isOwner: true });
      const client = await schoolClient(app, owner, tenantId);
      const used = await createRole(tenantId, ['users.read']);
      await createMember(tenantId).then((u) => assignRole(tenantId, u.id, used));

      const response = await client.delete(`/api/roles/${used}`).expect(409);
      expect(response.body).toMatchObject({
        code: 'ROLE_IN_USE',
        message: 'The role is assigned to members; remove it from them first',
        details: { memberCount: 1 },
      });

      const unused = await createRole(tenantId, ['users.read']);
      await client.delete(`/api/roles/${unused}`).expect(204);
      await client.delete(`/api/roles/${unused}`).expect(404);
    });

    it('الدور الافتراضي لا يُحذف: 409 SYSTEM_ROLE_PROTECTED', async () => {
      const owner = await createMember(tenantId, { isOwner: true });
      const teacher = await systemRoleId(tenantId, 'teacher');
      const response = await (
        await schoolClient(app, owner, tenantId)
      )
        .delete(`/api/roles/${teacher}`)
        .expect(409);
      expect(codeOf(response)).toBe('SYSTEM_ROLE_PROTECTED');
    });

    it('اسم مكرر: 409 ROLE_NAME_TAKEN (بأي حالة أحرف)', async () => {
      const owner = await createMember(tenantId, { isOwner: true });
      const client = await schoolClient(app, owner, tenantId);
      const name = `Dup Role ${uniqueEmail('n')}`;
      await client.post('/api/roles', { name, permissions: [] }).expect(201);
      const response = await client
        .post('/api/roles', { name: name.toUpperCase(), permissions: [] })
        .expect(409);
      expect(codeOf(response)).toBe('ROLE_NAME_TAKEN');
    });
  });

  it('إنشاء الأدوار وتعديلها وحذفها وإسنادها يُسجَّل في التدقيق مع المنفذ (4.1)', async () => {
    const tenant = (await createTestTenant()).id;
    const owner = await createMember(tenant, { isOwner: true });
    const member = await createMember(tenant);
    const client = await schoolClient(app, owner, tenant);
    const created = await client
      .post('/api/roles', { name: 'دور التدقيق', permissions: ['users.read'] })
      .expect(201);
    const id = (created.body as { id: string }).id;
    await client.patch(`/api/roles/${id}`, { description: 'وصف' }).expect(200);
    await client
      .put(`/api/users/${member.id}/roles`, { roleIds: [id], reason: 'تكليف' })
      .expect(200);
    await client.put(`/api/users/${member.id}/roles`, { roleIds: [] }).expect(200);
    await client.delete(`/api/roles/${id}`).expect(204);

    const audit = await schoolAudit(tenant);
    expect(audit.map((row) => row.action)).toEqual([
      'role.created',
      'role.updated',
      'member.roles_changed',
      'member.roles_changed',
      'role.deleted',
    ]);
    expect(audit.every((row) => row.actor_user_id === owner.id)).toBe(true);
    expect(audit[2]).toMatchObject({ reason: 'تكليف', after: { roleIds: [id] } });
  });
});
