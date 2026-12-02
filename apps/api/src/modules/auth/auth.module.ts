import {
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { AppConfig } from '../../config/app-config.js';
import { APP_CONFIG } from '../../config/config.module.js';
import { inspectConnectionRole, RoleSafetyGate } from '../../database/role-safety.js';
import { AuthAdminService } from './auth-admin.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthGuard } from './guards/auth.guard.js';
import { CsrfGuard } from './guards/csrf.guard.js';
import {
  AUTH_KYSELY,
  AUTH_ROLE_GATE,
  AuthDb,
  createAuthKysely,
  type AuthKysely,
} from './internal/auth-db.js';
import { PasswordResetService } from './password-reset.service.js';
import { PlatformPasswordAdmin } from './platform-password-admin.service.js';
import { PlatformResetRequestsController } from './platform-reset-requests.controller.js';
import { SchoolMembersDirectory } from './school-members.directory.js';
import { SchoolMembershipAdmin } from './school-membership-admin.service.js';
import { SchoolPasswordAdmin } from './school-password-admin.service.js';
import { SessionService } from './session.service.js';

/**
 * الهوية والجلسات (الخطوة 02a)، بدور school_auth ومجمّعه الخاص.
 * يسجل Guardين عامين بالترتيب: CsrfGuard ثم AuthGuard، فكل نقطة نهاية محمية افتراضياً.
 * يُصدِّر AuthAdminService (أوامر CLI)، ومنذ 02b خدمات محدودة لإدارة أعضاء المدرسة الحالية:
 * SchoolMembersDirectory (الاسم والبريد والحالة فقط)، وSchoolMembershipAdmin، وSchoolPasswordAdmin.
 * وحدات الأعمال تستعمل الديكوريترات (@CurrentTenantId، @CurrentAuth، @Public) ولا تستورد شيئاً
 * من internal/.
 */
@Global()
@Module({
  controllers: [AuthController, PlatformResetRequestsController],
  providers: [
    {
      provide: AUTH_KYSELY,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): AuthKysely =>
        createAuthKysely(config.auth.databaseUrl, config.auth.poolMax),
    },
    {
      provide: AUTH_ROLE_GATE,
      inject: [AUTH_KYSELY],
      useFactory: (db: AuthKysely): RoleSafetyGate =>
        new RoleSafetyGate('AUTH_DATABASE_URL', () => inspectConnectionRole(db)),
    },
    AuthDb,
    SessionService,
    AuthService,
    PasswordResetService,
    AuthAdminService,
    SchoolMembersDirectory,
    SchoolMembershipAdmin,
    SchoolPasswordAdmin,
    PlatformPasswordAdmin,
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AuthAdminService, SchoolMembersDirectory, SchoolMembershipAdmin, SchoolPasswordAdmin],
})
export class AuthModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Auth');

  constructor(
    @Inject(AUTH_KYSELY) private readonly db: AuthKysely,
    @Inject(AUTH_ROLE_GATE) private readonly roleGate: RoleSafetyGate,
  ) {}

  /** يرفض الإقلاع إن كان دور AUTH_DATABASE_URL superuser أو يتجاوز RLS أو يملك جداول. */
  async onApplicationBootstrap(): Promise<void> {
    await this.roleGate.verifyAtStartup(this.logger);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}
