import {
  isPermissionKey,
  PERMISSION_KEYS,
  type PermissionKey,
  type PermissionScope,
} from '@school/shared';

/**
 * حساب الصلاحيات الفعلية (الخطوة 02b). دوال نقية يستعملها حارس الصلاحيات (school_app) وخدمات
 * الإدارة في AuthModule (school_auth)، فالقاعدة نفسها في الموضعين. الصفوف تأتي من الدالة
 * app_member_grants في القاعدة (تعريف واحد للاستعلام).
 */

/** صف من app_member_grants(user_id). */
export interface MemberGrantRow {
  permission: string;
  scopeType: string;
  scopeId: string | null;
}

export interface MembershipFacts {
  status: 'active' | 'disabled';
  isOwner: boolean;
}

export interface EffectivePermissions {
  isOwner: boolean;
  /** الصلاحية ← نطاقاتها. المالك: كل الكتالوج بنطاق tenant. */
  grants: ReadonlyMap<PermissionKey, readonly PermissionScope[]>;
}

export const NO_PERMISSIONS: EffectivePermissions = { isOwner: false, grants: new Map() };

const TENANT_SCOPE: PermissionScope = { type: 'tenant', id: null };

function toScope(row: MemberGrantRow): PermissionScope | undefined {
  // النطاقات غير المعروفة بعد (branch...) لا تمنح شيئاً حتى تُدعم في خطوتها: الفشل آمن.
  if (row.scopeType === 'tenant' && row.scopeId === null) return TENANT_SCOPE;
  return undefined;
}

export interface ResolveOptions {
  /**
   * true: صلاحيات العضوية المسندة أياً كانت حالتها (للمقارنة في منع التصعيد: تفعيل عضو معطّل
   * يملك صلاحيات أكبر). false (الافتراضي): الصلاحيات الفعلية للتفويض، والمعطّلة لا تملك شيئاً.
   */
  includeDisabled?: boolean;
}

/**
 * المالك (is_owner) يملك كل الصلاحيات ضمنياً ولا يحتاج دوراً. لا عضوية أو عضوية معطّلة: لا شيء.
 * الصلاحيات غير الموجودة في الكتالوج تُتجاهل (حُذفت من الكود): لا تمنح شيئاً.
 */
export function resolvePermissions(
  membership: MembershipFacts | undefined,
  rows: readonly MemberGrantRow[],
  options: ResolveOptions = {},
): EffectivePermissions {
  if (membership === undefined) return NO_PERMISSIONS;
  if (membership.status !== 'active' && options.includeDisabled !== true) return NO_PERMISSIONS;

  if (membership.isOwner) {
    return {
      isOwner: true,
      grants: new Map(PERMISSION_KEYS.map((key) => [key, [TENANT_SCOPE]] as const)),
    };
  }

  const grants = new Map<PermissionKey, PermissionScope[]>();
  for (const row of rows) {
    if (!isPermissionKey(row.permission)) continue;
    const scope = toScope(row);
    if (scope === undefined) continue;
    const scopes = grants.get(row.permission) ?? [];
    if (!scopes.some((s) => s.type === scope.type && s.id === scope.id)) scopes.push(scope);
    grants.set(row.permission, scopes);
  }
  return { isOwner: false, grants };
}

export function hasPermission(permissions: EffectivePermissions, key: PermissionKey): boolean {
  return (permissions.grants.get(key)?.length ?? 0) > 0;
}

/** النطاقات المسموحة لصلاحية (لتصفية البيانات حسب الفرع لاحقاً). فارغة = لا وصول. */
export function scopesFor(
  permissions: EffectivePermissions,
  key: PermissionKey,
): readonly PermissionScope[] {
  return permissions.grants.get(key) ?? [];
}

export function permissionSet(permissions: EffectivePermissions): ReadonlySet<PermissionKey> {
  return new Set(permissions.grants.keys());
}
