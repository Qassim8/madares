import {
  Building2,
  Home,
  KeyRound,
  School,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { AuthMeResponse } from '@school/shared';
import type { MessageKey } from '../i18n/t';
import { can } from '../lib/auth/session';

export interface NavItem {
  id: string;
  labelKey: MessageKey;
  icon: LucideIcon;
  to: string;
  /** الصلاحية المطلوبة لظهور العنصر (للإخفاء فقط؛ الخادم يفحص دائماً). بلا صلاحية = للجميع. */
  permission?: string;
  /** يطابق المسار بالتمام (للرئيسية). */
  end?: boolean;
  /** عنوان قسم يسبق أول عنصر منه في القائمة. */
  section?: 'settings';
  /** عدّاد بجانب العنصر (طلبات إعادة التعيين المفتوحة). */
  badge?: 'resetRequests';
}

/**
 * عناصر قائمة المدرسة: الملف الوحيد الذي تعدّله كل خطوة قادمة لإضافة عنصرها
 * (docs/design/ui-guidelines.md §5.1 تحدد خطوة كل عنصر). مثال:
 *   { id: 'students', labelKey: 'layout.nav.students', icon: Users, to: '/students', permission: 'students.read' }
 */
export const SCHOOL_NAV: readonly NavItem[] = [
  { id: 'home', labelKey: 'layout.nav.home', icon: Home, to: '/', end: true },
  {
    id: 'settings-users',
    labelKey: 'layout.nav.users',
    icon: Users,
    to: '/settings/users',
    permission: 'users.read',
    section: 'settings',
  },
  {
    id: 'settings-roles',
    labelKey: 'layout.nav.roles',
    icon: ShieldCheck,
    to: '/settings/roles',
    permission: 'roles.read',
    section: 'settings',
  },
  {
    id: 'settings-reset-requests',
    labelKey: 'layout.nav.resetRequests',
    icon: KeyRound,
    to: '/settings/reset-requests',
    permission: 'users.reset_password',
    section: 'settings',
    badge: 'resetRequests',
  },
  {
    id: 'settings-school',
    labelKey: 'layout.nav.school',
    icon: School,
    to: '/settings/school',
    permission: 'settings.read',
    section: 'settings',
  },
];

/** قائمة المنصة (الخطوة 04p تضيف عناصرها). */
export const PLATFORM_NAV: readonly NavItem[] = [
  {
    id: 'platform-home',
    labelKey: 'layout.nav.platformHome',
    icon: Building2,
    to: '/platform',
    end: true,
  },
];

export function visibleNavItems(
  items: readonly NavItem[],
  me: AuthMeResponse | null,
): readonly NavItem[] {
  return items.filter((item) => can(me, item.permission));
}
