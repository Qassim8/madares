import { createHash, randomBytes } from 'node:crypto';

/** 32 بايت عشوائية = 43 حرفاً بترميز base64url. */
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateSessionToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** القاعدة تخزن SHA-256 للرمز فقط. إنتروبيا الرمز العالية تغني عن تجزئة بطيئة. */
export function hashSessionToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/** يرفض أي قيمة لا تشبه رمزاً قبل الوصول إلى القاعدة. */
export function isWellFormedSessionToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

/** مفاتيح حد المعدل مجزأة: لا يُخزن بريد ولا IP نصاً في auth_rate_limits. */
export function rateLimitKey(kind: string, value: string): string {
  return `${kind}:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}
