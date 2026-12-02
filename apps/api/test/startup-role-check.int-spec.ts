import type { INestApplication } from '@nestjs/common';
import { inspectConnectionRole, UnsafeDatabaseRoleError } from '../src/database/role-safety.js';
import { createKysely } from '../src/database/create-pool.js';
import type { Database } from '../src/database/database.types.js';
import { createTestApp } from './create-test-app.js';
import { createTenantDatabase, testDatabaseUrls } from './support/db.js';

/**
 * فحص الإقلاع يحمي الإنتاج حيث لا تعمل الاختبارات: إن ضُبط DATABASE_URL أو PLATFORM_DATABASE_URL أو AUTH_DATABASE_URL
 * على دور superuser أو يتجاوز RLS أو يملك الجداول، يرفض التطبيق البدء.
 */
describe('فحص دور الاتصال عند الإقلاع', () => {
  it('يرفض الإقلاع إن كان DATABASE_URL بدور المالك (school_owner)', async () => {
    const boot = createTestApp({ DATABASE_URL: testDatabaseUrls().owner });

    await expect(boot).rejects.toBeInstanceOf(UnsafeDatabaseRoleError);
    await expect(boot).rejects.toMatchObject({
      connection: 'DATABASE_URL',
      roleName: 'school_owner',
    });
    await expect(boot).rejects.toThrow(/يملك جداول في public.*tenants/);
  });

  it('يرفض الإقلاع إن كان PLATFORM_DATABASE_URL بدور المالك', async () => {
    await expect(
      createTestApp({ PLATFORM_DATABASE_URL: testDatabaseUrls().owner }),
    ).rejects.toMatchObject({ connection: 'PLATFORM_DATABASE_URL', roleName: 'school_owner' });
  });

  it('يرفض الإقلاع إن كان AUTH_DATABASE_URL بدور المالك', async () => {
    await expect(
      createTestApp({ AUTH_DATABASE_URL: testDatabaseUrls().owner }),
    ).rejects.toMatchObject({ connection: 'AUTH_DATABASE_URL', roleName: 'school_owner' });
  });

  it('يقلع بالأدوار الصحيحة', async () => {
    let app: INestApplication | undefined;
    try {
      app = await createTestApp();
      expect(app).toBeDefined();
    } finally {
      await app?.close();
    }
  });

  it('أدوار التشغيل سليمة، ودور المالك يُكشف', async () => {
    const urls = testDatabaseUrls();
    const inspectWith = async (url: string) => {
      const db = createKysely<Database>({ connectionString: url, max: 1, name: 'test-inspect' });
      try {
        return await inspectConnectionRole(db);
      } finally {
        await db.destroy();
      }
    };

    expect(await inspectWith(urls.app)).toEqual({
      roleName: 'school_app',
      isSuperuser: false,
      bypassesRls: false,
      ownedTables: [],
    });
    expect(await inspectWith(urls.platform)).toMatchObject({
      roleName: 'school_platform',
      ownedTables: [],
    });
    expect(await inspectWith(urls.auth)).toEqual({
      roleName: 'school_auth',
      isSuperuser: false,
      bypassesRls: false,
      ownedTables: [],
    });
    expect((await inspectWith(urls.owner)).ownedTables).toEqual(
      expect.arrayContaining(['schema_migrations', 'tenants']),
    );
  });

  it('حتى لو تخطّى أحد الإقلاع: withTenant باتصال المالك يُرفض قبل أي استعلام', async () => {
    const db = createKysely<Database>({
      connectionString: testDatabaseUrls().owner,
      max: 1,
      name: 'test-owner',
    });
    const fn = vi.fn(() => Promise.resolve());
    try {
      await expect(
        createTenantDatabase(db).withTenant('3f2504e0-4f89-41d3-9a0c-0305e82c3301', fn),
      ).rejects.toBeInstanceOf(UnsafeDatabaseRoleError);
      expect(fn).not.toHaveBeenCalled();
    } finally {
      await db.destroy();
    }
  });
});
