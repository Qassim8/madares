import { checkPasswordPolicy } from './password-policy.js';
import {
  generateTempPassword,
  TEMP_PASSWORD_ALPHABET,
  TEMP_PASSWORD_LENGTH,
} from './temp-password.js';

describe('الكلمة المؤقتة', () => {
  it('16 محرفاً من الأبجدية الآمنة، بلا أحرف ملتبسة، وتجتاز السياسة دائماً (1000 عينة)', () => {
    const samples = Array.from({ length: 1000 }, () => generateTempPassword());
    for (const sample of samples) {
      expect(sample).toHaveLength(TEMP_PASSWORD_LENGTH);
      expect([...sample].every((c) => TEMP_PASSWORD_ALPHABET.includes(c))).toBe(true);
      expect(sample).not.toMatch(/[0O1lI]/);
      expect(checkPasswordPolicy(sample, { email: 'x@example.test' })).toEqual([]);
    }
    expect(new Set(samples).size).toBe(samples.length);
  });
});
