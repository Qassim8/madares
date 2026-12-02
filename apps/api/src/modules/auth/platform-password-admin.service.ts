import { Injectable } from '@nestjs/common';
import type { PlatformResetRequestView, TempPasswordIssued } from '@school/shared';
import {
  resetRequestNotFound,
  resetRequestNotOpen,
  selfActionForbidden,
} from '../access/access-errors.js';
import { hashPassword } from './crypto/password-hasher.js';
import { generateTempPassword, TEMP_PASSWORD_TTL_HOURS } from './crypto/temp-password.js';
import { AuthDb, setTargetUserContext, type AuthTransaction } from './internal/auth-db.js';
import {
  findResetRequest,
  listOpenRequests,
  markRequestExpired,
  rerouteRequestToPlatform,
  resolveRequest,
  type ResetRequestRow,
} from './internal/admin-store.js';
import {
  findUserById,
  insertAuthAudit,
  listAllMemberships,
  revokeUserSessions,
  setTemporaryPassword,
} from './internal/auth-store.js';
import { routeResetRequest } from './password-reset.service.js';
import type { PlatformAdminActor } from './school-admin.js';

/**
 * هل الطلب في طابور المنصة الآن؟ موجّه للمنصة، أو موجّه لمدرسة لم يعد توجيهها الحالي إليها
 * (routeResetRequest على العضويات الحالية). بلا سياق مدرسة: ترى المعاملة كل الهوية.
 */
async function belongsToPlatform(
  trx: AuthTransaction,
  request: { userId: string; routedTo: string; targetTenantId: string | null },
): Promise<boolean> {
  if (request.routedTo === 'platform') return true;
  await setTargetUserContext(trx, request.userId);
  const user = await findUserById(trx, request.userId);
  if (user === undefined) return true;
  const routing = routeResetRequest(
    user.isPlatformAdmin,
    await listAllMemberships(trx, request.userId),
  );
  return !(routing?.routedTo === 'school' && routing.targetTenantId === request.targetTenantId);
}

type Outcome = { kind: 'ok'; userId: string } | { kind: 'expired' };

/**
 * طلبات إعادة التعيين الموجهة للمنصة (AUTH-003b)، لمدير المنصة فقط (@PlatformAdminOnly)، بلا
 * سياق مدرسة. يعيد التعيين لأي مستخدم، بما فيهم المالكون. التدقيق في auth_audit_logs.
 */
@Injectable()
export class PlatformPasswordAdmin {
  constructor(private readonly authDb: AuthDb) {}

  list(): Promise<PlatformResetRequestView[]> {
    return this.authDb.transaction(async (trx) => {
      const views: PlatformResetRequestView[] = [];
      for (const request of await listOpenRequests(trx)) {
        if (!(await belongsToPlatform(trx, request))) continue;
        views.push({
          id: request.id,
          userId: request.userId,
          fullName: request.fullName,
          email: request.email,
          requestedAt: request.requestedAt.toISOString(),
          expiresAt: request.expiresAt.toISOString(),
          storedRoute: request.routedTo,
        });
      }
      return views;
    });
  }

  async approve(
    actor: PlatformAdminActor,
    requestId: string,
    reason: string | null,
  ): Promise<TempPasswordIssued> {
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    const outcome = await this.authDb.transaction(async (trx): Promise<Outcome> => {
      const request = await this.platformRequest(trx, actor, requestId);
      if (request.expired) {
        await markRequestExpired(trx, requestId);
        return { kind: 'expired' };
      }
      if (request.routedTo === 'school') await rerouteRequestToPlatform(trx, requestId);

      await setTemporaryPassword(trx, request.userId, passwordHash, TEMP_PASSWORD_TTL_HOURS);
      const revoked = await revokeUserSessions(trx, request.userId, 'admin_reset');
      await resolveRequest(trx, requestId, 'approved', actor.userId);
      await insertAuthAudit(trx, {
        event: 'platform_reset_request_approved',
        userId: request.userId,
        sessionId: actor.sessionId,
        meta: actor.meta,
        details: { requestId, actorUserId: actor.userId, reason, revokedSessions: revoked },
      });
      return { kind: 'ok', userId: request.userId };
    });
    if (outcome.kind === 'expired') throw resetRequestNotOpen();
    return { userId: outcome.userId, tempPassword, expiresInHours: TEMP_PASSWORD_TTL_HOURS };
  }

  async reject(actor: PlatformAdminActor, requestId: string, reason: string): Promise<void> {
    const outcome = await this.authDb.transaction(async (trx): Promise<Outcome> => {
      const request = await this.platformRequest(trx, actor, requestId);
      if (request.expired) {
        await markRequestExpired(trx, requestId);
        return { kind: 'expired' };
      }
      if (request.routedTo === 'school') await rerouteRequestToPlatform(trx, requestId);
      await resolveRequest(trx, requestId, 'rejected', actor.userId);
      await insertAuthAudit(trx, {
        event: 'platform_reset_request_rejected',
        userId: request.userId,
        sessionId: actor.sessionId,
        meta: actor.meta,
        details: { requestId, actorUserId: actor.userId, reason },
      });
      return { kind: 'ok', userId: request.userId };
    });
    if (outcome.kind === 'expired') throw resetRequestNotOpen();
  }

  /** طلب مفتوح في طابور المنصة (وإلا 404: طلب مدرسة ما زال لها لا تعالجه المنصة). */
  private async platformRequest(
    trx: AuthTransaction,
    actor: PlatformAdminActor,
    requestId: string,
  ): Promise<ResetRequestRow> {
    const request = await findResetRequest(trx, requestId);
    if (request === undefined) throw resetRequestNotFound();
    if (request.status !== 'open') throw resetRequestNotOpen();
    if (!(await belongsToPlatform(trx, request))) throw resetRequestNotFound();
    if (request.userId === actor.userId) throw selfActionForbidden();
    return request;
  }
}
