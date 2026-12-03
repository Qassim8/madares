import { ApiError } from '../api';
import { loginUrl } from './return-to';

/**
 * المعالجة المركزية لأخطاء الجلسة: إلى أين تُحوَّل الواجهة عند هذا الخطأ؟ null = لا تحويل.
 * 401 ← الدخول مع حفظ الصفحة الحالية. PASSWORD_CHANGE_REQUIRED ← تغيير كلمة المرور.
 * SCHOOL_NOT_SELECTED ← اختيار المدرسة.
 */
export function redirectFor(error: unknown, currentPath: string): string | null {
  if (!(error instanceof ApiError)) return null;
  // INVALID_CREDENTIALS (فشل الدخول نفسه) ليس انتهاء جلسة: تعرضه شاشة الدخول.
  if (error.status === 401 && error.code !== 'INVALID_CREDENTIALS') return loginUrl(currentPath);
  if (error.code === 'PASSWORD_CHANGE_REQUIRED') return '/change-password';
  if (error.code === 'SCHOOL_NOT_SELECTED') return '/select-school';
  return null;
}
