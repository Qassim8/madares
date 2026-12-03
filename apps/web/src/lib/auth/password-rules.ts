import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type PasswordPolicyViolation,
} from '@school/shared';

const LETTER = /\p{L}/u;
const DIGIT = /\p{N}/u;
const SYMBOL = /[\p{P}\p{S}]/u;

export interface PasswordRuleContext {
  email: string;
  currentPassword?: string;
}

export interface PasswordRuleState {
  rule: PasswordPolicyViolation;
  ok: boolean;
}

/** ترتيب العرض. */
export const PASSWORD_RULES: readonly PasswordPolicyViolation[] = [
  'too_short',
  'missing_letter',
  'missing_digit',
  'missing_symbol',
  'same_as_email',
  'same_as_current',
  'too_long',
];

/**
 * يعكس سياسة الخادم (crypto/password-policy.ts) لإظهار الشروط أثناء الكتابة فقط.
 * الخادم هو المرجع: إن رفض، تُعرض أسباب رفضه (WEAK_PASSWORD).
 */
export function violationsOf(
  password: string,
  context: PasswordRuleContext,
): PasswordPolicyViolation[] {
  const normalized = password.normalize('NFC');
  const length = [...normalized].length;
  const found: PasswordPolicyViolation[] = [];
  if (length < PASSWORD_MIN_LENGTH) found.push('too_short');
  if (length > PASSWORD_MAX_LENGTH) found.push('too_long');
  if (!LETTER.test(normalized)) found.push('missing_letter');
  if (!DIGIT.test(normalized)) found.push('missing_digit');
  if (!SYMBOL.test(normalized)) found.push('missing_symbol');
  if (normalized.trim().toLowerCase() === context.email.trim().toLowerCase()) {
    found.push('same_as_email');
  }
  if (
    context.currentPassword !== undefined &&
    context.currentPassword !== '' &&
    normalized === context.currentPassword.normalize('NFC')
  ) {
    found.push('same_as_current');
  }
  return found;
}

export function passwordRuleStates(
  password: string,
  context: PasswordRuleContext,
): PasswordRuleState[] {
  const violated = new Set(violationsOf(password, context));
  return PASSWORD_RULES.map((rule) => ({ rule, ok: !violated.has(rule) }));
}
