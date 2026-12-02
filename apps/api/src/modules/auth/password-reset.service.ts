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
  listAllMemberships,
} from './internal/auth-store.js';

/** صلاحية الطلب المفتوح (قرار مالك المنتج، الخطوة 02a). */
export const RESET_REQUEST_TTL_DAYS = 7;

export interface ResetRouting {
  routedTo: ResetRoute;
  targetTenantId: string | null;
}

export interface MembershipForRouting {
  tenantId: string;
  isOwner: boolean;
  isActive: boolean;
}

/**
 * توجيه طلب إعادة التعيين (قرار مالك المنتج، الخطوة 02a، معدّل بعد المراجعة). كلمة المرور عامة
 * على مستوى المنصة، فمن يعيد تعيينها يصل إلى كل مدارس المستخدم، بما فيها مدرسة قد يُعاد تفعيل
 * عضويته فيها لاحقاً. لذلك تُحسب **كل** العضويات أياً كانت حالتها: يذهب الطلب إلى المدرسة فقط
 * إذا كانت للمستخدم عضوية واحدة بالضبط (نشطة)، وليس مالكاً فيها، وليس مدير منصة. أي حالة
 * أخرى: المنصة (AUTH-003b). بلا عضوية نشطة وليس مدير منصة: لا طلب (undefined).
 * 02b تعيد حساب التوجيه بهذه الدالة نفسها عند الموافقة.
 */
export function routeResetRequest(
  isPlatformAdmin: boolean,
  memberships: readonly MembershipForRouting[],
): ResetRouting | undefined {
  if (isPlatformAdmin) return { routedTo: 'platform', targetTenantId: null };
  if (!memberships.some((m) => m.isActive)) return undefined;
  const [only] = memberships;
  if (memberships.length === 1 && only !== undefined && !only.isOwner) {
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
        await listAllMemberships(trx, user.id),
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
