import type { INestApplication } from '@nestjs/common';
import type { ApiErrorBody, AuthMeResponse } from '@school/shared';
import { hashSessionToken } from '../src/modules/auth/crypto/session-token.js';
import { createTestApp } from './create-test-app.js';
import {
  auditEventsFor,
  createTestUser,
  sessionByToken,
  setMembershipStatus,
  setTenantStatus,
  setUserActive,
  TestClient,
  TEST_PASSWORD,
  updateSessionByToken,
} from './support/auth.js';
import { asOwner } from './support/db.js';
import { TenantProbeModule } from './support/tenant-probe.js';
import { createTenantPair, createTestTenant } from './support/tenants.js';

const NEW_PASSWORD = 'New-Secret-2026#';

function codeOf(body: unknown): string {
  return (body as ApiErrorBody).code;
}

describe('الجلسات والربط بالعزل', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp({}, [TenantProbeModule]);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('الانتهاء (خمول 60 دقيقة، حد مطلق 12 ساعة)', () => {
    it('بلا cookie أو برمز غير صالح: 401', async () => {
      await new TestClient(app).get('/api/auth/me').expect(401);
      const forged = await new TestClient(app)
        .get('/api/auth/me')
        .set('Cookie', 'sid=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')
        .expect(401);
      expect(codeOf(forged.body)).toBe('UNAUTHORIZED');
    });

    it('خمول أقل من الحد: تبقى؛ وبعده: 401 وتُلغى الجلسة', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);
      const { token } = await client.loginOk(user);

      await updateSessionByToken(token, `last_seen_at = now() - interval '59 minutes'`);
      await client.get('/api/auth/me').expect(200);
      // الطلب السابق جدّد last_seen_at، فالجلسة نشطة مجدداً.
      await updateSessionByToken(token, `last_seen_at = now() - interval '61 minutes'`);
      await client.get('/api/auth/me').expect(401);

      expect(await sessionByToken(token)).toMatchObject({ revoke_reason: 'expired' });
      // لا عودة حتى لو "نشطت" الجلسة بعد ذلك.
      await updateSessionByToken(token, `last_seen_at = now()`);
      await client.get('/api/auth/me').expect(401);
    });

    it('الحد المطلق: 401 حتى مع نشاط مستمر', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);
      const { token } = await client.loginOk(user);

      const created = await sessionByToken(token);
      expect(created?.revoked_at).toBeNull();
      await updateSessionByToken(token, `absolute_expires_at = now() - interval '1 second'`);
      await client.get('/api/auth/me').expect(401);
      expect(await sessionByToken(token)).toMatchObject({ revoke_reason: 'expired' });
    });

    it('الحد المطلق 12 ساعة من الدخول', async () => {
      const user = await createTestUser();
      const { token } = await new TestClient(app).loginOk(user);
      const hours = await asOwner(async (c) => {
        const { rows } = await c.query<{ h: number }>(
          `SELECT round(extract(epoch FROM absolute_expires_at - created_at) / 3600)::int AS h
           FROM sessions WHERE token_hash = $1`,
          [hashSessionToken(token)],
        );
        return rows[0]?.h;
      });
      expect(hours).toBe(12);
    });
  });

  it('logout يلغي الجلسة ويمسح الـ cookie ويُسجل', async () => {
    const user = await createTestUser();
    const client = new TestClient(app);
    const { token } = await client.loginOk(user);

    const response = await client.post('/api/auth/logout').expect(204);
    expect(String(response.headers['set-cookie'])).toMatch(/sid=;.*Path=\/api/);
    expect(await sessionByToken(token)).toMatchObject({ revoke_reason: 'logout' });

    // حتى لو احتفظ أحد بالرمز.
    await new TestClient(app).get('/api/auth/me').set('Cookie', `sid=${token}`).expect(401);
    expect((await auditEventsFor(user.id)).map((e) => e.event)).toEqual([
      'login_succeeded',
      'logout',
    ]);
  });

  describe('تغيير كلمة المرور (AUTH-006)', () => {
    it('يلغي كل الجلسات الأخرى ويُبقي الحالية، والكلمة الجديدة وحدها تعمل', async () => {
      const user = await createTestUser();
      const current = new TestClient(app);
      const other1 = new TestClient(app);
      const other2 = new TestClient(app);
      await current.loginOk(user);
      await other1.loginOk(user);
      await other2.loginOk(user);

      await current
        .post('/api/auth/change-password', {
          currentPassword: TEST_PASSWORD,
          newPassword: NEW_PASSWORD,
        })
        .expect(200);

      await current.get('/api/auth/me').expect(200);
      await other1.get('/api/auth/me').expect(401);
      await other2.get('/api/auth/me').expect(401);

      await new TestClient(app).login(user.email, TEST_PASSWORD).expect(401);
      await new TestClient(app).login(user.email, NEW_PASSWORD).expect(200);

      const changed = (await auditEventsFor(user.id)).find((e) => e.event === 'password_changed');
      expect(changed?.details).toEqual({ revokedSessions: 2 });
    });

    it('الكلمة الحالية الخاطئة: 400 INVALID_CREDENTIALS وتُحتسب في القفل', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);
      await client.loginOk(user);

      const response = await client
        .post('/api/auth/change-password', {
          currentPassword: 'Wrong-Passw0rd!',
          newPassword: NEW_PASSWORD,
        })
        .expect(400);
      expect(codeOf(response.body)).toBe('INVALID_CREDENTIALS');
      const failed = (await auditEventsFor(user.id)).find((e) => e.event === 'login_failed');
      expect(failed?.details).toMatchObject({ context: 'change_password' });
    });

    it.each([
      ['أقصر من 10', 'Ab-12345', ['too_short']],
      ['بلا رقم', 'Abcdefghij-!', ['missing_digit']],
      ['بلا رمز', 'Abcdefghij12', ['missing_symbol']],
      ['بلا حرف', '1234567890-!', ['missing_letter']],
      ['مطابقة للحالية', TEST_PASSWORD, ['same_as_current']],
    ])('يرفض كلمة جديدة %s (WEAK_PASSWORD)', async (_label, newPassword, reasons) => {
      const user = await createTestUser();
      const client = new TestClient(app);
      await client.loginOk(user);

      const response = await client
        .post('/api/auth/change-password', { currentPassword: TEST_PASSWORD, newPassword })
        .expect(400);
      expect(response.body).toMatchObject({ code: 'WEAK_PASSWORD', details: { reasons } });
    });

    it('يقبل كلمة عربية فيها رقم ورمز', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);
      await client.loginOk(user);
      await client
        .post('/api/auth/change-password', {
          currentPassword: TEST_PASSWORD,
          newPassword: 'مدرستي-الجميلة-٢٠٢٦',
        })
        .expect(200);
      await new TestClient(app).login(user.email, 'مدرستي-الجميلة-٢٠٢٦').expect(200);
    });
  });

  describe('must_change_password: لا شيء قبل التغيير إلا change-password وlogout وme', () => {
    it('يمنع select-school ونقاط الأعمال، ثم يفتحها بعد التغيير', async () => {
      const tenant = await createTestTenant();
      const user = await createTestUser({
        mustChangePassword: true,
        memberships: [{ tenantId: tenant.id }],
      });
      const client = new TestClient(app);
      const { me } = await client.loginOk(user);
      expect(me.mustChangePassword).toBe(true);

      const me2 = await client.get('/api/auth/me').expect(200);
      expect((me2.body as AuthMeResponse).mustChangePassword).toBe(true);

      const blocked = await client
        .post('/api/auth/select-school', { schoolId: tenant.id })
        .expect(403);
      expect(codeOf(blocked.body)).toBe('PASSWORD_CHANGE_REQUIRED');
      expect(codeOf((await client.get('/api/test-probe/school').expect(403)).body)).toBe(
        'PASSWORD_CHANGE_REQUIRED',
      );

      const changed = await client
        .post('/api/auth/change-password', {
          currentPassword: TEST_PASSWORD,
          newPassword: NEW_PASSWORD,
        })
        .expect(200);
      expect((changed.body as AuthMeResponse).mustChangePassword).toBe(false);

      await client.post('/api/auth/select-school', { schoolId: tenant.id }).expect(200);
      await client.get('/api/test-probe/school').expect(200);
    });

    it('logout مسموح قبل التغيير', async () => {
      const user = await createTestUser({ mustChangePassword: true });
      const client = new TestClient(app);
      await client.loginOk(user);
      await client.post('/api/auth/logout').expect(204);
    });
  });

  describe('select-school والعضويات', () => {
    it('يرفض مدرسة ليس عضواً فيها، أو عضويته فيها معطّلة، أو موقوفة؛ ويقبل النشطة', async () => {
      const { a, b } = await createTenantPair();
      const suspended = await createTestTenant();
      const user = await createTestUser({
        memberships: [
          { tenantId: a.id },
          { tenantId: b.id, status: 'disabled' },
          { tenantId: suspended.id },
        ],
      });
      await setTenantStatus(suspended.id, 'suspended');
      const client = new TestClient(app);
      const { me } = await client.loginOk(user);
      expect(me.schools.map((s) => s.id)).toEqual([a.id]);

      const outsider = await createTestTenant();
      for (const schoolId of [outsider.id, b.id, suspended.id]) {
        const response = await client.post('/api/auth/select-school', { schoolId }).expect(403);
        expect(codeOf(response.body)).toBe('SCHOOL_ACCESS_DENIED');
      }
      await client.post('/api/auth/select-school', { schoolId: 'not-a-uuid' }).expect(400);

      const selected = await client.post('/api/auth/select-school', { schoolId: a.id }).expect(200);
      expect((selected.body as AuthMeResponse).selectedSchoolId).toBe(a.id);
      const events = await auditEventsFor(user.id);
      expect(events.at(-1)).toMatchObject({ event: 'school_selected', selected_tenant_id: a.id });
    });

    it('نقطة أعمال بلا مدرسة مختارة: 403 SCHOOL_NOT_SELECTED', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);
      await client.loginOk(user);
      const response = await client.get('/api/test-probe/school').expect(403);
      expect(codeOf(response.body)).toBe('SCHOOL_NOT_SELECTED');
    });

    it('tenantId من الجلسة فقط: tenantId لمدرسة أخرى في body وquery والترويسات مُهمل', async () => {
      const { a, b } = await createTenantPair();
      const user = await createTestUser({ memberships: [{ tenantId: a.id }] });
      const client = new TestClient(app);
      await client.loginOk(user);
      await client.post('/api/auth/select-school', { schoolId: a.id }).expect(200);

      const read = await client
        .get(`/api/test-probe/school?tenantId=${b.id}&tenant_id=${b.id}`)
        .set('X-Tenant-Id', b.id)
        .expect(200);
      expect(read.body).toEqual({ tenantId: a.id, visible: [a.id] });

      const write = await client
        .post(`/api/test-probe/school?tenantId=${b.id}`, { tenantId: b.id, tenant_id: b.id })
        .set('X-Tenant-Id', b.id)
        .expect(201);
      expect(write.body).toEqual({ tenantId: a.id, visible: [a.id] });
    });

    it('تعطيل العضوية أو إيقاف المدرسة يفقده الوصول في الطلب التالي مباشرة', async () => {
      const { a, b } = await createTenantPair();
      const user = await createTestUser({ memberships: [{ tenantId: a.id }, { tenantId: b.id }] });
      const client = new TestClient(app);
      const { token } = await client.loginOk(user);

      await client.post('/api/auth/select-school', { schoolId: a.id }).expect(200);
      await client.get('/api/test-probe/school').expect(200);
      await setMembershipStatus(a.id, user.id, 'disabled');
      expect(codeOf((await client.get('/api/test-probe/school').expect(403)).body)).toBe(
        'SCHOOL_NOT_SELECTED',
      );
      const me = (await client.get('/api/auth/me').expect(200)).body as AuthMeResponse;
      expect(me.selectedSchoolId).toBeNull();
      expect(me.schools.map((s) => s.id)).toEqual([b.id]);
      expect((await sessionByToken(token))?.selected_tenant_id).toBeNull();

      await client.post('/api/auth/select-school', { schoolId: b.id }).expect(200);
      await setTenantStatus(b.id, 'suspended');
      await client.get('/api/test-probe/school').expect(403);
      expect(((await client.get('/api/auth/me')).body as AuthMeResponse).schools).toEqual([]);
    });

    it('تعطيل المستخدم: 401 في الطلب التالي وتُلغى جلساته', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);
      const { token } = await client.loginOk(user);
      await client.get('/api/auth/me').expect(200);

      await setUserActive(user.id, false);
      await client.get('/api/auth/me').expect(401);
      expect(await sessionByToken(token)).toMatchObject({ revoke_reason: 'user_inactive' });

      // إعادة التفعيل لا تحيي الجلسة الملغاة.
      await setUserActive(user.id, true);
      await client.get('/api/auth/me').expect(401);
    });
  });

  describe('CSRF', () => {
    it('طلب يغيّر حالة بلا الترويسة، أو بـ Origin غريب، أو من موقع آخر: 403', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);
      await client.loginOk(user);

      const noHeader = await client.agent
        .post('/api/auth/logout')
        .set('X-Forwarded-For', client.ip)
        .expect(403);
      expect(codeOf(noHeader.body)).toBe('CSRF_REJECTED');
      await client.post('/api/auth/logout').set('Origin', 'http://evil.test').expect(403);
      await client.post('/api/auth/logout').set('Sec-Fetch-Site', 'cross-site').expect(403);

      // الدخول نفسه محمي (login CSRF).
      await client.agent
        .post('/api/auth/login')
        .set('X-Forwarded-For', client.ip)
        .send({ email: user.email, password: TEST_PASSWORD })
        .expect(403);

      // الأصل الصحيح يمر.
      await client
        .post('/api/auth/logout')
        .set('Origin', 'http://localhost:5173')
        .set('Sec-Fetch-Site', 'same-origin')
        .expect(204);
    });
  });
});
