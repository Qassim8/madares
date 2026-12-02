import type { PermissionKey } from '@school/shared';
import { resolvePermissions, type EffectivePermissions } from './effective-permissions.js';
import { canManageTarget, lostGuardedPermissions, missingPermissions } from './escalation.js';

const member = (...keys: PermissionKey[]): EffectivePermissions =>
  resolvePermissions(
    { status: 'active', isOwner: false },
    keys.map((permission) => ({ permission, scopeType: 'tenant', scopeId: null })),
  );
const OWNER = resolvePermissions({ status: 'active', isOwner: true }, []);

describe('missingPermissions (لا منح لما لا يملكه المنفذ)', () => {
  it('يعيد الناقص مرتباً بلا تكرار', () => {
    expect(
      missingPermissions(member('users.read'), [
        'users.manage',
        'users.read',
        'roles.read',
        'users.manage',
      ]),
    ).toEqual(['roles.read', 'users.manage']);
  });

  it('المالك لا ينقصه شيء، والمفاتيح خارج الكتالوج لا تُحسب', () => {
    expect(missingPermissions(OWNER, ['users.manage', 'x.y'])).toEqual([]);
    expect(missingPermissions(member(), ['users.everything'])).toEqual([]);
  });
});

describe('canManageTarget', () => {
  const gm = member('roles.read', 'users.manage', 'users.read', 'users.reset_password');

  it('subset: المساوي والأصغر نعم، والأكبر أو المختلف لا', () => {
    expect(canManageTarget(gm, gm, 'subset')).toBe(true);
    expect(canManageTarget(gm, member('users.read'), 'subset')).toBe(true);
    expect(canManageTarget(gm, member(), 'subset')).toBe(true);
    expect(canManageTarget(gm, member('roles.manage'), 'subset')).toBe(false);
    expect(canManageTarget(member('users.read'), gm, 'subset')).toBe(false);
  });

  it('strict-subset (D-2): المساوي لا، والأصغر فعلاً نعم', () => {
    expect(canManageTarget(gm, member(...gm.grants.keys()), 'strict-subset')).toBe(false);
    expect(canManageTarget(gm, member('users.read'), 'strict-subset')).toBe(true);
    expect(canManageTarget(member(), member(), 'strict-subset')).toBe(false);
  });

  it('المالك يدير الجميع، والمالك لا يديره غيره', () => {
    expect(canManageTarget(OWNER, OWNER, 'strict-subset')).toBe(true);
    expect(canManageTarget(OWNER, gm, 'strict-subset')).toBe(true);
    expect(canManageTarget(gm, OWNER, 'subset')).toBe(false);
  });
});

describe('lostGuardedPermissions', () => {
  it('يرصد فقد users.manage أو roles.manage فقط', () => {
    const before = member('roles.manage', 'users.manage', 'users.read');
    expect(lostGuardedPermissions(before, member('users.read'))).toEqual([
      'users.manage',
      'roles.manage',
    ]);
    expect(lostGuardedPermissions(before, member('roles.manage', 'users.manage'))).toEqual([]);
    expect(lostGuardedPermissions(OWNER, member())).toEqual([]);
  });
});
