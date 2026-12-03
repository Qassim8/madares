import { Inject, Injectable } from '@nestjs/common';
import type { AuthMeResponse, PermissionKey } from '@school/shared';
import { permissionSet } from '../access/effective-permissions.js';
import type { AppConfig } from '../../config/app-config.js';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AuthContext, RequestMeta } from './auth-context.js';
import {
  invalidCredentials,
  rateLimited,
  schoolAccessDenied,
  unauthenticated,
  weakPassword,
} from './auth-errors.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './crypto/password-hasher.js';
import { checkPasswordPolicy } from './crypto/password-policy.js';
import { generateSessionToken, hashSessionToken, rateLimitKey } from './crypto/session-token.js';
import { loadMemberPermissions } from './internal/admin-store.js';
import {
  AuthDb,
  setTenantContext,
  setUserContext,
  type AuthTransaction,
} from './internal/auth-db.js';
import {
  findUserByEmail,
  findUserById,
  hasActiveAccessToSchool,
  hitRateLimit,
  insertAuthAudit,
  insertSession,
  listActiveSchools,
  recordFailedPassword,
  recordSuccessfulLogin,
  revokeSession,
  revokeSupersededSession,
  revokeUserSessions,
  setChosenPassword,
  setSelectedSchool,
  type UserForLogin,
} from './internal/auth-store.js';

/** البريد يُطبَّع قبل أي بحث أو تخزين: يطابق CHECK users_email_normalized. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface LoginResult {
  /** الرمز الخام: يُوضع في cookie فقط، ولا يُسجل ولا يُعاد في الجسم. */
  token: string;
  me: AuthMeResponse;
}

type FailureReason =
  'unknown_email' | 'locked' | 'inactive' | 'wrong_password' | 'temp_password_expired';

@Injectable()
export class AuthService {
  constructor(
    private readonly authDb: AuthDb,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * AUTH-001/005. كل فشل = INVALID_CREDENTIALS نفسه. التحقق من argon2 يعمل في كل الحالات
   * (hash وهمي حين لا يوجد ما يُقارن) كي لا يكشف زمن الرد السبب. التدقيق يُكتب قبل رمي الخطأ.
   * عند النجاح تُلغى الجلسة الصالحة التي يحملها cookie الطلب (`previousToken`) بسبب 'superseded'،
   * فلا تبقى جلسة يتيمة بعد استبدال الـ cookie. الفشل لا يمسّها.
   */
  async login(
    rawEmail: string,
    password: string,
    meta: RequestMeta,
    previousToken?: string,
  ): Promise<LoginResult> {
    const email = normalizeEmail(rawEmail);
    await this.enforceLoginRateLimit(email, meta);

    const user = await this.authDb.transaction((trx) => findUserByEmail(trx, email));
    const reason = await this.checkCredentials(user, password);

    if (reason !== undefined || user === undefined) {
      await this.authDb.transaction(async (trx) => {
        let lockedNow = false;
        if (user !== undefined && reason === 'wrong_password') {
          const { loginMaxFailedAttempts, loginLockMinutes } = this.config.auth;
          lockedNow = await recordFailedPassword(
            trx,
            user.id,
            loginMaxFailedAttempts,
            loginLockMinutes,
          );
        }
        await insertAuthAudit(trx, {
          event: 'login_failed',
          userId: user?.id ?? null,
          meta,
          details: { reason: reason ?? 'unknown_email', ...(lockedNow ? { locked: true } : {}) },
        });
      });
      throw invalidCredentials();
    }

    const token = generateSessionToken();
    const me = await this.authDb.transaction(async (trx) => {
      await recordSuccessfulLogin(trx, user.id);
      const supersededSessionId =
        previousToken === undefined
          ? undefined
          : await revokeSupersededSession(
              trx,
              hashSessionToken(previousToken),
              this.config.auth.sessionIdleMinutes,
            );
      const sessionId = await insertSession(trx, {
        tokenHash: hashSessionToken(token),
        userId: user.id,
        absoluteHours: this.config.auth.sessionAbsoluteHours,
        meta,
      });
      await insertAuthAudit(trx, {
        event: 'login_succeeded',
        userId: user.id,
        sessionId,
        meta,
        ...(supersededSessionId === undefined ? {} : { details: { supersededSessionId } }),
      });
      return this.buildMe(trx, user, null);
    });
    return { token, me };
  }

  async logout(auth: AuthContext, meta: RequestMeta): Promise<void> {
    await this.authDb.transaction(async (trx) => {
      await revokeSession(trx, auth.sessionId, 'logout');
      await insertAuthAudit(trx, {
        event: 'logout',
        userId: auth.userId,
        sessionId: auth.sessionId,
        selectedTenantId: auth.tenantId,
        meta,
      });
    });
  }

  async me(auth: AuthContext): Promise<AuthMeResponse> {
    return this.authDb.transaction(async (trx) => {
      const user = await findUserById(trx, auth.userId);
      if (!user) throw unauthenticated();
      return this.buildMe(trx, user, auth.tenantId);
    });
  }

  /** يقبل مدرسة من العضويات النشطة فقط (والمدرسة نفسها نشطة)، ويحفظها في الجلسة. */
  async selectSchool(
    auth: AuthContext,
    schoolId: string,
    meta: RequestMeta,
  ): Promise<AuthMeResponse> {
    return this.authDb.transaction(async (trx) => {
      await setUserContext(trx, auth.userId);
      if (!(await hasActiveAccessToSchool(trx, auth.userId, schoolId))) {
        throw schoolAccessDenied();
      }
      await setSelectedSchool(trx, auth.sessionId, schoolId);
      await insertAuthAudit(trx, {
        event: 'school_selected',
        userId: auth.userId,
        sessionId: auth.sessionId,
        selectedTenantId: schoolId,
        meta,
      });
      const user = await findUserById(trx, auth.userId);
      if (!user) throw unauthenticated();
      return this.buildMe(trx, user, schoolId);
    });
  }

  /**
   * يتطلب الكلمة الحالية. الكلمة الخاطئة تُحتسب في قفل الدخول نفسه. النجاح يلغي كل الجلسات
   * الأخرى (AUTH-006) ويبقي الحالية، وينهي حالة must_change_password.
   */
  async changePassword(
    auth: AuthContext,
    currentPassword: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<AuthMeResponse> {
    const user = await this.authDb.transaction((trx) => findUserById(trx, auth.userId));
    if (!user) throw unauthenticated();

    // الحساب المقفل لا يُختبر فيه تخمين جديد، والتحقق الوهمي يحافظ على زمن الرد.
    let currentOk = false;
    if (user.isLocked) await burnPasswordCheck(currentPassword);
    else currentOk = await verifyPassword(user.passwordHash, currentPassword);

    if (!currentOk) {
      await this.authDb.transaction(async (trx) => {
        const { loginMaxFailedAttempts, loginLockMinutes } = this.config.auth;
        const lockedNow = user.isLocked
          ? false
          : await recordFailedPassword(trx, user.id, loginMaxFailedAttempts, loginLockMinutes);
        await insertAuthAudit(trx, {
          event: 'login_failed',
          userId: user.id,
          sessionId: auth.sessionId,
          meta,
          details: {
            reason: user.isLocked ? 'locked' : 'wrong_password',
            context: 'change_password',
            ...(lockedNow ? { locked: true } : {}),
          },
        });
      });
      throw invalidCredentials(400);
    }

    const violations = checkPasswordPolicy(newPassword, { email: user.email, currentPassword });
    if (violations.length > 0) throw weakPassword(violations);

    const passwordHash = await hashPassword(newPassword);
    return this.authDb.transaction(async (trx) => {
      await setChosenPassword(trx, user.id, passwordHash);
      const revoked = await revokeUserSessions(trx, user.id, 'password_changed', auth.sessionId);
      await insertAuthAudit(trx, {
        event: 'password_changed',
        userId: user.id,
        sessionId: auth.sessionId,
        selectedTenantId: auth.tenantId,
        meta,
        details: { revokedSessions: revoked },
      });
      const updated = await findUserById(trx, user.id);
      if (!updated) throw unauthenticated();
      return this.buildMe(trx, updated, auth.tenantId);
    });
  }

  private async enforceLoginRateLimit(email: string, meta: RequestMeta): Promise<void> {
    const { loginRateLimitPerEmail, loginRateLimitPerIp, loginRateWindowMinutes } =
      this.config.auth;
    const limited = await this.authDb.transaction(async (trx) => {
      const byEmail = await hitRateLimit(
        trx,
        rateLimitKey('login:email', email),
        loginRateWindowMinutes,
      );
      const byIp =
        meta.ip === null
          ? 0
          : await hitRateLimit(trx, rateLimitKey('login:ip', meta.ip), loginRateWindowMinutes);
      const exceeded = byEmail > loginRateLimitPerEmail || byIp > loginRateLimitPerIp;
      if (exceeded) {
        await insertAuthAudit(trx, {
          event: 'login_rate_limited',
          meta,
          details: { byEmail: byEmail > loginRateLimitPerEmail, byIp: byIp > loginRateLimitPerIp },
        });
      }
      return exceeded;
    });
    if (limited) throw rateLimited();
  }

  /** undefined = بيانات صحيحة وحساب صالح للدخول. */
  private async checkCredentials(
    user: UserForLogin | undefined,
    password: string,
  ): Promise<FailureReason | undefined> {
    if (user === undefined) {
      await burnPasswordCheck(password);
      return 'unknown_email';
    }
    if (user.isLocked) {
      await burnPasswordCheck(password);
      return 'locked';
    }
    if (!user.isActive) {
      await burnPasswordCheck(password);
      return 'inactive';
    }
    if (!(await verifyPassword(user.passwordHash, password))) return 'wrong_password';
    if (user.tempPasswordExpired) return 'temp_password_expired';
    return undefined;
  }

  private async buildMe(
    trx: AuthTransaction,
    user: UserForLogin,
    selectedSchoolId: string | null,
  ): Promise<AuthMeResponse> {
    await setUserContext(trx, user.id);
    const schools = await listActiveSchools(trx, user.id);
    // الصلاحيات للإخفاء في الواجهة فقط؛ الخادم يفحصها بنفسه عند كل طلب. آخر خطوة لأن
    // setTenantContext يقصر سياسات القراءة على أعضاء المدرسة.
    let permissions: PermissionKey[] = [];
    if (selectedSchoolId !== null) {
      await setTenantContext(trx, selectedSchoolId);
      permissions = [
        ...permissionSet(await loadMemberPermissions(trx, selectedSchoolId, user.id)),
      ].sort();
    }
    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        isPlatformAdmin: user.isPlatformAdmin,
      },
      mustChangePassword: user.mustChangePassword,
      schools,
      selectedSchoolId,
      permissions,
    };
  }
}
