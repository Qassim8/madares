import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../../config/app-config.js';
import { APP_CONFIG } from '../../config/config.module.js';
import type { RequestMeta } from './auth-context.js';
import { rateLimited } from './auth-errors.js';
import { normalizeEmail } from './auth.service.js';
import { rateLimitKey } from './crypto/session-token.js';
import { AuthDb, setUserContext, type ResetRoute } from './internal/auth-db.js';
import {
  expireStaleResetRequests,
  findUserByEmail,
  hitRateLimit,
  insertAuthAudit,
  insertResetRequestIfNoneOpen,
  listActiveMemberships,
} from './internal/auth-store.js';

/** صلاحية الطلب المفتوح (قرار مالك المنتج، الخطوة 02a). */
export const RESET_REQUEST_TTL_DAYS = 7;

export interface ResetRouting {
  routedTo: ResetRoute;
  targetTenantId: string | null;
}

/**
 * توجيه طلب إعادة التعيين (قرار مالك المنتج، الخطوة 02a). كلمة المرور عامة على مستوى المنصة،
 * فمن يعيد تعيينها يصل إلى كل مدارس المستخدم. لذلك يذهب الطلب إلى المدرسة فقط إذا كانت للمستخدم
 * عضوية نشطة واحدة بالضبط، وليس مالكاً فيها، وليس مدير منصة. أي حالة أخرى: المنصة (AUTH-003b).
 * لا عضويات نشطة ولا مدير منصة: لا طلب (undefined).
 */
export function routeResetRequest(
  isPlatformAdmin: boolean,
  activeMemberships: ReadonlyArray<{ tenantId: string; isOwner: boolean }>,
): ResetRouting | undefined {
  if (isPlatformAdmin) return { routedTo: 'platform', targetTenantId: null };
  if (activeMemberships.length === 0) return undefined;
  const [only] = activeMemberships;
  if (activeMemberships.length === 1 && only !== undefined && !only.isOwner) {
    return { routedTo: 'school', targetTenantId: only.tenantId };
  }
  return { routedTo: 'platform', targetTenantId: null };
}

/**
 * AUTH-003/004: ينشئ الطلب فقط (المعالجة في 02b). الرد نفسه دائماً سواء وُجد البريد أم لا؛
 * حد المعدل يعتمد على عدد المحاولات للبريد وللـ IP، لا على وجود الحساب، فلا يكشفه.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly authDb: AuthDb,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async request(rawEmail: string, meta: RequestMeta): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const { resetRateLimitPerEmail, resetRateLimitPerIp, resetRateWindowMinutes } =
      this.config.auth;

    const limited = await this.authDb.transaction(async (trx) => {
      const byEmail = await hitRateLimit(
        trx,
        rateLimitKey('reset:email', email),
        resetRateWindowMinutes,
      );
      const byIp =
        meta.ip === null
          ? 0
          : await hitRateLimit(trx, rateLimitKey('reset:ip', meta.ip), resetRateWindowMinutes);
      const exceeded = byEmail > resetRateLimitPerEmail || byIp > resetRateLimitPerIp;
      if (exceeded) {
        await insertAuthAudit(trx, { event: 'password_reset_rate_limited', meta });
      }
      return exceeded;
    });
    if (limited) throw rateLimited();

    await this.authDb.transaction(async (trx) => {
      const user = await findUserByEmail(trx, email);
      if (!user?.isActive) return;

      await setUserContext(trx, user.id);
      const routing = routeResetRequest(
        user.isPlatformAdmin,
        await listActiveMemberships(trx, user.id),
      );
      if (routing === undefined) return;

      await expireStaleResetRequests(trx, user.id);
      const created = await insertResetRequestIfNoneOpen(trx, {
        userId: user.id,
        routedTo: routing.routedTo,
        targetTenantId: routing.targetTenantId,
        ttlDays: RESET_REQUEST_TTL_DAYS,
        requesterIp: meta.ip,
      });
      if (created) {
        await insertAuthAudit(trx, {
          event: 'password_reset_requested',
          userId: user.id,
          selectedTenantId: routing.targetTenantId,
          meta,
          details: { routedTo: routing.routedTo },
        });
      }
    });
  }
}
