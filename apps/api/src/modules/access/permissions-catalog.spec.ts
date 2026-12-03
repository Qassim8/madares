import {
  DEFAULT_ROLES,
  HIDDEN_SYSTEM_ROLES_UNTIL_1_2,
  isHiddenSystemRole,
  isPermissionKey,
  PERMISSION_KEY_PATTERN,
  PERMISSION_KEYS,
  PERMISSIONS,
} from '@school/shared';
import { RequirePermission } from './access.decorators.js';

describe('كتالوج الصلاحيات', () => {
  it('كل مفتاح بصيغة module.action أو module.resource.action، ووصفه عربي غير فارغ', () => {
    for (const [key, { description }] of Object.entries(PERMISSIONS)) {
      expect({ key, valid: PERMISSION_KEY_PATTERN.test(key) }).toEqual({ key, valid: true });
      expect(description.trim().length).toBeGreaterThan(0);
      expect(description).toMatch(/[\u0600-\u06FF]/);
    }
  });

  it('الصيغة تقبل جزأين أو ثلاثة فقط (D-1)', () => {
    for (const ok of ['users.read', 'fees.payment.create', 'transport.route_stop.update']) {
      expect(PERMISSION_KEY_PATTERN.test(ok)).toBe(true);
    }
    for (const bad of [
      'users',
      'a.b.c.d',
      'Users.read',
      'users.',
      '.read',
      'users..read',
      'users.read ',
      '1users.read',
      'users-x.read',
    ]) {
      expect({ bad, valid: PERMISSION_KEY_PATTERN.test(bad) }).toEqual({ bad, valid: false });
    }
  });

  it('PERMISSION_KEYS مرتبة وتطابق الكتالوج', () => {
    expect(PERMISSION_KEYS).toEqual(Object.keys(PERMISSIONS).sort());
  });

  it('isPermissionKey لا يقبل خصائص النموذج الأولي', () => {
    expect(isPermissionKey('users.read')).toBe(true);
    for (const bad of ['toString', '__proto__', 'constructor', 'users.everything']) {
      expect(isPermissionKey(bad)).toBe(false);
    }
  });

  it('الأدوار الافتراضية ستة، بمفاتيح فريدة، وصلاحياتها من الكتالوج ومرتبة بلا تكرار', () => {
    expect(DEFAULT_ROLES.map((r) => r.systemKey)).toEqual([
      'general_manager',
      'branch_manager',
      'accountant',
      'academic_supervisor',
      'transport_supervisor',
      'teacher',
    ]);
    expect(new Set(DEFAULT_ROLES.map((r) => r.name)).size).toBe(6);
    for (const role of DEFAULT_ROLES) {
      expect(role.permissions.every(isPermissionKey)).toBe(true);
      expect([...role.permissions]).toEqual([...new Set(role.permissions)].sort());
    }
  });

  it('@RequirePermission يرفض مفتاحاً خارج الكتالوج عند التعريف', () => {
    expect(() => RequirePermission('users.everything' as never)).toThrow(/الكتالوج/);
  });
});

describe('الأدوار الافتراضية المخفية في الإصدار 1 (HIDDEN_SYSTEM_ROLES_UNTIL_1_2)', () => {
  it('القائمة تحوي branch_manager وحده، وكل عنصر فيها دور افتراضي معرّف', () => {
    expect(HIDDEN_SYSTEM_ROLES_UNTIL_1_2).toEqual(['branch_manager']);
    const keys = DEFAULT_ROLES.map((role) => role.systemKey);
    for (const hidden of HIDDEN_SYSTEM_ROLES_UNTIL_1_2) expect(keys).toContain(hidden);
  });

  it('يبقى الدور في DEFAULT_ROLES (البذر) ولا تُخفى بقية الأدوار', () => {
    expect(DEFAULT_ROLES.some((role) => role.systemKey === 'branch_manager')).toBe(true);
    for (const role of DEFAULT_ROLES) {
      expect({ key: role.systemKey, hidden: isHiddenSystemRole(role.systemKey) }).toEqual({
        key: role.systemKey,
        hidden: role.systemKey === 'branch_manager',
      });
    }
  });

  it('isHiddenSystemRole: الدور المخصص (null/undefined) ظاهر دائماً', () => {
    expect(isHiddenSystemRole(null)).toBe(false);
    expect(isHiddenSystemRole(undefined)).toBe(false);
    expect(isHiddenSystemRole('custom')).toBe(false);
    expect(isHiddenSystemRole('branch_manager')).toBe(true);
  });
});
