import type { INestApplication } from '@nestjs/common';
import type { ApiErrorBody, SchoolHoliday, SchoolSettings } from '@school/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../src/database/database.types.js';
import type { TenantDatabase } from '../src/database/tenant-database.js';
import { createTestApp } from './create-test-app.js';
import { createTestUser, type TestClient } from './support/auth.js';
import { createAppKysely, createTenantDatabase } from './support/db.js';
import {
  assignRole,
  createMember,
  schoolAudit,
  schoolClient,
  seedDefaultRoles,
  systemRoleId,
} from './support/rbac.js';
import { createTenantPair } from './support/tenants.js';

const INSUFFICIENT_PRIVILEGE = '42501';

/** إعدادات المدرسة (04، ORG-010): أيام الدوام والعطلات على مستوى المدرسة. */
describe('إعدادات المدرسة: أيام الدوام والعطلات', () => {
  let app: INestApplication;
  let db: Kysely<Database>;
  let tenantDb: TenantDatabase;
  let tenantA: string;
  let tenantB: string;
  let ownerA: TestClient;
  let ownerB: TestClient;
  let ownerAId: string;

  beforeAll(async () => {
    app = await createTestApp();
    db = createAppKysely(1);
    tenantDb = createTenantDatabase(db);
    const { a, b } = await createTenantPair();
    tenantA = a.id;
    tenantB = b.id;
    await seedDefaultRoles(tenantA);
    await seedDefaultRoles(tenantB);
    const ownerUserA = await createMember(tenantA, { isOwner: true });
    ownerAId = ownerUserA.id;
    ownerA = await schoolClient(app, ownerUserA, tenantA);
    ownerB = await schoolClient(app, await createMember(tenantB, { isOwner: true }), tenantB);
  });

  afterAll(async () => {
    await db.destroy();
    await app.close();
  });

  const settingsOf = async (client: TestClient): Promise<SchoolSettings> =>
    (await client.get('/api/school').expect(200)).body as SchoolSettings;

  const codeOf = (body: unknown): string => (body as ApiErrorBody).code;

  describe('GET /api/school', () => {
    it('الاسم والمنطقة الزمنية من المدرسة نفسها، وأيام الدوام الافتراضية الأحد إلى الخميس', async () => {
      expect(await settingsOf(ownerA)).toEqual({
        name: 'مدرسة أ',
        defaultTimezone: 'Asia/Riyadh',
        workDays: [1, 2, 3, 4, 7],
      });
      expect(await settingsOf(ownerB)).toMatchObject({
        name: 'مدرسة ب',
        defaultTimezone: 'Africa/Cairo',
      });
    });
  });

  describe('PUT /api/school/work-days', () => {
    it('يحفظ الأيام مرتبة، ويستبدلها عند التكرار، ويدقق قبل وبعد', async () => {
      const first = await ownerA.put('/api/school/work-days', { workDays: [5, 1, 3] }).expect(200);
      expect((first.body as SchoolSettings).workDays).toEqual([1, 3, 5]);
      await ownerA.put('/api/school/work-days', { workDays: [7, 6] }).expect(200);
      expect((await settingsOf(ownerA)).workDays).toEqual([6, 7]);

      const audit = await schoolAudit(tenantA, 'school.work_days.updated');
      expect(audit).toHaveLength(2);
      expect(audit[0]).toMatchObject({
        actor_user_id: ownerAId,
        entity_type: 'school_work_settings',
        before: { workDays: null },
        after: { workDays: [1, 3, 5] },
      });
      expect(audit[1]).toMatchObject({
        before: { workDays: [1, 3, 5] },
        after: { workDays: [6, 7] },
      });
    });

    it('لا يغيّر مدرسة أخرى', async () => {
      expect((await settingsOf(ownerB)).workDays).toEqual([1, 2, 3, 4, 7]);
    });

    it.each([
      [{ workDays: [] }],
      [{ workDays: [0] }],
      [{ workDays: [8] }],
      [{ workDays: [1, 1] }],
      [{ workDays: [1.5] }],
      [{ workDays: ['1'] }],
      [{ workDays: [1, 2, 3, 4, 5, 6, 7, 1] }],
      [{ workDays: 3 }],
      [{}],
      [{ workDays: [1], tenantId: 'x' }],
    ])('مدخل خاطئ %j يعيد 400', async (body) => {
      const response = await ownerA.put('/api/school/work-days', body).expect(400);
      expect(codeOf(response.body)).toBe('VALIDATION_FAILED');
    });
  });

  describe('العطلات', () => {
    let holiday: SchoolHoliday;

    it('إنشاء، ثم قائمة مرتبة بتاريخ البداية، مع تدقيق', async () => {
      holiday = (
        await ownerA
          .post('/api/school/holidays', {
            name: '  عيد الفطر ',
            startsOn: '2027-03-30',
            endsOn: '2027-04-02',
          })
          .expect(201)
      ).body as SchoolHoliday;
      expect(holiday).toMatchObject({
        name: 'عيد الفطر',
        startsOn: '2027-03-30',
        endsOn: '2027-04-02',
      });
      await ownerA
        .post('/api/school/holidays', {
          name: 'إجازة',
          startsOn: '2027-01-10',
          endsOn: '2027-01-10',
        })
        .expect(201);

      const list = (await ownerA.get('/api/school/holidays').expect(200)).body as SchoolHoliday[];
      expect(list.map((h) => h.startsOn)).toEqual(['2027-01-10', '2027-03-30']);

      const audit = await schoolAudit(tenantA, 'school.holiday.created');
      expect(audit).toHaveLength(2);
      expect(audit[0]).toMatchObject({
        actor_user_id: ownerAId,
        entity_type: 'school_holiday',
        entity_id: holiday.id,
        after: { name: 'عيد الفطر', startsOn: '2027-03-30' },
      });
    });

    it('تعديل بتدقيق قبل وبعد', async () => {
      const response = await ownerA
        .put(`/api/school/holidays/${holiday.id}`, {
          name: 'عيد الفطر المبارك',
          startsOn: '2027-03-29',
          endsOn: '2027-04-03',
        })
        .expect(200);
      expect(response.body).toMatchObject({ id: holiday.id, startsOn: '2027-03-29' });
      const audit = await schoolAudit(tenantA, 'school.holiday.updated');
      expect(audit.at(-1)).toMatchObject({
        entity_id: holiday.id,
        before: { name: 'عيد الفطر', startsOn: '2027-03-30' },
        after: { name: 'عيد الفطر المبارك', startsOn: '2027-03-29' },
      });
    });

    it.each([
      [{ name: '', startsOn: '2027-01-01', endsOn: '2027-01-02' }],
      [{ name: 'x'.repeat(101), startsOn: '2027-01-01', endsOn: '2027-01-02' }],
      [{ name: 'x', startsOn: '2027-02-30', endsOn: '2027-03-01' }],
      [{ name: 'x', startsOn: '01/02/2027', endsOn: '2027-03-01' }],
      [{ name: 'x', startsOn: '2027-03-05', endsOn: '2027-03-01' }],
      [{ name: 'x', startsOn: '2027-03-05' }],
      [{ name: 'x', startsOn: '2027-03-01', endsOn: '2027-03-02', tenantId: 'y' }],
    ])('مدخل خاطئ %j يعيد 400', async (body) => {
      const response = await ownerA.post('/api/school/holidays', body).expect(400);
      expect(codeOf(response.body)).toBe('VALIDATION_FAILED');
    });

    it('معرّف غير صالح 400، وغير موجود 404 HOLIDAY_NOT_FOUND', async () => {
      const valid = { name: 'x', startsOn: '2027-01-01', endsOn: '2027-01-02' };
      await ownerA.put('/api/school/holidays/not-a-uuid', valid).expect(400);
      const missing = '00000000-0000-4000-8000-000000000000';
      expect(
        codeOf((await ownerA.put(`/api/school/holidays/${missing}`, valid).expect(404)).body),
      ).toBe('HOLIDAY_NOT_FOUND');
      await ownerA.delete(`/api/school/holidays/${missing}`).expect(404);
    });

    it('الحذف جائز (إعدادات لا مال) ويحفظ ما حُذف في التدقيق', async () => {
      await ownerA.delete(`/api/school/holidays/${holiday.id}`).expect(204);
      const list = (await ownerA.get('/api/school/holidays').expect(200)).body as SchoolHoliday[];
      expect(list.map((h) => h.id)).not.toContain(holiday.id);
      const audit = await schoolAudit(tenantA, 'school.holiday.deleted');
      expect(audit.at(-1)).toMatchObject({
        entity_id: holiday.id,
        before: { name: 'عيد الفطر المبارك' },
        after: null,
      });
    });
  });

  describe('العزل بين مدرستين', () => {
    let holidayOfB: SchoolHoliday;

    beforeAll(async () => {
      holidayOfB = (
        await ownerB
          .post('/api/school/holidays', {
            name: 'عطلة ب',
            startsOn: '2027-05-01',
            endsOn: '2027-05-02',
          })
          .expect(201)
      ).body as SchoolHoliday;
    });

    it('A لا يرى عطلة B ولا يعدّلها ولا يحذفها (404)', async () => {
      const list = (await ownerA.get('/api/school/holidays').expect(200)).body as SchoolHoliday[];
      expect(list.map((h) => h.id)).not.toContain(holidayOfB.id);
      const body = { name: 'اختراق', startsOn: '2027-05-01', endsOn: '2027-05-02' };
      await ownerA.put(`/api/school/holidays/${holidayOfB.id}`, body).expect(404);
      await ownerA.delete(`/api/school/holidays/${holidayOfB.id}`).expect(404);
      const stillThere = (await ownerB.get('/api/school/holidays').expect(200))
        .body as SchoolHoliday[];
      expect(stillThere.find((h) => h.id === holidayOfB.id)?.name).toBe('عطلة ب');
    });

    it('في القاعدة: إدراج بـ tenant_id = B في سياق A يُرفض (42501) على الجدولين', async () => {
      await expect(
        tenantDb.withTenant(tenantA, (trx) =>
          trx
            .insertInto('school_holidays')
            .values({
              tenant_id: tenantB,
              name: 'x',
              starts_on: '2027-01-01',
              ends_on: '2027-01-01',
            })
            .execute(),
        ),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      await expect(
        tenantDb.withTenant(tenantA, (trx) =>
          trx
            .insertInto('school_work_settings')
            .values({ tenant_id: tenantB, work_days: [1] })
            .execute(),
        ),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    });
  });

  describe('الصلاحيات', () => {
    it('settings.read: يقرأ ولا يكتب (403)', async () => {
      const reader = await schoolClient(
        app,
        await createMember(tenantA, { permissions: ['settings.read'] }),
        tenantA,
      );
      await reader.get('/api/school').expect(200);
      await reader.get('/api/school/holidays').expect(200);
      await reader.put('/api/school/work-days', { workDays: [1] }).expect(403);
      await reader
        .post('/api/school/holidays', { name: 'x', startsOn: '2027-01-01', endsOn: '2027-01-01' })
        .expect(403);
    });

    it('الأدوار الافتراضية: المدير العام يدير، ومدير الفرع يقرأ فقط', async () => {
      const gm = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      await assignRole(tenantA, gm.id, await systemRoleId(tenantA, 'general_manager'));
      const bm = await createTestUser({ memberships: [{ tenantId: tenantA }] });
      await assignRole(tenantA, bm.id, await systemRoleId(tenantA, 'branch_manager'));

      const manager = await schoolClient(app, gm, tenantA);
      await manager.put('/api/school/work-days', { workDays: [1, 2] }).expect(200);
      const branchManager = await schoolClient(app, bm, tenantA);
      await branchManager.get('/api/school').expect(200);
      await branchManager.put('/api/school/work-days', { workDays: [1] }).expect(403);
    });
  });
});
