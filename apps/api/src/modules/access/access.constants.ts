/** مفاتيح metadata للصلاحيات (الخطوة 02b). يقرؤها الحارسان واختبار التغطية. */
export const REQUIRED_PERMISSION_KEY = 'access:requiredPermission';
export const NO_PERMISSION_REASON_KEY = 'access:noPermissionReason';
export const PLATFORM_ADMIN_ONLY_KEY = 'access:platformAdminOnly';

/**
 * مفتاح القفل الاستشاري لتغييرات الصلاحيات في مدرسة (أدوار، إسناد، تعطيل، إعادة تعيين).
 * يأخذه school_app (RolesService) وschool_auth (خدمات AuthModule) بالمفتاح نفسه، فتتسلسل
 * التغييرات ولا يسبق فحصٌ كتابةً متزامنة (مثل "آخر من يملك الصلاحية").
 * الاستعمال: select pg_advisory_xact_lock(hashtextextended(<المفتاح>, 0))
 */
export function accessLockKey(tenantId: string): string {
  return `access:${tenantId}`;
}
