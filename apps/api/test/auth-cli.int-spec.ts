import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DEFAULT_ROLES } from '@school/shared';
import { CliModule } from '../src/cli/cli.module.js';
import {
  AuthAdminError,
  bootstrapPlatformAdmin,
  createSchoolWithOwner,
  resetPlatformAdminPassword,
} from '../src/cli/commands.js';
import { createTestApp } from './create-test-app.js';
import { auditEventsFor, createTestUser, TestClient, uniqueEmail } from './support/auth.js';
import { asApp, asOwner } from './support/db.js';
import { uniqueSlug } from './support/tenants.js';

function tempPasswordOf(lines: string[]): string {
  const line = lines.find((l) => l.includes('كلمة المرور المؤقتة'));
  const value = line?.split(': ').at(-1);
  if (!value) throw new Error('لم تُطبع كلمة مرور مؤقتة');
  return value;
}

/** أوامر CLI (التهيئة الأولى) بالخدمات نفسها التي يشغّلها apps/api/src/cli/main.ts. */
describe('أوامر التهيئة الأولى (CLI)', () => {
  let cli: INestApplicationContext;
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [CliModule] }).compile();
    cli = await moduleRef.init();
    app = await createTestApp();
  });

  afterAll(async () => {
    await cli.close();
    await app.close();
  });

  it('platform:bootstrap ينشئ أول مدير منصة بكلمة مؤقتة، ويرفض التشغيل الثاني', async () => {
    // قاعدة الاختبار لا تُفرَّغ بين التشغيلات: تُنزع صفة المدير عن القائمين لمحاكاة قاعدة جديدة.
    await asOwner((c) =>
      c.query('UPDATE users SET is_platform_admin = false WHERE is_platform_admin'),
    );
    const email = uniqueEmail('admin');

    const output = await bootstrapPlatformAdmin(cli, { email, name: 'مدير المنصة' });
    const tempPassword = tempPasswordOf(output.lines);
    expect(tempPassword).toHaveLength(16);
    expect(output.lines.filter((l) => l.includes(tempPassword))).toHaveLength(1);

    const stored = await asOwner(async (c) => {
      const { rows } = await c.query<{
        password_hash: string;
        must_change_password: boolean;
        hours: number;
      }>(
        `SELECT password_hash, must_change_password,
                round(extract(epoch FROM temp_password_expires_at - now()) / 3600)::int AS hours
         FROM users WHERE email = $1`,
        [email],
      );
      return rows[0];
    });
    expect(stored?.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(stored?.password_hash).not.toContain(tempPassword);
    expect(stored).toMatchObject({ must_change_password: true, hours: 24 });

    await expect(
      bootstrapPlatformAdmin(cli, { email: uniqueEmail('admin2'), name: 'ثانٍ' }),
    ).rejects.toBeInstanceOf(AuthAdminError);

    // الدخول بالكلمة المؤقتة يُجبر على تغييرها.
    const { me } = await new TestClient(app).loginOk({ id: '', email, password: tempPassword });
    expect(me).toMatchObject({ mustChangePassword: true, user: { isPlatformAdmin: true } });
  });

  it('platform:create-school ينشئ المدرسة ومالكها، والمالك يرى مدرسته', async () => {
    const slug = uniqueSlug('cli-school');
    const ownerEmail = uniqueEmail('owner');
    const output = await createSchoolWithOwner(cli, {
      name: 'مدرسة الأمر',
      slug,
      timezone: 'Africa/Cairo',
      ownerEmail,
      ownerName: 'مالك المدرسة',
    });

    const client = new TestClient(app);
    const { me } = await client.loginOk({
      id: '',
      email: ownerEmail,
      password: tempPasswordOf(output.lines),
    });
    expect(me.mustChangePassword).toBe(true);
    expect(me.schools).toHaveLength(1);
    expect(me.schools[0]).toMatchObject({ name: 'مدرسة الأمر', isOwner: true });
    // 02b: المدرسة الجديدة تُنشأ بأدوارها الافتراضية الستة.
    const systemRoles = await asApp(async (c) => {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [me.schools[0]?.id]);
      const { rows } = await c.query<{ system_key: string }>(
        'SELECT system_key FROM roles WHERE system_key IS NOT NULL ORDER BY system_key',
      );
      await c.query('ROLLBACK');
      return rows.map((r) => r.system_key);
    });
    expect(systemRoles).toEqual(DEFAULT_ROLES.map((r) => r.systemKey).sort());
    // 04 (DEC-020): وفرعها الرئيسي المخفي، باسم المدرسة.
    const branches = await asApp(async (c) => {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [me.schools[0]?.id]);
      const { rows } = await c.query<{ name: string; is_main: boolean }>(
        'SELECT name, is_main FROM branches',
      );
      await c.query('ROLLBACK');
      return rows;
    });
    expect(branches).toEqual([{ name: 'مدرسة الأمر', is_main: true }]);
    expect((await auditEventsFor(me.user.id)).map((e) => e.event)).toEqual([
      'school_owner_created',
      'login_succeeded',
    ]);

    // التكرار يُرفض قبل إنشاء أي شيء.
    await expect(
      createSchoolWithOwner(cli, {
        name: 'مكررة',
        slug,
        timezone: 'Africa/Cairo',
        ownerEmail: uniqueEmail('owner'),
        ownerName: 'x',
      }),
    ).rejects.toThrow(/slug/);
    const otherSlug = uniqueSlug('cli-school');
    await expect(
      createSchoolWithOwner(cli, {
        name: 'مكررة',
        slug: otherSlug,
        timezone: 'Africa/Cairo',
        ownerEmail: ownerEmail.toUpperCase(),
        ownerName: 'x',
      }),
    ).rejects.toThrow(/البريد/);
    const created = await asOwner(async (c) => {
      const { rows } = await c.query('SELECT 1 FROM tenants WHERE slug = $1', [otherSlug]);
      return rows.length;
    });
    expect(created).toBe(0);
  });

  it('platform:reset-admin-password: كلمة مؤقتة جديدة، وتُلغى كل جلساته، ويرفض غير المدير', async () => {
    const admin = await createTestUser({ isPlatformAdmin: true });
    const oldSession = new TestClient(app);
    await oldSession.loginOk(admin);

    const output = await resetPlatformAdminPassword(cli, { email: admin.email });
    await oldSession.get('/api/auth/me').expect(401);
    await new TestClient(app).login(admin.email, admin.password).expect(401);

    const fresh = await new TestClient(app).loginOk({
      ...admin,
      password: tempPasswordOf(output.lines),
    });
    expect(fresh.me.mustChangePassword).toBe(true);
    expect((await auditEventsFor(admin.id)).map((e) => e.event)).toContain(
      'platform_admin_password_reset',
    );

    const staff = await createTestUser();
    await expect(resetPlatformAdminPassword(cli, { email: staff.email })).rejects.toBeInstanceOf(
      AuthAdminError,
    );
  });
});
