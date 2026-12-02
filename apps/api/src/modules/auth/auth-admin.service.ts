import { Injectable } from '@nestjs/common';
import { normalizeEmail } from './auth.service.js';
import { hashPassword } from './crypto/password-hasher.js';
import { generateTempPassword, TEMP_PASSWORD_TTL_HOURS } from './crypto/temp-password.js';
import { AuthDb, setTenantContext } from './internal/auth-db.js';
import {
  emailExists,
  findUserByEmail,
  insertAuthAudit,
  insertMembership,
  insertUserWithTempPassword,
  platformAdminExists,
  revokeUserSessions,
  setTemporaryPassword,
} from './internal/auth-store.js';

/** خطأ في عملية إدارية (أوامر CLI). رسالته جاهزة للعرض على المشغّل. */
export class AuthAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthAdminError';
  }
}

export interface CreatedAccount {
  userId: string;
  /** تُعرض مرة واحدة فقط، ولا تُخزن إلا مجزأة. */
  tempPassword: string;
}

/**
 * عمليات التهيئة الأولى (أوامر CLI مؤقتة حتى تُبنى واجهة المنصة)، بدور school_auth.
 * كل حساب يُنشأ بكلمة مرور مؤقتة صالحة 24 ساعة ويُجبر على تغييرها (AUTH-002).
 */
@Injectable()
export class AuthAdminService {
  constructor(private readonly authDb: AuthDb) {}

  async createFirstPlatformAdmin(input: {
    email: string;
    fullName: string;
  }): Promise<CreatedAccount> {
    const email = normalizeEmail(input.email);
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    const userId = await this.authDb.transaction(async (trx) => {
      if (await platformAdminExists(trx)) {
        throw new AuthAdminError('يوجد مدير منصة بالفعل. التهيئة الأولى تعمل مرة واحدة فقط.');
      }
      if (await emailExists(trx, email)) {
        throw new AuthAdminError('البريد مستخدم بالفعل.');
      }
      const id = await insertUserWithTempPassword(trx, {
        email,
        fullName: input.fullName,
        passwordHash,
        isPlatformAdmin: true,
        tempPasswordTtlHours: TEMP_PASSWORD_TTL_HOURS,
      });
      await insertAuthAudit(trx, { event: 'platform_admin_bootstrapped', userId: id });
      return id;
    });
    return { userId, tempPassword };
  }

  async assertEmailAvailable(rawEmail: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    if (await this.authDb.transaction((trx) => emailExists(trx, email))) {
      throw new AuthAdminError('البريد مستخدم بالفعل.');
    }
  }

  /** مالك مدرسة موجودة: مستخدم جديد وعضوية is_owner في معاملة واحدة. */
  async createSchoolOwner(input: {
    tenantId: string;
    email: string;
    fullName: string;
  }): Promise<CreatedAccount> {
    const email = normalizeEmail(input.email);
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    const userId = await this.authDb.transaction(async (trx) => {
      if (await emailExists(trx, email)) {
        throw new AuthAdminError('البريد مستخدم بالفعل.');
      }
      const id = await insertUserWithTempPassword(trx, {
        email,
        fullName: input.fullName,
        passwordHash,
        isPlatformAdmin: false,
        tempPasswordTtlHours: TEMP_PASSWORD_TTL_HOURS,
      });
      await setTenantContext(trx, input.tenantId);
      await insertMembership(trx, { tenantId: input.tenantId, userId: id, isOwner: true });
      await insertAuthAudit(trx, {
        event: 'school_owner_created',
        userId: id,
        selectedTenantId: input.tenantId,
      });
      return id;
    });
    return { userId, tempPassword };
  }

  /** مدير منصة نسي كلمة مروره (قرار مالك المنتج): كلمة مؤقتة جديدة وإلغاء كل جلساته. */
  async resetPlatformAdminPassword(rawEmail: string): Promise<CreatedAccount> {
    const email = normalizeEmail(rawEmail);
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    const userId = await this.authDb.transaction(async (trx) => {
      const user = await findUserByEmail(trx, email);
      if (!user?.isPlatformAdmin) {
        throw new AuthAdminError('لا يوجد مدير منصة بهذا البريد.');
      }
      await setTemporaryPassword(trx, user.id, passwordHash, TEMP_PASSWORD_TTL_HOURS);
      const revoked = await revokeUserSessions(trx, user.id, 'admin_reset');
      await insertAuthAudit(trx, {
        event: 'platform_admin_password_reset',
        userId: user.id,
        details: { revokedSessions: revoked, via: 'cli' },
      });
      return user.id;
    });
    return { userId, tempPassword };
  }
}
