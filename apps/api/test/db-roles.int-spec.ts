import { asApp, asPlatform } from './support/db.js';

const INSUFFICIENT_PRIVILEGE = '42501';

interface RoleRow {
  current_user: string;
  rolsuper: boolean;
  rolbypassrls: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  owned_relations: number;
  owned_tables: number;
}

const ROLE_QUERY = `
  SELECT current_user::text AS current_user, r.rolsuper, r.rolbypassrls, r.rolcreatedb, r.rolcreaterole,
         (SELECT count(*)::int FROM pg_class c WHERE c.relowner = r.oid) AS owned_relations,
         (SELECT count(*)::int FROM pg_tables t WHERE t.tableowner = current_user) AS owned_tables
  FROM pg_roles r WHERE r.rolname = current_user
`;

describe('أدوار قاعدة البيانات', () => {
  it('اتصال التطبيق (TEST_DATABASE_URL) هو school_app: ليس superuser، ولا يتجاوز RLS، ولا يملك شيئاً', async () => {
    const role = await asApp(async (client) => (await client.query<RoleRow>(ROLE_QUERY)).rows[0]);

    expect(role).toEqual({
      current_user: 'school_app',
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
      owned_relations: 0,
      owned_tables: 0,
    });
  });

  it('اتصال المنصة هو school_platform بالقيود نفسها', async () => {
    const role = await asPlatform(
      async (client) => (await client.query<RoleRow>(ROLE_QUERY)).rows[0],
    );

    expect(role).toEqual({
      current_user: 'school_platform',
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
      owned_relations: 0,
      owned_tables: 0,
    });
  });

  it('الجداول يملكها school_owner (دور الترحيل)', async () => {
    const owners = await asApp(async (client) => {
      const { rows } = await client.query<{ tableowner: string }>(
        `SELECT DISTINCT tableowner FROM pg_tables WHERE schemaname = 'public'`,
      );
      return rows.map((row) => row.tableowner);
    });

    expect(owners).toEqual(['school_owner']);
  });

  it('school_app لا يستطيع DDL ولا جداول مؤقتة', async () => {
    await asApp(async (client) => {
      await expect(
        client.query('CREATE TABLE app_should_not_create (id int)'),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      await expect(
        client.query('CREATE TEMP TABLE app_should_not_create_tmp (id int)'),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      await expect(client.query('ALTER TABLE tenants DISABLE ROW LEVEL SECURITY')).rejects.toThrow(
        /must be owner/,
      );
    });
  });

  it('school_app لا يستطيع إيقاف RLS لجلسته (row_security = off)', async () => {
    await asApp(async (client) => {
      await client.query('SET row_security = off');
      // دور بلا BYPASSRLS: أي استعلام تُطبَّق عليه سياسة يفشل بدل أن يعرض كل الصفوف.
      await expect(client.query('SELECT * FROM tenants')).rejects.toMatchObject({
        code: INSUFFICIENT_PRIVILEGE,
      });
    });
  });
});
