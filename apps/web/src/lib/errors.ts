import { ApiError, type ClientErrorCode } from './api';

const MESSAGES: Partial<Record<ClientErrorCode, string>> = {
  DATABASE_UNAVAILABLE: 'قاعدة البيانات غير متاحة حالياً.',
  SERVER_UNREACHABLE: 'تعذّر الوصول إلى الخادم.',
  UNAUTHORIZED: 'انتهت الجلسة. سجّل الدخول من جديد.',
  INVALID_CREDENTIALS: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
  RATE_LIMITED: 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
  PASSWORD_CHANGE_REQUIRED: 'يجب تغيير كلمة المرور قبل المتابعة.',
  WEAK_PASSWORD:
    'كلمة المرور يجب أن تكون 10 أحرف على الأقل، وفيها حرف ورقم ورمز، وتختلف عن البريد وعن كلمة المرور الحالية.',
  SCHOOL_NOT_SELECTED: 'اختر المدرسة أولاً.',
  SCHOOL_ACCESS_DENIED: 'لا تملك صلاحية الوصول إلى هذه المدرسة.',
  CSRF_REJECTED: 'تعذّر التحقق من مصدر الطلب. أعد تحميل الصفحة.',
};

const FALLBACK = 'حدث خطأ غير متوقع.';

/** يترجم أي خطأ إلى رسالة عربية للمستخدم (لا يعرض message الخام من الخادم). */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return MESSAGES[error.code] ?? FALLBACK;
  }
  return FALLBACK;
}
