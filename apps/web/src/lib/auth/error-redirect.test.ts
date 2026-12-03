import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import { redirectFor } from './error-redirect';

describe('redirectFor (المعالجة المركزية لأكواد الجلسة)', () => {
  it('401 ← الدخول مع حفظ الصفحة المطلوبة', () => {
    expect(redirectFor(new ApiError(401, 'UNAUTHORIZED'), '/students?x=1')).toBe(
      '/login?returnTo=%2Fstudents%3Fx%3D1',
    );
  });
  it('PASSWORD_CHANGE_REQUIRED ← تغيير كلمة المرور', () => {
    expect(redirectFor(new ApiError(403, 'PASSWORD_CHANGE_REQUIRED'), '/')).toBe(
      '/change-password',
    );
  });
  it('SCHOOL_NOT_SELECTED ← اختيار المدرسة', () => {
    expect(redirectFor(new ApiError(403, 'SCHOOL_NOT_SELECTED'), '/')).toBe('/select-school');
  });
  it('فشل الدخول نفسه (INVALID_CREDENTIALS) ليس انتهاء جلسة', () => {
    expect(redirectFor(new ApiError(401, 'INVALID_CREDENTIALS'), '/login')).toBeNull();
  });
  it('غيرها لا تحويل', () => {
    expect(redirectFor(new ApiError(403, 'PERMISSION_DENIED'), '/')).toBeNull();
    expect(redirectFor(new ApiError(0, 'SERVER_UNREACHABLE'), '/')).toBeNull();
    expect(redirectFor(new Error('x'), '/')).toBeNull();
  });
});
