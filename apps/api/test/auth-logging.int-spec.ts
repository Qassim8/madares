import type { INestApplication } from '@nestjs/common';
import type { Params } from 'nestjs-pino';
import type { AppConfig } from '../src/config/app-config.js';
import { createTestApp } from './create-test-app.js';
import { createTestUser, TestClient, TEST_PASSWORD } from './support/auth.js';
import { asOwner } from './support/db.js';

/**
 * يلتقط سجلات التطبيق الحقيقية (pino-http بإعداداته الفعلية، بمستوى trace) أثناء دخول فاشل وناجح
 * وتغيير كلمة مرور، ويتحقق أن كلمات المرور ورمز الجلسة والـ hash لا تظهر نصاً في أي سطر.
 */
const captured = vi.hoisted(() => ({ lines: [] as string[] }));

vi.mock('../src/common/pino-options.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/common/pino-options.js')>();
  return {
    ...actual,
    createPinoOptions: (config: AppConfig): Params => {
      const options = actual.createPinoOptions(config);
      const stream = { write: (line: string) => void captured.lines.push(line) };
      return { ...options, pinoHttp: [options.pinoHttp, stream] } as Params;
    },
  };
});

describe('السجلات لا تحتوي أسراراً', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp({ LOG_LEVEL: 'trace' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('دخول فاشل وناجح وتغيير كلمة مرور: لا كلمة مرور ولا رمز ولا hash في السجلات', async () => {
    const newPassword = 'Logged-Never-77$';
    const user = await createTestUser();
    const client = new TestClient(app);

    await client.login(user.email, 'Wrong-But-Secret-55!').expect(401);
    const { token } = await client.loginOk(user);
    await client.get('/api/auth/me').expect(200);
    await client
      .post('/api/auth/change-password', { currentPassword: TEST_PASSWORD, newPassword })
      .expect(200);
    await client.post('/api/auth/logout').expect(204);

    const passwordHash = await asOwner(async (c) => {
      const { rows } = await c.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = $1',
        [user.id],
      );
      return rows[0]?.password_hash ?? '';
    });

    const logs = captured.lines.join('\n');
    // ليس فحصاً فارغاً: السجلات تحتوي الطلبات فعلاً، والـ cookie محجوب.
    expect(logs).toContain('/api/auth/login');
    expect(logs).toContain('[REDACTED]');

    for (const secret of [
      TEST_PASSWORD,
      'Wrong-But-Secret-55!',
      newPassword,
      token,
      passwordHash,
      '$argon2id$',
    ]) {
      expect(secret.length).toBeGreaterThan(8);
      expect(logs).not.toContain(secret);
    }
  });
});
