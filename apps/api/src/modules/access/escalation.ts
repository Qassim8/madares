import { isPermissionKey, type PermissionKey } from '@school/shared';
import {
  hasPermission,
  permissionSet,
  type EffectivePermissions,
} from './effective-permissions.js';

/**
 * قواعد منع تصعيد الصلاحيات (الخطوة 02b). دوال نقية؛ تُطبَّق داخل معاملة العملية نفسها
 * (بعد القفل الاستشاري للمدرسة) فلا يتغير ما فُحص قبل الكتابة.
 *
 * - المنح: لا يمنح أحد (غير المالك) دوراً فيه صلاحية لا يملكها هو نفسه.
 * - الإدارة: التعطيل والتفعيل وتعديل الأدوار لهدف صلاحياته جزء من صلاحيات المنفذ (subset).
 * - إعادة التعيين وفك القفل: صلاحيات الهدف جزء أصغر فعلاً (strict subset)، لأن من يملك الصلاحيات
 *   نفسها يستطيع الدخول بحساب نظيره فيُنسب التدقيق لغير فاعله (قرار مالك المنتج D-2).
 * - المالك يدير الجميع دائماً.
 *
 * تنبيه للإصدار 1.2 (النطاقات، DEC-020): المقارنة هنا على أسماء الصلاحيات فقط، وهذا صحيح ما دام النطاق
 * `tenant` وحده. عند إضافة أي نطاق آخر يجب أن تصبح على (الصلاحية + النطاق): نطاق المنفذ يساوي
 * نطاق الهدف أو يحتويه، وإلا أدار مدير فرع مستخدمي فرع آخر. الاختبارات المعلّقة في
 * escalation.spec.ts توثّق السلوك المطلوب وتُفعَّل حينها.
 */

/** الصلاحيات التي لا يزيلها آخر من يملكها (بجانب المالك) عن نفسه. */
export const GUARDED_ADMIN_PERMISSIONS: readonly PermissionKey[] = ['users.manage', 'roles.manage'];

/**
 * ما في `required` ولا يملكه المنفذ. النصوص خارج الكتالوج (صلاحية أُزيلت من الكود وبقيت في دور
 * مخزن) لا تمنح شيئاً، فلا تُحسب. الإدخال الجديد يرفضها zod قبل الوصول إلى هنا.
 */
export function missingPermissions(
  actor: EffectivePermissions,
  required: Iterable<string>,
): PermissionKey[] {
  if (actor.isOwner) return [];
  const missing = new Set<PermissionKey>();
  for (const key of required) {
    if (isPermissionKey(key) && !hasPermission(actor, key)) missing.add(key);
  }
  return [...missing].sort();
}

function isSubset(inner: ReadonlySet<PermissionKey>, outer: ReadonlySet<PermissionKey>): boolean {
  for (const key of inner) if (!outer.has(key)) return false;
  return true;
}

export type ManageMode = 'subset' | 'strict-subset';

/**
 * هل يدير المنفذ الهدف؟ `target` صلاحيات الهدف المسندة (includeDisabled). المالك نعم دائماً؛
 * والهدف المالك لا يديره غير مالك (يُفحص أيضاً بخطأ أوضح: OWNER_PROTECTED).
 */
export function canManageTarget(
  actor: EffectivePermissions,
  target: EffectivePermissions,
  mode: ManageMode,
): boolean {
  if (actor.isOwner) return true;
  if (target.isOwner) return false;
  const actorKeys = permissionSet(actor);
  const targetKeys = permissionSet(target);
  if (!isSubset(targetKeys, actorKeys)) return false;
  return mode === 'subset' || targetKeys.size < actorKeys.size;
}

/** الصلاحيات المحمية التي كانت للمنفذ قبل التغيير وفقدها بعده. */
export function lostGuardedPermissions(
  before: EffectivePermissions,
  after: EffectivePermissions,
): PermissionKey[] {
  if (before.isOwner) return [];
  return GUARDED_ADMIN_PERMISSIONS.filter(
    (key) => hasPermission(before, key) && !hasPermission(after, key),
  );
}
