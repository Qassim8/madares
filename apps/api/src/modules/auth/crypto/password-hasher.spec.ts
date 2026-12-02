import { hashPassword, PASSWORD_HASH_OPTIONS, verifyPassword } from './password-hasher.js';

describe('تجزئة كلمة المرور (argon2id)', () => {
  it('argon2id بمعاملات OWASP (m=19456، t=2، p=1)، وملح مختلف في كل مرة', async () => {
    expect(PASSWORD_HASH_OPTIONS).toEqual({
      algorithm: 2,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    const first = await hashPassword('Correct-Horse-42!');
    const second = await hashPassword('Correct-Horse-42!');
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(first).not.toBe(second);
  });

  it('يتحقق، ويطبّع NFC، ولا يرمي عند hash تالف', async () => {
    const hash = await hashPassword('caf\u00e9-Secret-1');
    expect(await verifyPassword(hash, 'caf\u00e9-Secret-1')).toBe(true);
    expect(await verifyPassword(hash, 'cafe\u0301-Secret-1')).toBe(true);
    expect(await verifyPassword(hash, 'cafe-Secret-1')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
  });
});
