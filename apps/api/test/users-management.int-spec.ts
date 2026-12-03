import type { INestApplication } from '@nestjs/common';
import type { ApiErrorBody, CreateSchoolUserResponse, SchoolMembersPage } from '@school/shared';
import { createTestApp } from './create-test-app.js';
import { createTestUser, TestClient, uniqueEmail } from './support/auth.js';
import { asOwner } from './support/db.js';
import {
  createMember,
  schoolAudit,
  schoolClient,
  seedDefaultRoles,
  systemRoleId,
} from './support/rbac.js';
import { createTenantPair } from './support/tenants.js';

const REASON = { reason: 'ترك العمل' };

describe('إدارة المستخدمين داخل المدرسة المختارة (AUTH-002، AUTH-007)', () => {
  let app: INestApplication;
  let tenantA: string;
  let tenantB: string;
  let ownerA: TestClient;
  let ownerAId: string;

  beforeAll(async () => {
    app = await createTestApp();
    const { a, b } = await createTenantPair();
    tenantA = a.id;
    tenantB = b.id;
    await seedDefaultRoles(tenantA);
    await seedDefaultRoles(tenantB);
    const owner = await createMember(tenantA, { isOwner: true });
    ownerAId = owner.id;
    ownerA = await schoolClient(app, owner, tenantA);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('إنشاء مستخدم ببريد جديد', () => {
    let email: string;
    let created: CreateSchoolUserResponse;

    beforeAll(async () => {
      email = uniqueEmail('new');
      const teacher = await systemRoleId(tenantA, 'teacher');
      const response = await ownerA
        .post('/api/users', {
          email: email.toUpperCase(),
          fullName: 'معلم جديد',
          roleIds: [teacher],
        })
        .expect(201);
      expect(response.headers['cache-control']).toBe('no-store');
      created = response.body as CreateSchoolUserResponse;
    });

    it('يعيد كلمة مؤقتة مرة واحدة (24 ساعة)، ولا تُخزن إلا مجزأة', async () => {
      expect(created).toMatchObject({ accountExisted: false, tempPasswordExpiresInHours: 24 });
      expect(created.tempPassword).toHaveLength(16);
      const stored = await asOwner(async (client) => {
        const { rows } = await client.query<{ password_hash: string; email: string }>(
          'SELECT password_hash, email FROM users WHERE id = $1',
          [created.userId],
        );
        return rows[0];
      });
      expect(stored?.email).toBe(email.toLowerCase());
      expect(stored?.password_hash.startsWith('$argon2id$')).toBe(true);
      expect(stored?.password_hash).not.toContain(created.tempPassword ?? '');

      // لا تظهر مرة ثانية: لا في القائمة ولا في أي رد.
      const list = await ownerA.get('/api/users').expect(200);
      expect(JSON.stringify(list.body)).not.toContain(created.tempPassword ?? '');
    });

    it('الكلمة المؤقتة تعمل وتُجبر على التغيير عند أول دخول', async () => {
      const client = new TestClient(app);
      const login = await client.login(email, created.tempPassword ?? '').expect(200);
      expect((login.body as { mustChangePassword: boolean }).mustChangePassword).toBe(true);
      const blocked = await client
        .post('/api/auth/select-school', { schoolId: tenantA })
        .expect(403);
      expect((blocked.body as ApiErrorBody).code).toBe('PASSWORD_CHANGE_REQUIRED');
    });

    it('يظهر في القائمة بدوره وحالته، والتدقيق يسجّل المنفذ', async () => {
      const list = (
        (await ownerA.get('/api/users?pageSize=100').expect(200)).body as SchoolMembersPage
      ).items;
      const member = list.find((m) => m.userId === created.userId);
      expect(member).toMatchObject({
        email: email.toLowerCase(),
        fullName: 'معلم جديد',
        status: 'active',
        isOwner: false,
        isLocked: false,
        roles: [{ name: 'المعلم', isSystem: true }],
      });
      expect(Object.keys(member ?? {}).sort()).toEqual([
        'email',
        'fullName',
        'isLocked',
        'isOwner',
        'membershipId',
        'roles',
        'status',
        'userId',
      ]);
      const audit = await schoolAudit(tenantA, 'member.created');
      expect(audit.find((row) => row.entity_id === created.membershipId)).toMatchObject({
        actor_user_id: ownerAId,
        after: { userId: created.userId, accountExisted: false },
      });
    });
  });

  describe('إنشاء مستخدم ببريد موجود (قيد 02b)', () => {
    it('تُضاف العضوية فقط: لا كلمة مرور في الرد، والقديمة ما زالت تعمل، والاسم لا يتغير', async () => {
      const existing = await createMember(tenantB, { fullName: 'موظف المدرسة ب' });
      const response = await ownerA
        .post('/api/users', { email: existing.email, fullName: 'اسم آخر' })
        .expect(201);
      expect(response.body).toMatchObject({
        userId: existing.id,
        accountExisted: true,
        tempPassword: null,
        tempPasswordExpiresInHours: null,
      });

      const client = new TestClient(app);
      const { me } = await client.loginOk(existing);
      expect(me.mustChangePassword).toBe(false);
      expect(me.user.fullName).toBe('موظف المدرسة ب');
      expect(me.schools.map((s) => s.id).sort()).toEqual([tenantA, tenantB].sort());
    });

    it('البريد عضو في هذه المدرسة أصلاً: 409 MEMBER_ALREADY_EXISTS', async () => {
      const member = await createMember(tenantA);
      const response = await ownerA
        .post('/api/users', { email: member.email, fullName: 'مكرر' })
        .expect(409);
      expect((response.body as ApiErrorBody).code).toBe('MEMBER_ALREADY_EXISTS');
    });

    it('دور غير موجود (أو من مدرسة أخرى): 404 ROLE_NOT_FOUND، ولا يُنشأ شيء', async () => {
      const roleOfB = await systemRoleId(tenantB, 'teacher');
      const email = uniqueEmail('badrole');
      const response = await ownerA
        .post('/api/users', { email, fullName: 'س', roleIds: [roleOfB] })
        .expect(404);
      expect((response.body as ApiErrorBody).code).toBe('ROLE_NOT_FOUND');
      const exists = await asOwner(async (client) => {
        const { rowCount } = await client.query('SELECT 1 FROM users WHERE email = $1', [email]);
        return rowCount;
      });
      expect(exists).toBe(0);
    });

    it('جسم غير صالح: 400 VALIDATION_FAILED', async () => {
      await ownerA.post('/api/users', { email: 'not-an-email', fullName: 'س' }).expect(400);
      await ownerA
        .post('/api/users', { email: uniqueEmail(), fullName: 'س', tenantId: tenantB })
        .expect(400);
    });
  });

  describe('تعطيل العضوية وتفعيلها (AUTH-007)', () => {
    it('التعطيل يسري في الطلب التالي، والتفعيل يعيد الوصول، والسبب في التدقيق', async () => {
      const staff = await createMember(tenantA, { permissions: ['users.read'] });
      const client = await schoolClient(app, staff, tenantA);
      await client.get('/api/users').expect(200);

      await ownerA.post(`/api/users/${staff.id}/disable`, REASON).expect(204);
      const blocked = await client.get('/api/users').expect(403);
      expect((blocked.body as ApiErrorBody).code).toBe('SCHOOL_NOT_SELECTED');
      await client.post('/api/auth/select-school', { schoolId: tenantA }).expect(403);

      const list = (
        (await ownerA.get('/api/users?pageSize=100').expect(200)).body as SchoolMembersPage
      ).items;
      expect(list.find((m) => m.userId === staff.id)?.status).toBe('disabled');

      await ownerA.post(`/api/users/${staff.id}/enable`, { reason: 'عاد للعمل' }).expect(204);
      await client.post('/api/auth/select-school', { schoolId: tenantA }).expect(200);
      await client.get('/api/users').expect(200);

      const audit = await schoolAudit(tenantA);
      const own = audit.filter(
        (row) => (row.after as { userId?: string } | null)?.userId === staff.id,
      );
      expect(own.map((row) => [row.action, row.reason])).toEqual([
        ['member.disabled', 'ترك العمل'],
        ['member.enabled', 'عاد للعمل'],
      ]);
    });

    it('السبب إلزامي للتعطيل', async () => {
      const staff = await createMember(tenantA);
      await ownerA.post(`/api/users/${staff.id}/disable`, {}).expect(400);
      await ownerA.post(`/api/users/${staff.id}/disable`).expect(400);
    });

    it('تعطيل عضوية في A لا يمس عضويته في B', async () => {
      const shared = await createTestUser({
        memberships: [{ tenantId: tenantA }, { tenantId: tenantB }],
      });
      await ownerA.post(`/api/users/${shared.id}/disable`, REASON).expect(204);
      const client = new TestClient(app);
      const { me } = await client.loginOk(shared);
      expect(me.schools.map((s) => s.id)).toEqual([tenantB]);
    });
  });
});
