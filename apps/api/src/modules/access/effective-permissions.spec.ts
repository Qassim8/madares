import { PERMISSION_KEYS } from '@school/shared';
import {
  hasPermission,
  permissionSet,
  resolvePermissions,
  scopesFor,
  type MemberGrantRow,
} from './effective-permissions.js';

const grant = (permission: string, scopeType = 'tenant', scopeId: string | null = null) =>
  ({ permission, scopeType, scopeId }) satisfies MemberGrantRow;

const ACTIVE = { status: 'active', isOwner: false } as const;

describe('resolvePermissions', () => {
  it('لا عضوية: لا شيء', () => {
    expect(permissionSet(resolvePermissions(undefined, [grant('users.read')])).size).toBe(0);
  });

  it('المالك يملك كل الكتالوج دون أدوار', () => {
    const owner = resolvePermissions({ status: 'active', isOwner: true }, []);
    expect(owner.isOwner).toBe(true);
    expect([...permissionSet(owner)].sort()).toEqual([...PERMISSION_KEYS]);
  });

  it('عضوية معطلة: لا شيء، حتى للمالك؛ وincludeDisabled يعيد المسند للمقارنة', () => {
    const rows = [grant('users.read')];
    expect(
      permissionSet(resolvePermissions({ status: 'disabled', isOwner: false }, rows)).size,
    ).toBe(0);
    expect(
      permissionSet(resolvePermissions({ status: 'disabled', isOwner: true }, rows)).size,
    ).toBe(0);
    const assigned = resolvePermissions({ status: 'disabled', isOwner: false }, rows, {
      includeDisabled: true,
    });
    expect([...permissionSet(assigned)]).toEqual(['users.read']);
  });

  it('اتحاد الأدوار بلا تكرار النطاق', () => {
    const perms = resolvePermissions(ACTIVE, [
      grant('users.read'),
      grant('users.read'),
      grant('roles.read'),
    ]);
    expect([...permissionSet(perms)].sort()).toEqual(['roles.read', 'users.read']);
    expect(scopesFor(perms, 'users.read')).toEqual([{ type: 'tenant', id: null }]);
  });

  it('صلاحية خارج الكتالوج أو نطاق غير مدعوم: لا تمنح شيئاً', () => {
    const perms = resolvePermissions(ACTIVE, [
      grant('users.everything'),
      grant('users.manage', 'branch', '00000000-0000-4000-8000-000000000000'),
      grant('users.read', 'tenant', '00000000-0000-4000-8000-000000000000'),
    ]);
    expect(permissionSet(perms).size).toBe(0);
    expect(hasPermission(perms, 'users.manage')).toBe(false);
    expect(scopesFor(perms, 'users.manage')).toEqual([]);
  });
});
