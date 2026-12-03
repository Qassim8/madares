import type { PermissionKey } from './permissions.js';

/** أنواع واجهات المستخدمين والأدوار وإعادة التعيين (الخطوة 02b). */

export type MembershipStatus = 'active' | 'disabled';

export interface SchoolMemberRole {
  id: string;
  name: string;
  isSystem: boolean;
}

/** عضو في المدرسة المختارة (GET /api/users). لا بيانات عن مدارس أخرى. */
export interface SchoolMember {
  userId: string;
  membershipId: string;
  fullName: string;
  email: string;
  status: MembershipStatus;
  isOwner: boolean;
  isLocked: boolean;
  roles: SchoolMemberRole[];
}

/** GET /api/users: صفحة من أعضاء المدرسة (ترقيم من الخادم، DataTable). */
export interface SchoolMembersPage {
  items: SchoolMember[];
  /** عدد المطابقين قبل الترقيم. */
  total: number;
  page: number;
  pageSize: number;
}

/**
 * أيام الدوام بترقيم ISO: 1 الاثنين ... 7 الأحد. الافتراضي الأحد إلى الخميس (7 و1 و2 و3 و4).
 * الإعدادات على مستوى المدرسة، والفرع الرئيسي المخفي يرثها (DEC-020، ORG-010).
 */
export const DEFAULT_WORK_DAYS: readonly number[] = [1, 2, 3, 4, 7];

/** GET /api/school: الاسم والمنطقة الزمنية (قراءة فقط؛ التعديل عبر إدارة المنصة) وأيام الدوام. */
export interface SchoolSettings {
  name: string;
  defaultTimezone: string;
  /** مرتبة تصاعدياً بلا تكرار. */
  workDays: number[];
}

/** عطلة أو إجازة: التاريخان شاملان بصيغة YYYY-MM-DD. */
export interface SchoolHoliday {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
}

/** POST /api/users (AUTH-002). */
export interface CreateSchoolUserResponse {
  userId: string;
  membershipId: string;
  /** true: الحساب موجود مسبقاً، فأُضيفت العضوية فقط ولم تتغير كلمة مروره. */
  accountExisted: boolean;
  /** تُعرض مرة واحدة فقط (حساب جديد)، وnull للحساب الموجود. */
  tempPassword: string | null;
  tempPasswordExpiresInHours: number | null;
}

/** كلمة مرور مؤقتة صدرت لمستخدم (إعادة تعيين). تُعرض مرة واحدة فقط. */
export interface TempPasswordIssued {
  userId: string;
  tempPassword: string;
  expiresInHours: number;
}

export interface RoleView {
  id: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
  isSystem: boolean;
  systemKey: string | null;
  memberCount: number;
}

export interface PermissionCatalogEntry {
  key: PermissionKey;
  description: string;
}

/** طلب إعادة تعيين مفتوح موجّه إلى المدرسة المختارة. */
export interface SchoolResetRequestView {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  requestedAt: string;
  expiresAt: string;
}

/** طلب إعادة تعيين مفتوح في قائمة مدير المنصة. */
export interface PlatformResetRequestView extends SchoolResetRequestView {
  /** التوجيه المخزن وقت الطلب؛ قد يكون school وتغيّر توجيهه الآن إلى المنصة. */
  storedRoute: 'school' | 'platform';
}
