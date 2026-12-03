import type { ErrorCode } from '@school/shared';

/** رموز يولدها العميل ولا يعيدها الخادم. */
export type ClientOnlyCode = 'SERVER_UNREACHABLE';

/** ترجمة أكواد الخطأ. لا تُعرض رسالة الخادم الخام أبداً. */
export const errors: Partial<Record<ErrorCode | ClientOnlyCode, string>> & { fallback: string } = {
  fallback: 'حدث خطأ غير متوقع.',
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
  VALIDATION_FAILED: 'البيانات المدخلة غير صالحة.',
  PERMISSION_DENIED: 'لا تملك صلاحية تنفيذ هذا الإجراء.',
  PLATFORM_ADMIN_REQUIRED: 'هذا الإجراء لمدير المنصة فقط.',
  PERMISSION_ESCALATION:
    'لا يمكنك منح صلاحيات لا تملكها، ولا إدارة مستخدم يملك صلاحيات تفوق صلاحياتك.',
  OWNER_PROTECTED: 'لا يعدّل عضوية مالك المدرسة إلا المالك.',
  SELF_ACTION_FORBIDDEN: 'لا يمكنك تنفيذ هذا الإجراء على حسابك.',
  LAST_PERMISSION_HOLDER: 'أنت آخر من يملك هذه الصلاحية بجانب المالك، فلا يمكنك إزالتها عن نفسك.',
  MEMBER_ALREADY_EXISTS: 'هذا البريد عضو في المدرسة بالفعل.',
  ROLE_NOT_FOUND: 'الدور غير موجود.',
  HOLIDAY_NOT_FOUND: 'العطلة غير موجودة.',
  ROLE_NAME_TAKEN: 'يوجد دور بهذا الاسم.',
  ROLE_IN_USE: 'لا يمكن حذف دور مسند إلى أعضاء. أزله عنهم أولاً.',
  ROLE_NOT_ASSIGNABLE: 'هذا الدور غير متاح للإسناد.',
  SYSTEM_ROLE_PROTECTED: 'الأدوار الافتراضية لا تُحذف.',
  RESET_ROUTED_TO_PLATFORM: 'إعادة تعيين كلمة مرور هذا المستخدم تتم عبر مدير المنصة.',
  RESET_REQUEST_NOT_OPEN: 'الطلب مغلق أو منتهي الصلاحية.',
};
