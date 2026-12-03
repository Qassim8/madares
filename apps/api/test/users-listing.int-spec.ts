import type { INestApplication } from '@nestjs/common';
import type { ApiErrorBody, SchoolMembersPage } from '@school/shared';
import { createTestApp } from './create-test-app.js';
import { createTestUser, type TestClient } from './support/auth.js';
import { createMember, schoolClient, seedDefaultRoles } from './support/rbac.js';
import { createTenantPair } from './support/tenants.js';

/** GET /api/users: ترقيم وبحث وترتيب من الخادم، وتحقق صارم من الاستعلام (DataTable في 04). */
describe('قائمة المستخدمين: ترقيم وبحث وترتيب', () => {
  let app: INestApplication;
  let owner: TestClient;
  let tenantA: string;
  let tenantB: string;
  const names = ['ياسر', 'آمنة', 'خالد', 'سلمى', 'بشير'];

  beforeAll(async () => {
    app = await createTestApp();
    const pair = await createTenantPair();
    tenantA = pair.a.id;
    tenantB = pair.b.id;
    await seedDefaultRoles(tenantA);
    await seedDefaultRoles(tenantB);
    for (const fullName of names) await createMember(tenantA, { fullName });
    // عضو في B باسم مشابه: لا يظهر في بحث A.
    await createMember(tenantB, { fullName: 'ياسر مدرسة ب' });
    owner = await schoolClient(app, await createMember(tenantA, { isOwner: true }), tenantA);
  });

  afterAll(async () => {
    await app.close();
  });

  const page = async (query: string): Promise<SchoolMembersPage> =>
    (await owner.get(`/api/users${query}`).expect(200)).body as SchoolMembersPage;

  it('الافتراضي: الصفحة 1 بحجم 25 مرتبة بالاسم تصاعدياً', async () => {
    const result = await page('');
    expect(result).toMatchObject({ page: 1, pageSize: 25, total: names.length + 1 });
    const listed = result.items.map((m) => m.fullName);
    expect(listed).toEqual([...listed].sort((a, b) => a.localeCompare(b, 'ar')));
  });

  it('الترقيم والإجمالي ثابتان عبر الصفحات بلا تكرار', async () => {
    const first = await page('?pageSize=2&page=1');
    const second = await page('?pageSize=2&page=2');
    const third = await page('?pageSize=2&page=3');
    expect(first.total).toBe(names.length + 1);
    const ids = [...first.items, ...second.items, ...third.items].map((m) => m.userId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(names.length + 1);
    expect((await page('?pageSize=2&page=9')).items).toEqual([]);
  });

  it('البحث بالاسم، ويبقى داخل المدرسة المختارة', async () => {
    const result = await page(`?q=${encodeURIComponent(' ياسر ')}`);
    expect(result.items.map((m) => m.fullName)).toEqual(['ياسر']);
    expect(result.total).toBe(1);
  });

  it('الترتيب التنازلي', async () => {
    const asc = (await page('?sort=name&order=asc')).items.map((m) => m.userId);
    const desc = (await page('?sort=name&order=desc')).items.map((m) => m.userId);
    expect(desc).toEqual([...asc].reverse());
  });

  it.each([
    ['page=0'],
    ['page=-3'],
    ['page=1.5'],
    ['page=abc'],
    ['pageSize=0'],
    ['pageSize=101'],
    [`q=${'x'.repeat(101)}`],
    ['sort=password_hash'],
    ['sort=name:asc'],
    ['order=sideways'],
    ['tenantId=x'],
  ])('مدخل خاطئ (%s) يعيد 400 VALIDATION_FAILED', async (query) => {
    const response = await owner.get(`/api/users?${query}`).expect(400);
    expect((response.body as ApiErrorBody).code).toBe('VALIDATION_FAILED');
  });

  it('بلا users.read: 403 حتى مع استعلام صحيح', async () => {
    const user = await createTestUser({ memberships: [{ tenantId: tenantA }] });
    const client = await schoolClient(app, user, tenantA);
    await client.get('/api/users?page=1').expect(403);
  });
});
