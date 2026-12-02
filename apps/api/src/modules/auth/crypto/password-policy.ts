import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type PasswordPolicyViolation,
} from '@school/shared';
import { normalizePassword } from './password-hasher.js';

const LETTER = /\p{L}/u;
const DIGIT = /\p{N}/u;
const SYMBOL = /[\p{P}\p{S}]/u;

export interface PasswordPolicyContext {
  email: string;
  currentPassword?: string;
}

/**
 * سياسة كلمة المرور التي يختارها المستخدم (قرار مالك المنتج، الخطوة 02a):
 * 10 أحرف على الأقل (128 على الأكثر)، وفيها حرف ورقم ورمز على الأقل (العربية مقبولة)،
 * ولا تساوي البريد ولا الكلمة الحالية. الطول بعدد المحارف (code points) بعد تطبيع NFC.
 */
export function checkPasswordPolicy(
  password: string,
  context: PasswordPolicyContext,
): PasswordPolicyViolation[] {
  const normalized = normalizePassword(password);
  const length = [...normalized].length;
  const violations: PasswordPolicyViolation[] = [];

  if (length < PASSWORD_MIN_LENGTH) violations.push('too_short');
  if (length > PASSWORD_MAX_LENGTH) violations.push('too_long');
  if (!LETTER.test(normalized)) violations.push('missing_letter');
  if (!DIGIT.test(normalized)) violations.push('missing_digit');
  if (!SYMBOL.test(normalized)) violations.push('missing_symbol');
  if (normalized.trim().toLowerCase() === context.email.trim().toLowerCase()) {
    violations.push('same_as_email');
  }
  if (
    context.currentPassword !== undefined &&
    normalized === normalizePassword(context.currentPassword)
  ) {
    violations.push('same_as_current');
  }
  return violations;
}
