import { ApiError, type ClientErrorCode } from './api';

const MESSAGES: Partial<Record<ClientErrorCode, string>> = {
  DATABASE_UNAVAILABLE: 'قاعدة البيانات غير متاحة حالياً.',
  SERVER_UNREACHABLE: 'تعذّر الوصول إلى الخادم.',
};

const FALLBACK = 'حدث خطأ غير متوقع.';

/** يترجم أي خطأ إلى رسالة عربية للمستخدم (لا يعرض message الخام من الخادم). */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return MESSAGES[error.code] ?? FALLBACK;
  }
  return FALLBACK;
}
