import { errors } from '../i18n/ar/errors';
import { ApiError } from './api';

/** يترجم أي خطأ إلى رسالة عربية للمستخدم (لا يعرض message الخام من الخادم). */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return errors[error.code] ?? errors.fallback;
  }
  return errors.fallback;
}
