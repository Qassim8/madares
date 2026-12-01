/** بادئة كل مسارات الـ API. */
export const API_PREFIX = 'api';

/** رموز الأخطاء الموحدة. الواجهة تترجم الرمز إلى رسالة عربية، لا تعرض message الخام. */
export const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  DATABASE_UNAVAILABLE: 'DATABASE_UNAVAILABLE',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** الشكل الموحد لأي خطأ يعيده الـ API. لا يحتوي stack trace أبداً. */
export interface ApiErrorBody {
  statusCode: number;
  code: ErrorCode;
  message: string;
  requestId?: string;
  /** يظهر في أخطاء التحقق فقط. */
  details?: unknown;
}

/** استجابة GET /api/health عند النجاح (الخطأ يعيد ApiErrorBody بحالة 503). */
export interface HealthResponse {
  status: 'ok';
  database: 'up';
  timestamp: string;
}
