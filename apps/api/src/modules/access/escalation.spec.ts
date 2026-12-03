import type { PermissionKey, PermissionScope } from '@school/shared';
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

/**
 * السلوك المطلوب حين يُضاف نطاق غير tenant (الإصدار 1.2، DEC-020). معلّق الآن لأن الكتالوج والقاعدة لا
 * يقبلان إلا tenant، والمقارنة الحالية على الأسماء فقط. عند إضافة النطاق: أزل skip، ووسّع
 * الأنواع، واجعل canManageTarget وmissingPermissions تقارنان (الصلاحية + النطاق).
 */
describe('منع التصعيد مع النطاقات (الإصدار 1.2، DEC-020)', () => {
  const BRANCH_X = '00000000-0000-4000-8000-00000000000a';
  const BRANCH_Y = '00000000-0000-4000-8000-00000000000b';
  const scoped = (grants: Array<[PermissionKey, string | null]>): EffectivePermissions => {
    const map = new Map<PermissionKey, PermissionScope[]>();
    for (const [key, branch] of grants) {
      const scope = (branch === null
        ? { type: 'tenant', id: null }
        : { type: 'branch', id: branch }) as unknown as PermissionScope;
      map.set(key, [...(map.get(key) ?? []), scope]);
    }
    return { isOwner: false, grants: map };
  };

  it.skip('الإصدار 1.2: مدير الفرع X لا يدير مستخدماً صلاحياته في الفرع Y', () => {
    const actor = scoped([
      ['users.manage', BRANCH_X],
      ['users.read', BRANCH_X],
    ]);
    const target = scoped([['users.read', BRANCH_Y]]);
    expect(canManageTarget(actor, target, 'subset')).toBe(false);
  });

  it.skip('الإصدار 1.2: نطاق المدرسة يحتوي نطاق الفرع، والعكس لا', () => {
    const schoolWide = scoped([
      ['users.manage', null],
      ['users.read', null],
    ]);
    const branchOnly = scoped([['users.read', BRANCH_X]]);
    expect(canManageTarget(schoolWide, branchOnly, 'subset')).toBe(true);
    expect(
      canManageTarget(
        scoped([
          ['users.manage', BRANCH_X],
          ['users.read', BRANCH_X],
        ]),
        scoped([['users.read', null]]),
        'subset',
      ),
    ).toBe(false);
  });

  it.skip('الإصدار 1.2: لا يمنح أحد صلاحية بنطاق لا يغطيه نطاقه (missingPermissions بالنطاق)', () => {
    // الواجهة الحالية تأخذ أسماء فقط؛ في 1.2 تأخذ (الصلاحية + النطاق) المطلوب منحه.
    const actor = scoped([['users.read', BRANCH_X]]);
    expect(missingPermissions(actor, ['users.read'])).toEqual(['users.read']);
  });
});
