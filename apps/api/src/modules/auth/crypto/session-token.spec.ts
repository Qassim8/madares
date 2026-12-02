import {
  generateSessionToken,
  hashSessionToken,
  isWellFormedSessionToken,
  rateLimitKey,
} from './session-token.js';

describe('رمز الجلسة', () => {
  it('43 حرفاً base64url، فريد، والمخزَّن SHA-256 (32 بايت) لا الرمز', () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateSessionToken()).not.toBe(token);
    const hash = hashSessionToken(token);
    expect(hash).toHaveLength(32);
    expect(hash.toString('base64url')).not.toBe(token);
  });

  it('يرفض القيم غير المطابقة قبل الوصول إلى القاعدة', () => {
    expect(isWellFormedSessionToken(generateSessionToken())).toBe(true);
    for (const value of [undefined, '', 'short', `${'a'.repeat(43)}=`, "x' OR 1=1 --"]) {
      expect(isWellFormedSessionToken(value)).toBe(false);
    }
  });

  it('مفتاح حد المعدل لا يحتوي القيمة نصاً', () => {
    const key = rateLimitKey('login:email', 'staff@example.test');
    expect(key).toMatch(/^login:email:[0-9a-f]{64}$/);
    expect(key).not.toContain('staff');
  });
});
