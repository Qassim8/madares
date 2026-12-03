import { Injectable } from '@nestjs/common';
import {
  isHiddenSystemRole,
  type CreateSchoolUserResponse,
  type MembershipStatus,
  type PermissionKey,
} from '@school/shared';
import {
  lastPermissionHolder,
  memberAlreadyExists,
  memberNotFound,
  ownerMembershipLocked,
  ownerProtected,
  permissionDenied,
  permissionEscalation,
  pgErrorCode,
  roleNotAssignable,
  roleNotFound,
  selfActionForbidden,
} from '../access/access-errors.js';
import { hasPermission, type EffectivePermissions } from '../access/effective-permissions.js';
import {
  canManageTarget,
  lostGuardedPermissions,
  missingPermissions,
} from '../access/escalation.js';
import { normalizeEmail } from './auth.service.js';
import { hashPassword } from './crypto/password-hasher.js';
import { generateTempPassword, TEMP_PASSWORD_TTL_HOURS } from './crypto/temp-password.js';
import { AuthDb, type AuthTransaction } from './internal/auth-db.js';
import {
  deleteMembershipRoles,
  findMembershipInTenant,
  findRoles,
  insertMembershipRoles,
  insertSchoolAudit,
  listMembershipRoleIds,
  loadMemberPermissions,
  permissionHolders,
  setMembershipStatus,
  type MemberRow,
  type RoleRow,
} from './internal/admin-store.js';
import {
  findUserByEmail,
  insertMembership,
  insertUserWithTempPassword,
} from './internal/auth-store.js';
import { enterSchoolScope, schoolTransaction, type SchoolAdminActor } from './school-admin.js';

export interface CreateMemberInput {
  email: string;
  fullName: string;
  roleIds: readonly string[];
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort();
}

/**
 * إدارة عضويات المدرسة (الخطوة 02b، AUTH-002 وAUTH-007)، بدور school_auth: الحساب والعضوية
 * والأدوار وفحص التصعيد والتدقيق في معاملة واحدة، بعد القفل الاستشاري للمدرسة.
 */
@Injectable()
export class SchoolMembershipAdmin {
  constructor(private readonly authDb: AuthDb) {}

  /**
   * AUTH-002. البريد غير موجود: حساب جديد بكلمة مؤقتة (24 ساعة، تغييرها إلزامي) تُعاد مرة واحدة.
   * البريد موجود (قيد 02b): عضوية فقط، ولا تتغير كلمة المرور ولا تُعاد. عضو أصلاً: 409.
   */
  async createMember(
    actor: SchoolAdminActor,
    input: CreateMemberInput,
  ): Promise<CreateSchoolUserResponse> {
    const email = normalizeEmail(input.email);
    const roleIds = unique(input.roleIds);
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    const created = await this.mapConflicts(() =>
      this.authDb.transaction(async (trx) => {
        // بلا سياق مدرسة: البريد عام على المنصة (D-7: الرد يكشف للمسؤول أن الحساب موجود).
        const existing = await findUserByEmail(trx, email);
        const userId =
          existing?.id ??
          (await insertUserWithTempPassword(trx, {
            email,
            fullName: input.fullName,
            passwordHash,
            isPlatformAdmin: false,
            tempPasswordTtlHours: TEMP_PASSWORD_TTL_HOURS,
          }));

        await enterSchoolScope(trx, actor.tenantId);
        const actorPerms = await this.actorPermissions(trx, actor);
        const roles = await this.loadRoles(trx, roleIds);
        this.assertAssignable(roles);
        this.assertCanGrant(actorPerms, roles);

        if (existing && (await findMembershipInTenant(trx, actor.tenantId, userId))) {
          throw memberAlreadyExists();
        }
        const membershipId = await insertMembership(trx, {
          tenantId: actor.tenantId,
          userId,
          isOwner: false,
        });
        await insertMembershipRoles(trx, {
          tenantId: actor.tenantId,
          membershipId,
          roleIds,
          createdBy: actor.userId,
        });
        await insertSchoolAudit(trx, {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: 'member.created',
          entityType: 'membership',
          entityId: membershipId,
          after: { userId, roleIds, accountExisted: existing !== undefined },
          requestId: actor.meta.requestId,
        });
        return { userId, membershipId, accountExisted: existing !== undefined };
      }),
    );

    return {
      ...created,
      tempPassword: created.accountExisted ? null : tempPassword,
      tempPasswordExpiresInHours: created.accountExisted ? null : TEMP_PASSWORD_TTL_HOURS,
    };
  }

  /** يستبدل أدوار العضو (نطاق tenant). */
  setRoles(
    actor: SchoolAdminActor,
    targetUserId: string,
    roleIds: readonly string[],
    reason: string | null,
  ): Promise<string[]> {
    const next = unique(roleIds);
    return schoolTransaction(this.authDb, actor.tenantId, async (trx) => {
      const before = await this.actorPermissions(trx, actor);
      const target = await this.loadManagedTarget(trx, actor, before, targetUserId);

      const current = await listMembershipRoleIds(trx, target.membershipId);
      const added = next.filter((id) => !current.includes(id));
      const removed = current.filter((id) => !next.includes(id));
      // كل دور يُمنح أو يُسحب يجب أن يملك المنفذ صلاحياته كلها.
      const loaded = await this.loadRoles(trx, [...added, ...removed]);
      // السحب مسموح دائماً (تنظيف)، أما الإسناد فلا يشمل المخفي.
      this.assertAssignable(loaded.filter((role) => added.includes(role.id)));
      this.assertCanGrant(before, loaded);

      await deleteMembershipRoles(trx, target.membershipId, removed);
      await insertMembershipRoles(trx, {
        tenantId: actor.tenantId,
        membershipId: target.membershipId,
        roleIds: added,
        createdBy: actor.userId,
      });

      if (targetUserId === actor.userId) await this.assertNotLastHolder(trx, actor, before);

      await insertSchoolAudit(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'member.roles_changed',
        entityType: 'membership',
        entityId: target.membershipId,
        reason,
        before: { userId: targetUserId, roleIds: current },
        after: { userId: targetUserId, roleIds: next },
        requestId: actor.meta.requestId,
      });
      return next;
    });
  }

  /**
   * AUTH-007: تعطيل العضوية أو تفعيلها. يسري في الطلب التالي (AuthGuard، كما في 02a).
   * عضوية المالك لا تُعدَّل من المدرسة ولو بيد مالك آخر (سياسة RESTRICTIVE في القاعدة أيضاً).
   */
  async setStatus(
    actor: SchoolAdminActor,
    targetUserId: string,
    status: MembershipStatus,
    reason: string,
  ): Promise<void> {
    if (targetUserId === actor.userId) throw selfActionForbidden();
    await schoolTransaction(this.authDb, actor.tenantId, async (trx) => {
      const actorPerms = await this.actorPermissions(trx, actor);
      const target = await this.loadManagedTarget(trx, actor, actorPerms, targetUserId);
      if (target.isOwner) throw ownerMembershipLocked();
      if (target.status === status) return;

      await setMembershipStatus(trx, target.membershipId, status);
      await insertSchoolAudit(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: status === 'disabled' ? 'member.disabled' : 'member.enabled',
        entityType: 'membership',
        entityId: target.membershipId,
        reason,
        before: { userId: targetUserId, status: target.status },
        after: { userId: targetUserId, status },
        requestId: actor.meta.requestId,
      });
    });
  }

  /** صلاحيات المنفذ الحالية داخل المعاملة (بعد القفل)، مع إعادة التحقق من users.manage. */
  private async actorPermissions(
    trx: AuthTransaction,
    actor: SchoolAdminActor,
  ): Promise<EffectivePermissions> {
    const perms = await loadMemberPermissions(trx, actor.tenantId, actor.userId);
    if (!hasPermission(perms, 'users.manage')) throw permissionDenied('users.manage');
    return perms;
  }

  /**
   * الهدف عضو في هذه المدرسة (وإلا 404 دون كشف وجوده)، ولا يدير المالكَ إلا مالك، وصلاحيات
   * الهدف المسندة (حتى لو معطّلاً) جزء من صلاحيات المنفذ (subset).
   */
  private async loadManagedTarget(
    trx: AuthTransaction,
    actor: SchoolAdminActor,
    actorPerms: EffectivePermissions,
    targetUserId: string,
  ): Promise<MemberRow> {
    const target = await findMembershipInTenant(trx, actor.tenantId, targetUserId);
    if (target === undefined) throw memberNotFound();
    if (target.isOwner && !actorPerms.isOwner) throw ownerProtected();
    const targetPerms = await loadMemberPermissions(trx, actor.tenantId, targetUserId, {
      includeDisabled: true,
    });
    if (!canManageTarget(actorPerms, targetPerms, 'subset')) throw permissionEscalation();
    return target;
  }

  private async loadRoles(trx: AuthTransaction, roleIds: readonly string[]): Promise<RoleRow[]> {
    const roles = await findRoles(trx, roleIds);
    if (roles.length !== new Set(roleIds).size) throw roleNotFound();
    return roles;
  }

  /** الأدوار المخفية في الإصدار 1 لا تُسند (400). */
  private assertAssignable(roles: readonly RoleRow[]): void {
    if (roles.some((role) => isHiddenSystemRole(role.systemKey))) throw roleNotAssignable();
  }

  private assertCanGrant(actorPerms: EffectivePermissions, roles: readonly RoleRow[]): void {
    const missing = missingPermissions(
      actorPerms,
      roles.flatMap((role) => role.permissions),
    );
    if (missing.length > 0) throw permissionEscalation(missing);
  }

  private async assertNotLastHolder(
    trx: AuthTransaction,
    actor: SchoolAdminActor,
    before: EffectivePermissions,
  ): Promise<void> {
    const after = await loadMemberPermissions(trx, actor.tenantId, actor.userId);
    const lost: PermissionKey[] = [];
    for (const key of lostGuardedPermissions(before, after)) {
      if ((await permissionHolders(trx, key)).length === 0) lost.push(key);
    }
    if (lost.length > 0) throw lastPermissionHolder(lost);
  }

  /** طلبان متزامنان بالبريد نفسه: قيد التفرد يرفض الثاني، والرد 409 لا خطأ قاعدة خام. */
  private async mapConflicts<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (pgErrorCode(error) === '23505') throw memberAlreadyExists();
      throw error;
    }
  }
}
