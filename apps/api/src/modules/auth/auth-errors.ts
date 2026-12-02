import { HttpStatus } from '@nestjs/common';
import { ERROR_CODES, type PasswordPolicyViolation } from '@school/shared';
import { AppException } from '../../common/app.exception.js';

/**
 * الرد الوحيد لكل حالات فشل الدخول (بريد غير موجود، كلمة خاطئة، حساب معطّل أو مقفل، كلمة
 * مؤقتة منتهية): لا يكشف وجود الحساب ولا سبب الرفض. السبب يُسجل في auth_audit_logs فقط.
 */
export function invalidCredentials(status: number = HttpStatus.UNAUTHORIZED): AppException {
  return new AppException(status, ERROR_CODES.INVALID_CREDENTIALS, 'Invalid email or password');
}

export function unauthenticated(): AppException {
  return new AppException(HttpStatus.UNAUTHORIZED, ERROR_CODES.UNAUTHORIZED, 'Not authenticated');
}

export function rateLimited(): AppException {
  return new AppException(
    HttpStatus.TOO_MANY_REQUESTS,
    ERROR_CODES.RATE_LIMITED,
    'Too many requests',
  );
}

export function passwordChangeRequired(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
    'Password change required',
  );
}

export function schoolAccessDenied(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.SCHOOL_ACCESS_DENIED,
    'No active membership in this school',
  );
}

export function weakPassword(reasons: PasswordPolicyViolation[]): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    ERROR_CODES.WEAK_PASSWORD,
    'Password does not meet the policy',
    { reasons },
  );
}

export function csrfRejected(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    ERROR_CODES.CSRF_REJECTED,
    'Request origin rejected',
  );
}
