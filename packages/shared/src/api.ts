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
  // الأدوار والصلاحيات وإدارة المستخدمين (الخطوة 02b)
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  PLATFORM_ADMIN_REQUIRED: 'PLATFORM_ADMIN_REQUIRED',
  /** منح أو إدارة ما يتجاوز صلاحيات المنفذ نفسه. */
  PERMISSION_ESCALATION: 'PERMISSION_ESCALATION',
  /** عضوية المالك لا يعدّلها إلا مالك. */
  OWNER_PROTECTED: 'OWNER_PROTECTED',
  SELF_ACTION_FORBIDDEN: 'SELF_ACTION_FORBIDDEN',
  /** آخر من يملك users.manage أو roles.manage (بجانب المالك) لا يزيلها عن نفسه. */
  LAST_PERMISSION_HOLDER: 'LAST_PERMISSION_HOLDER',
  MEMBER_ALREADY_EXISTS: 'MEMBER_ALREADY_EXISTS',
  ROLE_NOT_FOUND: 'ROLE_NOT_FOUND',
  ROLE_NAME_TAKEN: 'ROLE_NAME_TAKEN',
  ROLE_IN_USE: 'ROLE_IN_USE',
  SYSTEM_ROLE_PROTECTED: 'SYSTEM_ROLE_PROTECTED',
  /** دور افتراضي مخفي في الإصدار 1 (HIDDEN_SYSTEM_ROLES_UNTIL_1_2): لا يُسند. */
  ROLE_NOT_ASSIGNABLE: 'ROLE_NOT_ASSIGNABLE',
  /** إعادة التعيين ليست لهذه المدرسة (عضويات أخرى، مالك، مدير منصة): تُعالج عبر المنصة. */
  RESET_ROUTED_TO_PLATFORM: 'RESET_ROUTED_TO_PLATFORM',
  RESET_REQUEST_NOT_OPEN: 'RESET_REQUEST_NOT_OPEN',
  // إعدادات المدرسة (الخطوة 04)
  HOLIDAY_NOT_FOUND: 'HOLIDAY_NOT_FOUND',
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
  /**
   * الصلاحيات الفعلية في المدرسة المختارة (فارغة إن لم تُختر). للإخفاء في الواجهة فقط:
   * الخادم صاحب القرار. المالك يحصل على الكتالوج كاملاً.
   */
  permissions: string[];
}

/** الرد الوحيد لـ POST /api/auth/password-reset-requests (202)، سواء وُجد البريد أم لا. */
export interface PasswordResetRequestAccepted {
  status: 'accepted';
}
