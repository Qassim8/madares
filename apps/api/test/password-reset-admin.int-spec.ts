import type { INestApplication } from '@nestjs/common';
import type {
  ApiErrorBody,
  PlatformResetRequestView,
  SchoolResetRequestView,
  TempPasswordIssued,
} from '@school/shared';
import { createTestApp } from './create-test-app.js';
import {
  auditEventsFor,
  createTestUser,
  sessionByToken,
  TestClient,
  type TestUser,
} from './support/auth.js';
import { asOwner } from './support/db.js';
import {
  addMembership,
  createMember,
  isLocked,
  lockUser,
  requestReset,
  resetRequestsOf,
  schoolAudit,
  schoolClient,
} from './support/rbac.js';
import { createTenantPair } from './support/tenants.js';

const REASON = { reason: 'تحقق المسؤول من الهوية هاتفياً' };

function codeOf(response: { body: unknown }): string {
  return (response.body as ApiErrorBody).code;
}

/** الكلمة المؤقتة تعمل، وتُجبر على التغيير، وكلمة المرور القديمة لم تعد تعمل. */
async function expectTempPasswordWorks(
  app: INestApplication,
  user: TestUser,
  issued: TempPasswordIssued,
): Promise<void> {
  expect(issued).toMatchObject({ userId: user.id, expiresInHours: 24 });
  await new TestClient(app).login(user.email, user.password).expect(401);
  const login = await new TestClient(app).login(user.email, issued.tempPassword).expect(200);
  expect((login.body as { mustChangePassword: boolean }).mustChangePassword).toBe(true);
}

describe('معالجة طلبات إعادة التعيين وفك القفل (قيود 02b)', () => {
  let app: INestApplication;
  let tenantA: string;
  let tenantB: string;
  let adminA: TestClient;
  let adminAId: string;
  let adminB: TestClient;

  beforeAll(async () => {
    app = await createTestApp();
    const { a, b } = await createTenantPair();
    tenantA = a.id;
    tenantB = b.id;
    const ownerA = await createMember(tenantA, { isOwner: true });
    adminAId = ownerA.id;
    adminA = await schoolClient(app, ownerA, tenantA);
    adminB = await schoolClient(app, await createMember(tenantB, { isOwner: true }), tenantB);
  });

  afterAll(async () => {
    await app.close();
  });

  async function schoolRequests(client: TestClient): Promise<SchoolResetRequestView[]> {
    return (await client.get('/api/password-reset-requests').expect(200))
      .body as SchoolResetRequestView[];
  }

  describe('طلب موجّه لمدرسة المستخدم الوحيدة', () => {
    it('يظهر لمسؤول المدرسة؛ الموافقة: كلمة مؤقتة مرة واحدة، فك القفل، إلغاء كل الجلسات، إغلاق الطلب', async () => {
      const user = await createMember(tenantA);
      const session = await new TestClient(app).loginOk(user);
      const request = await requestReset(app, user);
      expect(request).toMatchObject({ routed_to: 'school', target_tenant_id: tenantA });
      await lockUser(user.id);

      const list = await schoolRequests(adminA);
      expect(list.find((r) => r.id === request.id)).toMatchObject({
        userId: user.id,
        email: user.email,
      });
      expect((await schoolRequests(adminB)).some((r) => r.id === request.id)).toBe(false);

      const response = await adminA
        .post(`/api/password-reset-requests/${request.id}/approve`)
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      await expectTempPasswordWorks(app, user, response.body as TempPasswordIssued);

      expect(await isLocked(user.id)).toBe(false);
      expect(await sessionByToken(session.token)).toMatchObject({ revoke_reason: 'admin_reset' });
      expect(await resetRequestsOf(user.id)).toEqual([
        expect.objectContaining({ status: 'approved', resolved_by_user_id: adminAId }),
      ]);
      expect((await schoolRequests(adminA)).some((r) => r.id === request.id)).toBe(false);
      await adminA.post(`/api/password-reset-requests/${request.id}/approve`).expect(409);

      const audit = await schoolAudit(tenantA, 'password_reset_request.approved');
      expect(audit.find((row) => row.entity_id === request.id)).toMatchObject({
        actor_user_id: adminAId,
        after: { userId: user.id, revokedSessions: 1 },
      });
    });

    it('الرفض يغلق الطلب ولا يمس كلمة المرور، والسبب إلزامي', async () => {
      const user = await createMember(tenantA);
      const request = await requestReset(app, user);
      await adminA.post(`/api/password-reset-requests/${request.id}/reject`, {}).expect(400);
      await adminA.post(`/api/password-reset-requests/${request.id}/reject`, REASON).expect(204);
      expect((await resetRequestsOf(user.id))[0]?.status).toBe('rejected');
      await new TestClient(app).loginOk(user);
      const audit = await schoolAudit(tenantA, 'password_reset_request.rejected');
      expect(audit.find((row) => row.entity_id === request.id)?.reason).toBe(REASON.reason);
    });

    it('طلب مدرسة أخرى: 404 (لا يُرى ولا يُعالج)', async () => {
      const userB = await createMember(tenantB);
      const request = await requestReset(app, userB);
      const response = await adminA
        .post(`/api/password-reset-requests/${request.id}/approve`)
        .expect(404);
      expect(codeOf(response)).toBe('NOT_FOUND');
      await adminA.post(`/api/password-reset-requests/${request.id}/reject`, REASON).expect(404);
      expect((await resetRequestsOf(userB.id))[0]?.status).toBe('open');
    });

    it('طلب منتهي الصلاحية: 409 RESET_REQUEST_NOT_OPEN ويصبح expired', async () => {
      const user = await createMember(tenantA);
      const request = await requestReset(app, user);
      await asOwner((client) =>
        client.query(
          `UPDATE password_reset_requests SET expires_at = now() - interval '1 minute' WHERE id = $1`,
          [request.id],
        ),
      );
      expect((await schoolRequests(adminA)).some((r) => r.id === request.id)).toBe(false);
      const response = await adminA
        .post(`/api/password-reset-requests/${request.id}/approve`)
        .expect(409);
      expect(codeOf(response)).toBe('RESET_REQUEST_NOT_OPEN');
      expect((await resetRequestsOf(user.id))[0]?.status).toBe('expired');
    });
  });

  describe('إعادة التعيين المباشرة وفك القفل (AUTH-003a)', () => {
    it('إعادة التعيين: كلمة مؤقتة، إلغاء الجلسات، إغلاق طلبه المفتوح، وتدقيق بالسبب', async () => {
      const user = await createMember(tenantA);
      const session = await new TestClient(app).loginOk(user);
      const request = await requestReset(app, user);
      const response = await adminA
        .post(`/api/users/${user.id}/reset-password`, REASON)
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      await expectTempPasswordWorks(app, user, response.body as TempPasswordIssued);
      expect(await sessionByToken(session.token)).toMatchObject({ revoke_reason: 'admin_reset' });
      expect((await resetRequestsOf(user.id))[0]).toMatchObject({
        id: request.id,
        status: 'approved',
      });
      const audit = await schoolAudit(tenantA, 'user.password_reset');
      expect(audit.find((row) => row.entity_id === user.id)).toMatchObject({
        actor_user_id: adminAId,
        reason: REASON.reason,
        after: { revokedSessions: 1, closedRequests: [request.id] },
      });
    });

    it('فك القفل يسمح بالدخول بكلمة المرور نفسها', async () => {
      const user = await createMember(tenantA);
      await lockUser(user.id);
      await new TestClient(app).login(user.email, user.password).expect(401);
      await adminA.post(`/api/users/${user.id}/unlock`, REASON).expect(204);
      await new TestClient(app).loginOk(user);
      expect((await schoolAudit(tenantA, 'user.unlocked')).at(-1)?.entity_id).toBe(user.id);
    });

    it('مستخدم ليس عضواً في هذه المدرسة: 404 دون كشف وجوده', async () => {
      const userB = await createMember(tenantB);
      expect(
        codeOf(await adminA.post(`/api/users/${userB.id}/reset-password`, REASON).expect(404)),
      ).toBe('NOT_FOUND');
      await adminA.post(`/api/users/${userB.id}/unlock`, REASON).expect(404);
    });
  });

  describe('سيناريو التصعيد بين المدارس: مستخدم بعضويتين في A وB', () => {
    let shared: TestUser;

    beforeAll(async () => {
      shared = await createTestUser({
        memberships: [{ tenantId: tenantA }, { tenantId: tenantB }],
      });
      await lockUser(shared.id);
    });

    it('طلبه موجّه للمنصة، ولا يراه مسؤول A ولا B', async () => {
      const request = await requestReset(app, shared);
      expect(request).toMatchObject({ routed_to: 'platform', target_tenant_id: null });
      expect((await schoolRequests(adminA)).some((r) => r.userId === shared.id)).toBe(false);
      expect((await schoolRequests(adminB)).some((r) => r.userId === shared.id)).toBe(false);
      await adminA.post(`/api/password-reset-requests/${request.id}/approve`).expect(404);
    });

    it('مسؤول A لا يعيد تعيينه ولا يفك قفله: 409 RESET_ROUTED_TO_PLATFORM', async () => {
      expect(
        codeOf(await adminA.post(`/api/users/${shared.id}/reset-password`, REASON).expect(409)),
      ).toBe('RESET_ROUTED_TO_PLATFORM');
      expect(codeOf(await adminA.post(`/api/users/${shared.id}/unlock`, REASON).expect(409))).toBe(
        'RESET_ROUTED_TO_PLATFORM',
      );
      expect(await isLocked(shared.id)).toBe(true);
      await new TestClient(app).login(shared.email, shared.password).expect(401);
    });

    it('عضوية معطّلة في B تكفي لتوجيهه للمنصة (D-08)', async () => {
      const user = await createTestUser({
        memberships: [{ tenantId: tenantA }, { tenantId: tenantB, status: 'disabled' }],
      });
      expect(
        codeOf(await adminA.post(`/api/users/${user.id}/reset-password`, REASON).expect(409)),
      ).toBe('RESET_ROUTED_TO_PLATFORM');
    });
  });

  describe('سيناريو تغيّر العضويات بعد الطلب', () => {
    it('طلب وُجّه لـ A، ثم عضوية في B، ثم موافقة A: تُرفض، ويُحوَّل الطلب إلى المنصة', async () => {
      const user = await createMember(tenantA);
      const request = await requestReset(app, user);
      expect(request).toMatchObject({ routed_to: 'school', target_tenant_id: tenantA });

      await addMembership(tenantB, user.id);
      expect((await schoolRequests(adminA)).some((r) => r.id === request.id)).toBe(false);

      const response = await adminA
        .post(`/api/password-reset-requests/${request.id}/approve`)
        .expect(409);
      expect(codeOf(response)).toBe('RESET_ROUTED_TO_PLATFORM');
      expect(await resetRequestsOf(user.id)).toEqual([
        expect.objectContaining({ status: 'open', routed_to: 'platform', target_tenant_id: null }),
      ]);
      await new TestClient(app).loginOk(user); // كلمة المرور لم تتغير.
      expect(
        (await schoolAudit(tenantA, 'password_reset_request.rerouted')).some(
          (row) => row.entity_id === request.id,
        ),
      ).toBe(true);
    });

    it('الرفض أيضاً يُحوِّل بدل أن يُغلق', async () => {
      const user = await createMember(tenantA);
      const request = await requestReset(app, user);
      await addMembership(tenantB, user.id);
      const response = await adminA
        .post(`/api/password-reset-requests/${request.id}/reject`, REASON)
        .expect(409);
      expect(codeOf(response)).toBe('RESET_ROUTED_TO_PLATFORM');
      expect((await resetRequestsOf(user.id))[0]).toMatchObject({
        status: 'open',
        routed_to: 'platform',
      });
    });
  });

  describe('مسار المنصة (AUTH-003b)', () => {
    let platform: TestClient;
    let platformAdmin: TestUser;

    beforeAll(async () => {
      platformAdmin = await createTestUser({ isPlatformAdmin: true });
      platform = new TestClient(app);
      await platform.loginOk(platformAdmin);
    });

    async function platformRequests(): Promise<PlatformResetRequestView[]> {
      return (await platform.get('/api/platform/password-reset-requests').expect(200))
        .body as PlatformResetRequestView[];
    }

    it('مدير المنصة يرى طلبات المنصة فقط، ومنها ما تغيّر توجيهه دون معالجة بعد', async () => {
      const shared = await createTestUser({
        memberships: [{ tenantId: tenantA }, { tenantId: tenantB }],
      });
      const sharedRequest = await requestReset(app, shared);
      const single = await createMember(tenantA);
      const singleRequest = await requestReset(app, single);
      const moved = await createMember(tenantA);
      const movedRequest = await requestReset(app, moved);
      await addMembership(tenantB, moved.id);

      const ids = (await platformRequests()).map((r) => r.id);
      expect(ids).toContain(sharedRequest.id);
      expect(ids).toContain(movedRequest.id);
      expect(ids).not.toContain(singleRequest.id);
    });

    it('يوافق على طلب المالك: كلمة مؤقتة، إلغاء الجلسات، وتدقيق المنصة بالمنفذ والسبب', async () => {
      const owner = await createMember(tenantA, { isOwner: true });
      const session = await new TestClient(app).loginOk(owner);
      const request = await requestReset(app, owner);
      expect(request.routed_to).toBe('platform');

      const response = await platform
        .post(`/api/platform/password-reset-requests/${request.id}/approve`, REASON)
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      await expectTempPasswordWorks(app, owner, response.body as TempPasswordIssued);
      expect(await sessionByToken(session.token)).toMatchObject({ revoke_reason: 'admin_reset' });
      expect((await resetRequestsOf(owner.id))[0]).toMatchObject({
        status: 'approved',
        resolved_by_user_id: platformAdmin.id,
      });
      const events = await auditEventsFor(owner.id);
      expect(events.find((e) => e.event === 'platform_reset_request_approved')).toMatchObject({
        details: { requestId: request.id, actorUserId: platformAdmin.id, reason: REASON.reason },
      });
    });

    it('يعالج الطلب الذي حوّلته المدرسة، ويرفض بسبب', async () => {
      const user = await createMember(tenantA);
      const request = await requestReset(app, user);
      await addMembership(tenantB, user.id);
      await platform
        .post(`/api/platform/password-reset-requests/${request.id}/reject`, REASON)
        .expect(204);
      expect((await resetRequestsOf(user.id))[0]).toMatchObject({
        status: 'rejected',
        routed_to: 'platform',
      });
    });

    it('طلب ما زال لمدرسة: ليس في طابور المنصة (404)', async () => {
      const user = await createMember(tenantA);
      const request = await requestReset(app, user);
      await platform
        .post(`/api/platform/password-reset-requests/${request.id}/approve`)
        .expect(404);
    });

    it('لا يصل غير مدير المنصة: مالك المدرسة ومستخدم عادي 403 PLATFORM_ADMIN_REQUIRED', async () => {
      for (const client of [adminA, adminB]) {
        const response = await client.get('/api/platform/password-reset-requests').expect(403);
        expect(codeOf(response)).toBe('PLATFORM_ADMIN_REQUIRED');
      }
      const user = await createMember(tenantA);
      const request = await requestReset(app, user);
      const plain = new TestClient(app);
      await plain.loginOk(await createMember(tenantA, { permissions: ['users.reset_password'] }));
      await plain.get('/api/platform/password-reset-requests').expect(403);
      await plain.post(`/api/platform/password-reset-requests/${request.id}/approve`).expect(403);
      await plain
        .post(`/api/platform/password-reset-requests/${request.id}/reject`, REASON)
        .expect(403);
      expect((await resetRequestsOf(user.id))[0]?.status).toBe('open');
    });
  });
});
