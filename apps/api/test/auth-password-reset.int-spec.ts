import type { INestApplication } from '@nestjs/common';
import { createTestApp } from './create-test-app.js';
import { createTestUser, TestClient, uniqueEmail } from './support/auth.js';
import { asOwner } from './support/db.js';
import { createTenantPair, createTestTenant } from './support/tenants.js';

interface ResetRow {
  status: string;
  routed_to: string;
  target_tenant_id: string | null;
  days: number;
}

async function resetRequestsOf(userId: string): Promise<ResetRow[]> {
  return asOwner(async (client) => {
    const { rows } = await client.query<ResetRow>(
      `SELECT status, routed_to, target_tenant_id,
              round(extract(epoch FROM expires_at - requested_at) / 86400)::int AS days
       FROM password_reset_requests WHERE user_id = $1 ORDER BY requested_at, id`,
      [userId],
    );
    return rows;
  });
}

describe('POST /api/auth/password-reset-requests (AUTH-003/004)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  const requestReset = (email: string, client = new TestClient(app)) =>
    client.post('/api/auth/password-reset-requests', { email });

  it('الرد متطابق (الحالة والجسم) لبريد موجود وغير موجود، ولا cookie', async () => {
    const tenant = await createTestTenant();
    const user = await createTestUser({ memberships: [{ tenantId: tenant.id }] });

    const existing = await requestReset(user.email);
    const missing = await requestReset(uniqueEmail('ghost'));

    expect(existing.status).toBe(202);
    expect(missing.status).toBe(202);
    expect(existing.body).toEqual({ status: 'accepted' });
    expect(missing.body).toEqual(existing.body);
    expect(existing.headers['set-cookie']).toBeUndefined();
    expect(await resetRequestsOf(user.id)).toHaveLength(1);
  });

  it('لا تتضاعف الطلبات المفتوحة للمستخدم نفسه، وصلاحية الطلب 7 أيام', async () => {
    const tenant = await createTestTenant();
    const user = await createTestUser({ memberships: [{ tenantId: tenant.id }] });

    await requestReset(user.email).expect(202);
    await requestReset(user.email).expect(202);
    await requestReset(user.email.toUpperCase()).expect(202);

    const rows = await resetRequestsOf(user.id);
    expect(rows).toEqual([
      { status: 'open', routed_to: 'school', target_tenant_id: tenant.id, days: 7 },
    ]);
  });

  it('الطلب المفتوح المنتهي يصبح expired ويُنشأ طلب جديد', async () => {
    const tenant = await createTestTenant();
    const user = await createTestUser({ memberships: [{ tenantId: tenant.id }] });
    await requestReset(user.email).expect(202);
    await asOwner((c) =>
      c.query(`UPDATE password_reset_requests SET expires_at = requested_at WHERE user_id = $1`, [
        user.id,
      ]),
    );

    await requestReset(user.email).expect(202);
    expect((await resetRequestsOf(user.id)).map((r) => r.status)).toEqual(['expired', 'open']);
  });

  describe('التوجيه (قرار مالك المنتج: يمنع التصعيد بين المدارس)', () => {
    it('موظف بعضوية نشطة واحدة → المدرسة، مع target_tenant_id', async () => {
      const tenant = await createTestTenant();
      const user = await createTestUser({ memberships: [{ tenantId: tenant.id }] });
      await requestReset(user.email).expect(202);
      expect(await resetRequestsOf(user.id)).toMatchObject([
        { routed_to: 'school', target_tenant_id: tenant.id },
      ]);
    });

    it('موظف بعضويتين نشطتين → المنصة', async () => {
      const { a, b } = await createTenantPair();
      const user = await createTestUser({ memberships: [{ tenantId: a.id }, { tenantId: b.id }] });
      await requestReset(user.email).expect(202);
      expect(await resetRequestsOf(user.id)).toMatchObject([
        { routed_to: 'platform', target_tenant_id: null },
      ]);
    });

    it('عضوية نشطة في مدرسة وأخرى معطّلة → المنصة (قد يُعاد تفعيلها)', async () => {
      const { a, b } = await createTenantPair();
      const user = await createTestUser({
        memberships: [{ tenantId: a.id }, { tenantId: b.id, status: 'disabled' }],
      });
      await requestReset(user.email).expect(202);
      expect(await resetRequestsOf(user.id)).toMatchObject([
        { routed_to: 'platform', target_tenant_id: null },
      ]);
    });

    it('مالك مدرسة → المنصة (AUTH-003b)', async () => {
      const tenant = await createTestTenant();
      const user = await createTestUser({ memberships: [{ tenantId: tenant.id, isOwner: true }] });
      await requestReset(user.email).expect(202);
      expect(await resetRequestsOf(user.id)).toMatchObject([
        { routed_to: 'platform', target_tenant_id: null },
      ]);
    });

    it('مدير منصة → المنصة', async () => {
      const user = await createTestUser({ isPlatformAdmin: true });
      await requestReset(user.email).expect(202);
      expect(await resetRequestsOf(user.id)).toMatchObject([
        { routed_to: 'platform', target_tenant_id: null },
      ]);
    });

    it('بلا عضويات نشطة، أو مستخدم معطّل → لا طلب، والرد نفسه', async () => {
      const tenant = await createTestTenant();
      const orphan = await createTestUser({
        memberships: [{ tenantId: tenant.id, status: 'disabled' }],
      });
      const inactive = await createTestUser({
        isActive: false,
        memberships: [{ tenantId: tenant.id }],
      });
      await requestReset(orphan.email).expect(202);
      await requestReset(inactive.email).expect(202);
      expect(await resetRequestsOf(orphan.id)).toEqual([]);
      expect(await resetRequestsOf(inactive.id)).toEqual([]);
    });
  });

  it('حد المعدل: 3 في الساعة للبريد (AUTH-004)', async () => {
    const email = uniqueEmail('limited');
    for (let i = 0; i < 3; i += 1) await requestReset(email).expect(202);
    const limited = await requestReset(email).expect(429);
    expect(limited.body).toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('حد المعدل: 20 في الساعة لكل IP (موظفو المدرسة خلف IP واحد)', async () => {
    const sameIp = new TestClient(app);
    for (let i = 0; i < 20; i += 1) await requestReset(uniqueEmail('ip'), sameIp).expect(202);
    const limited = await requestReset(uniqueEmail('ip'), sameIp).expect(429);
    expect(limited.body).toMatchObject({ code: 'RATE_LIMITED' });
  });
});
