import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../../config/app-config.js';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AuthContext } from './auth-context.js';
import { hashSessionToken } from './crypto/session-token.js';
import { AuthDb, setUserContext } from './internal/auth-db.js';
import {
  findSessionByTokenHash,
  hasActiveAccessToSchool,
  revokeSession,
  setSelectedSchool,
  touchSession,
} from './internal/auth-store.js';

/**
 * يتحقق من الجلسة في كل طلب محمي (AuthGuard)، فيسري التعطيل والإلغاء في الطلب التالي مباشرة:
 * - جلسة ملغاة أو منتهية (خمول/مطلق) أو مستخدم معطّل: لا سياق (401)، وتُلغى الجلسة.
 * - عضوية معطّلة أو مدرسة موقوفة للمدرسة المختارة: يُمسح الاختيار من الجلسة، فيصبح tenantId = null.
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly authDb: AuthDb,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async authenticate(token: string): Promise<AuthContext | undefined> {
    const { sessionIdleMinutes } = this.config.auth;

    return this.authDb.transaction(async (trx) => {
      const session = await findSessionByTokenHash(
        trx,
        hashSessionToken(token),
        sessionIdleMinutes,
      );
      if (!session || session.revoked) return undefined;

      if (session.absoluteExpired || session.idleExpired) {
        await revokeSession(trx, session.sessionId, 'expired');
        return undefined;
      }
      if (!session.userActive) {
        await revokeSession(trx, session.sessionId, 'user_inactive');
        return undefined;
      }

      let tenantId = session.selectedTenantId;
      if (tenantId !== null) {
        await setUserContext(trx, session.userId);
        if (!(await hasActiveAccessToSchool(trx, session.userId, tenantId))) {
          await setSelectedSchool(trx, session.sessionId, null);
          tenantId = null;
        }
      }

      if (session.touchDue) await touchSession(trx, session.sessionId);

      return {
        userId: session.userId,
        sessionId: session.sessionId,
        tenantId,
        isPlatformAdmin: session.isPlatformAdmin,
        mustChangePassword: session.mustChangePassword,
      };
    });
  }
}
