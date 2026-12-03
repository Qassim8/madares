import type { INestApplication } from '@nestjs/common';
import type { ApiErrorBody, AuthMeResponse } from '@school/shared';
import { createTestApp } from './create-test-app.js';
import {
  auditEventsFor,
  createTestUser,
  sessionByToken,
  setUserActive,
  TestClient,
  TEST_PASSWORD,
  uniqueEmail,
  updateSessionByToken,
} from './support/auth.js';
import { asOwner } from './support/db.js';
import { createTestTenant } from './support/tenants.js';

/** جسم الخطأ دون requestId (يختلف في كل طلب بطبيعته). */
function comparable(body: unknown): Omit<ApiErrorBody, 'requestId'> {
  const rest: Partial<ApiErrorBody> = { ...(body as ApiErrorBody) };
  delete rest.requestId;
  return rest as Omit<ApiErrorBody, 'requestId'>;
}

describe('POST /api/auth/login', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('دخول ناجح: cookie جلسة HttpOnly وSameSite=Strict وPath=/api، وجسم /me بلا رمز', async () => {
    const tenant = await createTestTenant({ name: 'مدرسة الدخول' });
    const user = await createTestUser({
      email: uniqueEmail('mixed.case'),
      memberships: [{ tenantId: tenant.id }],
    });
    const client = new TestClient(app);

    // البريد بحالة أحرف مختلفة ومسافات: يُطبَّع قبل البحث.
    const response = await client
      .login(`  ${user.email.toUpperCase()} `, TEST_PASSWORD)
      .expect(200);

    const cookie = (response.headers['set-cookie'] as unknown as string[])[0] ?? '';
    expect(cookie).toMatch(/^sid=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/api');
    expect(cookie).not.toContain('Secure'); // Secure في الإنتاج فقط
    expect(cookie).not.toMatch(/Max-Age|Expires/i); // cookie جلسة متصفح

    const me = response.body as AuthMeResponse;
    expect(me).toEqual({
      user: { id: user.id, email: user.email, fullName: 'مستخدم اختبار', isPlatformAdmin: false },
      mustChangePassword: false,
      schools: [{ id: tenant.id, name: 'مدرسة الدخول', isOwner: false }],
      selectedSchoolId: null,
      permissions: [],
    });
    expect(JSON.stringify(me)).not.toContain(cookie.slice(4, 47));

    await client.get('/api/auth/me').expect(200);
    const events = await auditEventsFor(user.id);
    expect(events.map((e) => e.event)).toEqual(['login_succeeded']);
    expect(events[0]?.session_id).toEqual(expect.any(String));
  });

  describe('كل حالات الفشل: الرد نفسه حرفياً (عدا requestId)', () => {
    it('بريد غير موجود، كلمة خاطئة، حساب معطّل، مقفل، كلمة مؤقتة منتهية', async () => {
      const wrong = await createTestUser();
      const inactive = await createTestUser({ isActive: false });
      const locked = await createTestUser();
      await asOwner((c) =>
        c.query(`UPDATE users SET locked_until = now() + interval '10 minutes' WHERE id = $1`, [
          locked.id,
        ]),
      );
      const expiredTemp = await createTestUser({ mustChangePassword: true, tempPasswordHours: -1 });

      const attempts = [
        { email: uniqueEmail('nobody'), password: TEST_PASSWORD },
        { email: wrong.email, password: 'Wrong-Passw0rd!' },
        { email: inactive.email, password: TEST_PASSWORD },
        { email: locked.email, password: TEST_PASSWORD },
        { email: expiredTemp.email, password: TEST_PASSWORD },
      ];

      const responses = [];
      for (const attempt of attempts) {
        responses.push(await new TestClient(app).login(attempt.email, attempt.password));
      }

      for (const response of responses) {
        expect(response.status).toBe(401);
        expect(response.headers['set-cookie']).toBeUndefined();
      }
      const bodies = responses.map((r) => comparable(r.body));
      expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
      expect(bodies[0]).toEqual({
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });

      // السبب في التدقيق فقط.
      const reasons = async (id: string) =>
        (await auditEventsFor(id)).map((e) => [e.event, e.details['reason']]);
      expect(await reasons(wrong.id)).toEqual([['login_failed', 'wrong_password']]);
      expect(await reasons(inactive.id)).toEqual([['login_failed', 'inactive']]);
      expect(await reasons(locked.id)).toEqual([['login_failed', 'locked']]);
      expect(await reasons(expiredTemp.id)).toEqual([['login_failed', 'temp_password_expired']]);
    });

    it('مدخلات غير صالحة: 400 VALIDATION_FAILED دون إعادة كلمة المرور في الرد', async () => {
      const response = await new TestClient(app)
        .post('/api/auth/login', { email: 'not-an-email', password: 'Secret-Value-99!' })
        .expect(400);
      expect((response.body as ApiErrorBody).code).toBe('VALIDATION_FAILED');
      expect(JSON.stringify(response.body)).not.toContain('Secret-Value-99!');
    });
  });

  describe('القفل المؤقت (AUTH-005)', () => {
    it('يُقفل بعد 5 محاولات خاطئة، ويرفض حتى الكلمة الصحيحة، ثم يُفتح بانتهاء المدة', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);

      for (let i = 0; i < 5; i += 1) {
        await client.login(user.email, 'Wrong-Passw0rd!').expect(401);
      }
      const lock = await asOwner(async (c) => {
        const { rows } = await c.query<{ locked: boolean; count: number }>(
          `SELECT locked_until > now() AS locked, failed_login_count AS count FROM users WHERE id = $1`,
          [user.id],
        );
        return rows[0];
      });
      expect(lock).toEqual({ locked: true, count: 0 });

      // الكلمة الصحيحة أثناء القفل: الرد الموحد نفسه.
      const during = await client.login(user.email, TEST_PASSWORD).expect(401);
      expect((during.body as ApiErrorBody).code).toBe('INVALID_CREDENTIALS');

      const events = await auditEventsFor(user.id);
      expect(events.at(4)?.details).toMatchObject({ reason: 'wrong_password', locked: true });
      expect(events.at(5)?.details).toMatchObject({ reason: 'locked' });

      // انتهاء القفل.
      await asOwner((c) =>
        c.query(`UPDATE users SET locked_until = now() - interval '1 second' WHERE id = $1`, [
          user.id,
        ]),
      );
      await client.login(user.email, TEST_PASSWORD).expect(200);
    });

    it('الدخول الناجح يصفّر عداد المحاولات الخاطئة', async () => {
      const user = await createTestUser();
      const client = new TestClient(app);
      for (let i = 0; i < 4; i += 1) await client.login(user.email, 'Wrong-Passw0rd!').expect(401);
      await client.login(user.email, TEST_PASSWORD).expect(200);
      for (let i = 0; i < 4; i += 1) await client.login(user.email, 'Wrong-Passw0rd!').expect(401);
      await client.login(user.email, TEST_PASSWORD).expect(200);
    });
  });

  it('مستخدم معطّل بعد إعادة تفعيله يدخل من جديد', async () => {
    const user = await createTestUser({ isActive: false });
    await new TestClient(app).login(user.email, TEST_PASSWORD).expect(401);
    await setUserActive(user.id, true);
    await new TestClient(app).login(user.email, TEST_PASSWORD).expect(200);
  });
});

describe('الدخول فوق جلسة قائمة: الجلسة السابقة تُلغى (superseded)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('دخول ناجح بـ cookie جلسة صالحة يلغيها، والقديمة لا تعمل، ويُسجل معرّفها', async () => {
    const user = await createTestUser({});
    const client = new TestClient(app);
    const first = await client.loginOk(user);
    const second = await client.loginOk(user);

    expect(second.token).not.toBe(first.token);
    expect(await sessionByToken(first.token)).toMatchObject({ revoke_reason: 'superseded' });
    expect(await sessionByToken(second.token)).toMatchObject({ revoked_at: null });

    await new TestClient(app).agent
      .get('/api/auth/me')
      .set('Cookie', `sid=${first.token}`)
      .expect(401);
    await client.get('/api/auth/me').expect(200);

    const succeeded = (await auditEventsFor(user.id)).filter((e) => e.event === 'login_succeeded');
    expect(succeeded).toHaveLength(2);
    expect(succeeded[0]?.details).toEqual({});
    expect(succeeded[1]?.details).toHaveProperty('supersededSessionId');
  });

  it('cookie مستخدم آخر: تُلغى جلسته أيضاً (المتصفح يستبدل الـ cookie)', async () => {
    const userA = await createTestUser({});
    const userB = await createTestUser({});
    const client = new TestClient(app);
    const a = await client.loginOk(userA);
    const b = await client.loginOk(userB);
    expect(await sessionByToken(a.token)).toMatchObject({ revoke_reason: 'superseded' });
    expect(await sessionByToken(b.token)).toMatchObject({ revoked_at: null });
  });

  it('دخول فاشل لا يمسّ الجلسة القائمة', async () => {
    const user = await createTestUser({});
    const client = new TestClient(app);
    const { token } = await client.loginOk(user);
    await client.login(user.email, 'Wrong-Passw0rd!').expect(401);
    expect(await sessionByToken(token)).toMatchObject({ revoked_at: null });
    await client.get('/api/auth/me').expect(200);
  });

  it('دخول من متصفح آخر (بلا cookie) لا يلغي جلسة المتصفح الأول', async () => {
    const user = await createTestUser({});
    const first = await new TestClient(app).loginOk(user);
    await new TestClient(app).loginOk(user);
    expect(await sessionByToken(first.token)).toMatchObject({ revoked_at: null });
  });

  it('جلسة منتهية في الـ cookie لا تُعلَّم superseded (تبقى لسبب expired)', async () => {
    const user = await createTestUser({});
    const client = new TestClient(app);
    const { token } = await client.loginOk(user);
    await updateSessionByToken(token, `last_seen_at = now() - interval '2 hours'`);
    await client.loginOk(user);
    expect(await sessionByToken(token)).toMatchObject({ revoked_at: null, revoke_reason: null });
  });
});

describe('حد معدل الدخول (AUTH-005)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp({ LOGIN_RATE_LIMIT_PER_EMAIL: '3', LOGIN_RATE_LIMIT_PER_IP: '5' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('حسب البريد: المحاولة الرابعة 429 حتى من IP مختلف وبكلمة صحيحة', async () => {
    const user = await createTestUser();
    for (let i = 0; i < 3; i += 1) {
      await new TestClient(app).login(user.email, 'Wrong-Passw0rd!').expect(401);
    }
    const limited = await new TestClient(app).login(user.email, TEST_PASSWORD).expect(429);
    expect((limited.body as ApiErrorBody).code).toBe('RATE_LIMITED');
  });

  it('حسب IP: السادسة 429 حتى لبريد جديد، وIP آخر لا يتأثر', async () => {
    const client = new TestClient(app);
    for (let i = 0; i < 5; i += 1) {
      await client.login(uniqueEmail('spray'), 'Wrong-Passw0rd!').expect(401);
    }
    await client.login(uniqueEmail('spray'), 'Wrong-Passw0rd!').expect(429);

    const user = await createTestUser();
    await new TestClient(app).login(user.email, TEST_PASSWORD).expect(200);
  });

  it('عدادات المعدل لا تخزن البريد ولا IP نصاً', async () => {
    const client = new TestClient(app);
    const email = uniqueEmail('hashed');
    await client.login(email, 'Wrong-Passw0rd!').expect(401);
    const leaked = await asOwner(async (c) => {
      const { rows } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM auth_rate_limits WHERE bucket LIKE '%' || $1 || '%' OR bucket LIKE '%' || $2 || '%'`,
        [email, client.ip],
      );
      return rows[0]?.n;
    });
    expect(leaked).toBe(0);
  });
});
