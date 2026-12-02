import { Injectable } from '@nestjs/common';
import type { SchoolResetRequestView, TempPasswordIssued } from '@school/shared';
import {
  memberNotFound,
  ownerProtected,
  permissionDenied,
  permissionEscalation,
  resetRequestNotFound,
  resetRequestNotOpen,
  resetRoutedToPlatform,
  selfActionForbidden,
} from '../access/access-errors.js';
import { hasPermission, type EffectivePermissions } from '../access/effective-permissions.js';
import { canManageTarget } from '../access/escalation.js';
import { hashPassword } from './crypto/password-hasher.js';
import { generateTempPassword, TEMP_PASSWORD_TTL_HOURS } from './crypto/temp-password.js';
import {
  AuthDb,
  setTargetUserContext,
  setTenantContext,
  type AuthTransaction,
} from './internal/auth-db.js';
import {
  approveOpenRequestsOf,
  findMembershipInTenant,
  findResetRequest,
  insertSchoolAudit,
  listOpenRequests,
  loadMemberPermissions,
  markRequestExpired,
  rerouteRequestToPlatform,
  resolveRequest,
} from './internal/admin-store.js';
import {
  findUserById,
  listAllMemberships,
  revokeUserSessions,
  setTemporaryPassword,
  unlockUser,
} from './internal/auth-store.js';
import { routeResetRequest } from './password-reset.service.js';
import { schoolTransaction, type SchoolAdminActor } from './school-admin.js';

/** نتيجة تُثبَّت (commit) ثم يُرمى خطؤها: التحويل إلى المنصة والانتهاء يجب أن يبقيا. */
type Outcome<T> = { kind: 'ok'; value: T } | { kind: 'rerouted' } | { kind: 'expired' };

/**
 * هل توجيه إعادة التعيين لهذا المستخدم هو "school" لهذه المدرسة نفسها، الآن؟ القاعدة الوحيدة:
 * routeResetRequest (02a)، محسوبة على العضويات الحالية لحظة التنفيذ. يضبط app.target_user_id،
 * وهو أيضاً شرط سياسات RLS لأي تعديل لاحق على هذا المستخدم في المعاملة.
 */
async function isRoutedToSchool(
  trx: AuthTransaction,
  tenantId: string,
  userId: string,
): Promise<boolean> {
  await setTargetUserContext(trx, userId);
  const user = await findUserById(trx, userId);
  if (user === undefined) return false;
  const routing = routeResetRequest(user.isPlatformAdmin, await listAllMemberships(trx, userId));
  return routing?.routedTo === 'school' && routing.targetTenantId === tenantId;
}

/**
 * إعادة التعيين وفك القفل ومعالجة الطلبات داخل المدرسة (الخطوة 02b، AUTH-003/003a).
 * القاعدة الحاكمة: لا شيء من ذلك إلا إن كان التوجيه "school" لهذه المدرسة لحظة التنفيذ
 * (isRoutedToSchool)، ثم صلاحيات الهدف جزء أصغر فعلاً من صلاحيات المنفذ (D-2)، والمالك يدير الجميع.
 * القاعدة نفسها مفروضة في القاعدة (app_auth_school_may_reset في سياسات users وsessions والطلبات).
 */
@Injectable()
export class SchoolPasswordAdmin {
  constructor(private readonly authDb: AuthDb) {}

  /** الطلبات المفتوحة التي ما زال توجيهها هذه المدرسة الآن. */
  listRequests(tenantId: string): Promise<SchoolResetRequestView[]> {
    return this.authDb.transaction(async (trx) => {
      await setTenantContext(trx, tenantId);
      const visible: SchoolResetRequestView[] = [];
      for (const request of await listOpenRequests(trx)) {
        if (!(await isRoutedToSchool(trx, tenantId, request.userId))) continue;
        visible.push({
          id: request.id,
          userId: request.userId,
          fullName: request.fullName,
          email: request.email,
          requestedAt: request.requestedAt.toISOString(),
          expiresAt: request.expiresAt.toISOString(),
        });
      }
      return visible;
    });
  }

  /** AUTH-003a: إعادة تعيين مباشرة دون طلب. */
  async resetPassword(
    actor: SchoolAdminActor,
    targetUserId: string,
    reason: string,
  ): Promise<TempPasswordIssued> {
    if (targetUserId === actor.userId) throw selfActionForbidden();
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    await schoolTransaction(this.authDb, actor.tenantId, async (trx) => {
      await this.assertMayReset(trx, actor, targetUserId);
      const revoked = await this.applyTempPassword(trx, targetUserId, passwordHash);
      const closedRequests = await approveOpenRequestsOf(trx, targetUserId, actor.userId);
      await insertSchoolAudit(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'user.password_reset',
        entityType: 'user',
        entityId: targetUserId,
        reason,
        after: { revokedSessions: revoked, closedRequests },
        requestId: actor.meta.requestId,
      });
    });
    return { userId: targetUserId, tempPassword, expiresInHours: TEMP_PASSWORD_TTL_HOURS };
  }

  /** فك قفل الدخول (قيد 02b: القاعدة نفسها). */
  async unlock(actor: SchoolAdminActor, targetUserId: string, reason: string): Promise<void> {
    if (targetUserId === actor.userId) throw selfActionForbidden();
    await schoolTransaction(this.authDb, actor.tenantId, async (trx) => {
      await this.assertMayReset(trx, actor, targetUserId);
      if ((await unlockUser(trx, targetUserId)) !== 1) {
        throw new Error('رفضت القاعدة فك القفل رغم موافقة الخدمة: تعارض بين القاعدتين');
      }
      await insertSchoolAudit(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'user.unlocked',
        entityType: 'user',
        entityId: targetUserId,
        reason,
        requestId: actor.meta.requestId,
      });
    });
  }

  /**
   * الموافقة: يُعاد حساب التوجيه. إن لم يعد "school" لهذه المدرسة يُحوَّل الطلب إلى المنصة
   * (يُثبَّت) ويُرد 409. وإلا: كلمة مؤقتة تُعاد مرة واحدة، وفك القفل، وإلغاء كل الجلسات، وإغلاق الطلب.
   */
  async approveRequest(
    actor: SchoolAdminActor,
    requestId: string,
    reason: string | null,
  ): Promise<TempPasswordIssued> {
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    const outcome = await schoolTransaction(
      this.authDb,
      actor.tenantId,
      async (trx): Promise<Outcome<string>> => {
        const request = await this.openRequest(trx, requestId);
        if (request.expired) {
          await markRequestExpired(trx, requestId);
          return { kind: 'expired' };
        }
        if (!(await isRoutedToSchool(trx, actor.tenantId, request.userId))) {
          await this.actorPermissions(trx, actor);
          return { kind: 'rerouted' };
        }
        if (request.userId === actor.userId) throw selfActionForbidden();
        await this.assertMayReset(trx, actor, request.userId);

        const revoked = await this.applyTempPassword(trx, request.userId, passwordHash);
        await this.resolve(trx, requestId, 'approved', actor.userId);
        await insertSchoolAudit(trx, {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: 'password_reset_request.approved',
          entityType: 'password_reset_request',
          entityId: requestId,
          reason,
          after: { userId: request.userId, revokedSessions: revoked },
          requestId: actor.meta.requestId,
        });
        return { kind: 'ok', value: request.userId };
      },
    );
    const userId = await this.settle(actor, requestId, outcome);
    return { userId, tempPassword, expiresInHours: TEMP_PASSWORD_TTL_HOURS };
  }

  /** الرفض بالقاعدة نفسها: طلب لم يعد لهذه المدرسة يُحوَّل إلى المنصة بدل رفضه. */
  async rejectRequest(actor: SchoolAdminActor, requestId: string, reason: string): Promise<void> {
    const outcome = await schoolTransaction(
      this.authDb,
      actor.tenantId,
      async (trx): Promise<Outcome<null>> => {
        const request = await this.openRequest(trx, requestId);
        if (request.expired) {
          await markRequestExpired(trx, requestId);
          return { kind: 'expired' };
        }
        if (!(await isRoutedToSchool(trx, actor.tenantId, request.userId))) {
          await this.actorPermissions(trx, actor);
          return { kind: 'rerouted' };
        }
        await this.actorPermissions(trx, actor);
        await this.resolve(trx, requestId, 'rejected', actor.userId);
        await insertSchoolAudit(trx, {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: 'password_reset_request.rejected',
          entityType: 'password_reset_request',
          entityId: requestId,
          reason,
          after: { userId: request.userId },
          requestId: actor.meta.requestId,
        });
        return { kind: 'ok', value: null };
      },
    );
    await this.settle(actor, requestId, outcome);
  }

  /** يُنهي النتيجة بعد التثبيت: التحويل إلى المنصة (معاملته الخاصة) ثم الخطأ. */
  private async settle<T>(
    actor: SchoolAdminActor,
    requestId: string,
    outcome: Outcome<T>,
  ): Promise<T> {
    if (outcome.kind === 'rerouted') {
      await this.reroute(actor, requestId);
      throw resetRoutedToPlatform();
    }
    if (outcome.kind === 'expired') throw resetRequestNotOpen();
    return outcome.value;
  }

  private async actorPermissions(
    trx: AuthTransaction,
    actor: SchoolAdminActor,
  ): Promise<EffectivePermissions> {
    const perms = await loadMemberPermissions(trx, actor.tenantId, actor.userId);
    if (!hasPermission(perms, 'users.reset_password')) {
      throw permissionDenied('users.reset_password');
    }
    return perms;
  }

  /**
   * الهدف عضو هنا، وليس مالكاً (إلا لمالك، وتوجيه المالك للمنصة أصلاً)، والتوجيه لهذه المدرسة،
   * وصلاحياته جزء أصغر فعلاً من صلاحيات المنفذ (strict subset).
   */
  private async assertMayReset(
    trx: AuthTransaction,
    actor: SchoolAdminActor,
    targetUserId: string,
  ): Promise<void> {
    const actorPerms = await this.actorPermissions(trx, actor);
    const target = await findMembershipInTenant(trx, actor.tenantId, targetUserId);
    if (target === undefined) throw memberNotFound();
    if (target.isOwner && !actorPerms.isOwner) throw ownerProtected();
    if (!(await isRoutedToSchool(trx, actor.tenantId, targetUserId))) {
      throw resetRoutedToPlatform();
    }
    const targetPerms = await loadMemberPermissions(trx, actor.tenantId, targetUserId, {
      includeDisabled: true,
    });
    if (!canManageTarget(actorPerms, targetPerms, 'strict-subset')) throw permissionEscalation();
  }

  /** كلمة مؤقتة (تُجبر على التغيير، 24 ساعة، وتفك القفل) وإلغاء كل الجلسات (AUTH-006). */
  private async applyTempPassword(
    trx: AuthTransaction,
    userId: string,
    passwordHash: string,
  ): Promise<number> {
    if ((await setTemporaryPassword(trx, userId, passwordHash, TEMP_PASSWORD_TTL_HOURS)) !== 1) {
      throw new Error('رفضت القاعدة إعادة التعيين رغم موافقة الخدمة: تعارض بين القاعدتين');
    }
    return revokeUserSessions(trx, userId, 'admin_reset');
  }

  private async openRequest(
    trx: AuthTransaction,
    requestId: string,
  ): Promise<{ userId: string; expired: boolean }> {
    // RLS: لا يُرى إلا طلب موجّه إلى هذه المدرسة.
    const request = await findResetRequest(trx, requestId);
    if (request === undefined) throw resetRequestNotFound();
    if (request.status !== 'open') throw resetRequestNotOpen();
    return request;
  }

  private async resolve(
    trx: AuthTransaction,
    requestId: string,
    status: 'approved' | 'rejected',
    actorUserId: string,
  ): Promise<void> {
    if ((await resolveRequest(trx, requestId, status, actorUserId)) !== 1) {
      throw new Error('تعذّر إغلاق الطلب رغم موافقة الخدمة: تعارض بين القاعدتين');
    }
  }

  /**
   * التحويل إلى المنصة في معاملة مستقلة بلا سياق مدرسة: سياسة القراءة في سياق المدرسة لا تُظهر
   * إلا طلبات موجّهة إليها، فلا تستطيع المدرسة كتابة صف يخرج من نطاقها (ولا رؤيته بعدها). يُعاد
   * التحقق هنا من أن الطلب ما زال مفتوحاً وموجّهاً لهذه المدرسة، وأن التوجيه المحسوب الآن ليس لها،
   * فلا يُحوَّل إلا ما يستحق التحويل فعلاً. ثم يُسجَّل التدقيق في المدرسة.
   */
  private async reroute(actor: SchoolAdminActor, requestId: string): Promise<void> {
    await this.authDb.transaction(async (trx) => {
      const request = await findResetRequest(trx, requestId);
      if (
        request === undefined ||
        request.status !== 'open' ||
        request.routedTo !== 'school' ||
        request.targetTenantId !== actor.tenantId
      ) {
        return;
      }
      if (await isRoutedToSchool(trx, actor.tenantId, request.userId)) return;
      await rerouteRequestToPlatform(trx, requestId);
      await setTenantContext(trx, actor.tenantId);
      await insertSchoolAudit(trx, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'password_reset_request.rerouted',
        entityType: 'password_reset_request',
        entityId: requestId,
        reason: 'التوجيه لم يعد لهذه المدرسة (عضويات المستخدم تغيّرت)',
        after: { userId: request.userId, routedTo: 'platform' },
        requestId: actor.meta.requestId,
      });
    });
  }
}
