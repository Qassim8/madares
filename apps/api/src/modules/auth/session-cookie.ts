import { API_PREFIX } from '@school/shared';
import { parseCookie } from 'cookie';
import type { CookieOptions, Request, Response } from 'express';
import { isWellFormedSessionToken } from './crypto/session-token.js';

/**
 * cookie الجلسة: HttpOnly، وSameSite=Strict، وPath=/api، وSecure في الإنتاج (مع البادئة __Secure-).
 * بلا Max-Age: cookie جلسة متصفح، والانتهاء الفعلي (خمول/مطلق/إلغاء) في القاعدة.
 */
export function sessionCookieName(secure: boolean): string {
  return secure ? '__Secure-sid' : 'sid';
}

function cookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'strict', path: `/${API_PREFIX}` };
}

export function setSessionCookie(response: Response, token: string, secure: boolean): void {
  response.cookie(sessionCookieName(secure), token, cookieOptions(secure));
}

export function clearSessionCookie(response: Response, secure: boolean): void {
  response.clearCookie(sessionCookieName(secure), cookieOptions(secure));
}

/** الرمز من cookie الطلب، أو undefined إن غاب أو كانت صيغته غير صالحة. */
export function readSessionToken(request: Request, secure: boolean): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  const value = parseCookie(header)[sessionCookieName(secure)];
  return isWellFormedSessionToken(value) ? value : undefined;
}
