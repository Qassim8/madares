import { Users } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { makeMe } from '../test/render';
import { SCHOOL_NAV, visibleNavItems, type NavItem } from './nav';

describe('visibleNavItems: الإخفاء حسب permissions', () => {
  const guarded: NavItem = {
    id: 'users',
    labelKey: 'layout.nav.home',
    icon: Users,
    to: '/students',
    permission: 'students.read',
  };

  it('الرئيسية بلا صلاحية مطلوبة: تظهر لعضو بلا صلاحيات', () => {
    expect(visibleNavItems(SCHOOL_NAV, makeMe({ permissions: [] })).map((i) => i.id)).toEqual([
      'home',
    ]);
  });
  it('عنصر مقيّد يظهر لمن يملك صلاحيته فقط', () => {
    const items = [...SCHOOL_NAV, guarded];
    expect(visibleNavItems(items, makeMe({ permissions: [] })).map((i) => i.id)).toEqual(['home']);
    expect(
      visibleNavItems(items, makeMe({ permissions: ['students.read'] })).map((i) => i.id),
    ).toEqual(['home', 'users']);
    expect(
      visibleNavItems(items, makeMe({ permissions: ['users.manage'] })).map((i) => i.id),
    ).toEqual(['home']);
  });
  it('بلا جلسة: العناصر المقيّدة مخفية', () => {
    expect(visibleNavItems([guarded], null)).toEqual([]);
  });
});

describe('عناصر الإعدادات (الخطوة 04)', () => {
  const ids = (permissions: string[]) =>
    visibleNavItems(SCHOOL_NAV, makeMe({ permissions })).map((i) => i.id);

  it('كل عنصر إعدادات مربوط بصلاحيته', () => {
    expect(ids(['users.read'])).toEqual(['home', 'settings-users']);
    expect(ids(['roles.read'])).toEqual(['home', 'settings-roles']);
    expect(ids(['users.reset_password'])).toEqual(['home', 'settings-reset-requests']);
    expect(ids(['settings.read'])).toEqual(['home', 'settings-school']);
  });
  it('صلاحيات الإدارة وحدها لا تُظهر شيئاً (manage لا يعني read)', () => {
    expect(ids(['users.manage', 'roles.manage', 'settings.manage'])).toEqual(['home']);
  });
  it('المدير العام الافتراضي يرى الأربعة', () => {
    expect(ids(['users.read', 'roles.read', 'users.reset_password', 'settings.read'])).toHaveLength(
      5,
    );
  });
  it('عناصر الإعدادات كلها تحت قسم واحد متصل (عنوان القسم يظهر مرة)', () => {
    const sections = SCHOOL_NAV.map((i) => i.section);
    expect(sections).toEqual([undefined, 'settings', 'settings', 'settings', 'settings']);
  });
});
