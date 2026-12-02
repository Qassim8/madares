import { Writable } from 'node:stream';
import pino from 'pino';
import type { AppConfig } from '../config/app-config.js';
import { createPinoOptions, REDACTED_PATHS } from './pino-options.js';

function captureLogger(): { logger: pino.Logger; output: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  const options = createPinoOptions({ logLevel: 'info', nodeEnv: 'test' } as AppConfig);
  const http = options.pinoHttp as { redact: pino.LoggerOptions['redact'] };
  const logger = pino({ redact: http.redact }, stream);
  return { logger, output: () => chunks.join('') };
}

describe('حجب الأسرار في السجلات', () => {
  it('يحجب كلمات المرور والرموز والـ hash في المستوى الأول والثاني، والترويسات الحساسة', () => {
    const { logger, output } = captureLogger();
    logger.info({
      password: 'p-Secret-1',
      newPassword: 'p-Secret-2',
      body: { currentPassword: 'p-Secret-3', tempPassword: 'p-Secret-4' },
      user: { passwordHash: '$argon2id$abc', password_hash: '$argon2id$def' },
      session: { token: 'tok-Secret-5', tokenHash: 'h-Secret-6', token_hash: 'h-Secret-7' },
      req: { headers: { cookie: 'sid=tok-Secret-8', authorization: 'Bearer tok-Secret-9' } },
      res: { headers: { 'set-cookie': 'sid=tok-Secret-10' } },
      email: 'kept@example.test',
    });

    const text = output();
    expect(text).toContain('[REDACTED]');
    expect(text).toContain('kept@example.test');
    expect(text).not.toMatch(/Secret|argon2id/);
  });

  it('القائمة تشمل كل الحقول السرية المعروفة', () => {
    for (const field of ['password', 'newPassword', 'passwordHash', 'token', 'tokenHash']) {
      expect(REDACTED_PATHS).toContain(field);
      expect(REDACTED_PATHS).toContain(`*.${field}`);
    }
  });
});
