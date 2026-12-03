import { Users } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { makeMe } from '../test/render';
import { SCHOOL_NAV, visibleNavItems, type NavItem } from './nav';

describe('visibleNavItems: الإخفاء حسب permissions', () => {
  const guarded: NavItem = {
    id: 'users',
    labelKey: 'layout.nav.home',
    icon: Users,
    to: '/users',
    permission: 'users.read',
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
      visibleNavItems(items, makeMe({ permissions: ['users.read'] })).map((i) => i.id),
    ).toEqual(['home', 'users']);
    expect(
      visibleNavItems(items, makeMe({ permissions: ['users.manage'] })).map((i) => i.id),
    ).toEqual(['home']);
  });
  it('بلا جلسة: العناصر المقيّدة مخفية', () => {
    expect(visibleNavItems([guarded], null)).toEqual([]);
  });
});
