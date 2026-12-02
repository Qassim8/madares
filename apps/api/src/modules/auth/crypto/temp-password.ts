import { randomInt } from 'node:crypto';
import { checkPasswordPolicy } from './password-policy.js';

/** بلا أحرف ملتبسة عند النقل اليدوي أو عبر واتساب: لا 0/O ولا 1/l/I. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '-_!@#%+=?';
const ALPHABET = LETTERS + DIGITS + SYMBOLS;

export const TEMP_PASSWORD_LENGTH = 16;
/** صلاحية الكلمة المؤقتة (AUTH-003): 24 ساعة. */
export const TEMP_PASSWORD_TTL_HOURS = 24;

function hasAll(candidate: string): boolean {
  return (
    [...candidate].some((c) => LETTERS.includes(c)) &&
    [...candidate].some((c) => DIGITS.includes(c)) &&
    [...candidate].some((c) => SYMBOLS.includes(c))
  );
}

/**
 * كلمة مرور مؤقتة عشوائية قوية (16 من 66 رمزاً ≈ 96 بت) من مولّد تشفيري.
 * تُعاد العيّنة حتى تحتوي حرفاً ورقماً ورمزاً، فتجتاز سياسة كلمة المرور نفسها دون تحيّز في المواقع.
 * تُعرض مرة واحدة ولا تُخزن إلا مجزأة.
 */
export function generateTempPassword(): string {
  for (;;) {
    let candidate = '';
    for (let i = 0; i < TEMP_PASSWORD_LENGTH; i += 1) {
      candidate += ALPHABET.charAt(randomInt(ALPHABET.length));
    }
    if (hasAll(candidate) && checkPasswordPolicy(candidate, { email: '' }).length === 0) {
      return candidate;
    }
  }
}

export const TEMP_PASSWORD_ALPHABET = ALPHABET;
