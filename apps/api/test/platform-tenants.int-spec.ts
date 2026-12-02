import { Test, type TestingModule } from '@nestjs/testing';
import { sql } from 'kysely';
import { ConfigModule } from '../src/config/config.module.js';
import { createPlatformDb, PLATFORM_POOL_MAX } from '../src/platform/platform-db.js';
import { PlatformModule } from '../src/platform/platform.module.js';
import { PlatformTenantsService } from '../src/platform/platform-tenants.service.js';
import { asApp, asPlatform, testDatabaseUrls } from './support/db.js';
import {
  createIsolationTables,
  dropIsolationTables,
  ISOLATION_ITEMS,
} from './support/isolation-tables.js';
import { createTestTenant, uniqueSlug } from './support/tenants.js';

const INSUFFICIENT_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';

describe('عمليات المنصة على المدارس (دور school_platform)', () => {
  let moduleRef: TestingModule;
  let service: PlatformTenantsService;

  beforeAll(async () => {
    await createIsolationTables();
    // عبر حقن Nest الحقيقي (PlatformModule + الإعدادات)، كما سيستعمله مسار مدير المنصة.
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, PlatformModule],
    }).compile();
    await moduleRef.init();
    service = moduleRef.get(PlatformTenantsService);
  });

  afterAll(async () => {
    await moduleRef.close();
    await dropIsolationTables();
  });

  it('تنشئ مدرسة بالقيم الافتراضية وتجدها بالـ slug', async () => {
    const slug = uniqueSlug('platform');
    const created = await service.createTenant({
      name: 'مدرسة المنصة',
      slug,
      defaultTimezone: 'Asia/Riyadh',
    });

    expect(created).toMatchObject({
      name: 'مدرسة المنصة',
      slug,
      status: 'active',
      default_timezone: 'Asia/Riyadh',
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.created_at).toBeInstanceOf(Date);
    expect(await service.findBySlug(slug)).toEqual(created);
  });

  it('ترى كل المدارس (عابرة للمدارس) دون سياق مدرسة', async () => {
    const first = await createTestTenant();
    const second = await createTestTenant();

    const ids = await asPlatform(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        'SELECT id FROM tenants WHERE id = ANY($1::uuid[])',
        [[first.id, second.id]],
      );
      return rows.map((row) => row.id).sort();
    });
    expect(ids).toEqual([first.id, second.id].sort());
  });

  it('الـ slug فريد', async () => {
    const slug = uniqueSlug('dup');
    await service.createTenant({ name: 'أولى', slug, defaultTimezone: 'Africa/Cairo' });

    await expect(
      service.createTenant({ name: 'ثانية', slug, defaultTimezone: 'Africa/Cairo' }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it.each([
    ['قصير جداً', 'ab'],
    ['طويل جداً (51)', 'a'.repeat(51)],
    ['أحرف كبيرة', 'School-A'],
    ['شرطتان متتاليتان', 'school--a'],
    ['يبدأ بشرطة', '-school'],
    ['ينتهي بشرطة', 'school-'],
    ['مسافة', 'school a'],
    ['أحرف عربية', 'مدرسة'],
  ])('ترفض slug غير صالح: %s', async (_label, slug) => {
    await expect(
      service.createTenant({ name: 'اختبار', slug, defaultTimezone: 'Asia/Riyadh' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION, constraint: 'tenants_slug_format' });
  });

  it('تقبل slug بطول 3 و50 حرفاً', async () => {
    // داخل معاملة يُتراجع عنها: قيم ثابتة دون تعارض مع تشغيلات سابقة على القاعدة نفسها.
    await asPlatform(async (client) => {
      await client.query('BEGIN');
      try {
        const { rows } = await client.query<{ slug: string }>(
          `INSERT INTO tenants (name, slug, default_timezone)
           VALUES ('قصير', 'a1b', 'Asia/Riyadh'), ('طويل', $1, 'Asia/Riyadh')
           RETURNING slug`,
          [`school-${'x'.repeat(43)}`],
        );
        expect(rows.map((row) => row.slug.length)).toEqual([3, 50]);
      } finally {
        await client.query('ROLLBACK');
      }
    });
  });

  it('ترفض منطقة زمنية غير معروفة، واسماً فارغاً', async () => {
    await expect(
      service.createTenant({
        name: 'اختبار',
        slug: uniqueSlug('tz'),
        defaultTimezone: 'Mars/Base',
      }),
    ).rejects.toMatchObject({
      code: CHECK_VIOLATION,
      constraint: 'tenants_default_timezone_check',
    });
    await expect(
      service.createTenant({ name: '  ', slug: uniqueSlug('nm'), defaultTimezone: 'Asia/Riyadh' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION, constraint: 'tenants_name_not_blank' });
  });

  it('تعدّل الحالة ويُحدَّث updated_at، ولا تعدّل الـ slug ولا تحذف', async () => {
    const tenant = await createTestTenant();

    await asPlatform(async (client) => {
      const { rows } = await client.query<{ status: string; changed: boolean }>(
        `UPDATE tenants SET status = 'suspended' WHERE id = $1
         RETURNING status, updated_at > created_at AS changed`,
        [tenant.id],
      );
      expect(rows[0]).toEqual({ status: 'suspended', changed: true });

      await expect(
        client.query(`UPDATE tenants SET slug = 'changed-slug' WHERE id = $1`, [tenant.id]),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      await expect(
        client.query('DELETE FROM tenants WHERE id = $1', [tenant.id]),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    });
  });

  it('لا يقرأ دور المنصة أي جدول تابع لمدرسة', async () => {
    await asPlatform(async (client) => {
      await expect(client.query(`SELECT * FROM ${ISOLATION_ITEMS}`)).rejects.toMatchObject({
        code: INSUFFICIENT_PRIVILEGE,
      });
    });
  });

  it('school_app لا يستطيع إنشاء مدرسة ولا تعديلها، حتى داخل سياق مدرسته', async () => {
    const tenant = await createTestTenant();

    await asApp(async (client) => {
      await expect(
        client.query(
          `INSERT INTO tenants (name, slug, default_timezone) VALUES ('مخترقة', $1, 'Asia/Riyadh')`,
          [uniqueSlug('app')],
        ),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });

      await client.query('BEGIN');
      try {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant.id]);
        await expect(
          client.query(`UPDATE tenants SET status = 'suspended' WHERE id = $1`, [tenant.id]),
        ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      } finally {
        await client.query('ROLLBACK');
      }
    });
  });

  it(`مجمّع المنصة لا يفتح أكثر من ${PLATFORM_POOL_MAX} اتصالات`, async () => {
    expect(PLATFORM_POOL_MAX).toBe(2);
    const platformDb = createPlatformDb(testDatabaseUrls().platform);
    try {
      // ستة استعلامات متزامنة: المجمّع يصفّها على اتصالين فقط.
      const results = await Promise.all(
        Array.from({ length: 6 }, () =>
          sql<{ pid: number }>`select pg_backend_pid() as pid, pg_sleep(0.1)`.execute(platformDb),
        ),
      );
      const pids = new Set(results.map((result) => result.rows[0]?.pid));
      expect(pids.size).toBe(PLATFORM_POOL_MAX);
    } finally {
      await platformDb.destroy();
    }
  });
});
