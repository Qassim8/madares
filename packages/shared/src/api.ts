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
  // الهوية والجلسات (الخطوة 02a)
  /** رسالة واحدة لكل حالات فشل الدخول: لا تكشف وجود البريد ولا سبب الرفض. */
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  RATE_LIMITED: 'RATE_LIMITED',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  WEAK_PASSWORD: 'WEAK_PASSWORD',
  SCHOOL_NOT_SELECTED: 'SCHOOL_NOT_SELECTED',
  SCHOOL_ACCESS_DENIED: 'SCHOOL_ACCESS_DENIED',
  CSRF_REJECTED: 'CSRF_REJECTED',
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

/**
 * الواجهة ترسل هذه الترويسة مع كل طلب يغيّر حالة (POST/PUT/PATCH/DELETE)، وإلا يرفضه الخادم
 * (CSRF_REJECTED). المتصفح لا يرسلها من موقع آخر إلا بعد preflight يرفضه CORS.
 */
export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_HEADER_VALUE = 'fetch';

/** الحد الأدنى لطول كلمة المرور (قرار مالك المنتج، الخطوة 02a). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** سبب رفض كلمة مرور جديدة (details.reasons في WEAK_PASSWORD). */
export type PasswordPolicyViolation =
  | 'too_short'
  | 'too_long'
  | 'missing_letter'
  | 'missing_digit'
  | 'missing_symbol'
  | 'same_as_email'
  | 'same_as_current';

export interface AuthSchool {
  id: string;
  name: string;
  isOwner: boolean;
}

/** استجابة GET /api/auth/me، وPOST login وselect-school. */
export interface AuthMeResponse {
  user: {
    id: string;
    email: string;
    fullName: string;
    isPlatformAdmin: boolean;
  };
  mustChangePassword: boolean;
  /** المدارس ذات العضوية النشطة فقط. */
  schools: AuthSchool[];
  selectedSchoolId: string | null;
}

/** الرد الوحيد لـ POST /api/auth/password-reset-requests (202)، سواء وُجد البريد أم لا. */
export interface PasswordResetRequestAccepted {
  status: 'accepted';
}
