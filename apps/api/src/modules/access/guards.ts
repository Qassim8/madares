import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@school/shared';
import type { AuthContext, AuthenticatedRequest } from '../auth/auth-context.js';
import { unauthenticated } from '../auth/auth-errors.js';
import { permissionDenied, platformAdminRequired, schoolNotSelected } from './access-errors.js';
import { REQUIRED_PERMISSION_KEY } from './access.constants.js';
import { PermissionService } from './permission.service.js';

function authOf(context: ExecutionContext): AuthContext {
  const auth = context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  // AuthGuard العام يعمل قبل حراس المسار دائماً؛ غياب السياق يعني نقطة @Public خطأً.
  if (auth === undefined) throw unauthenticated();
  return auth;
}

/**
 * يعمل بعد CsrfGuard وAuthGuard (حراس المسار تأتي بعد الحراس العامة في Nest دائماً).
 * يفحص الصلاحية من القاعدة في كل طلب، للمدرسة المختارة في الجلسة فقط.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: PermissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<PermissionKey | undefined>(
      REQUIRED_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (required === undefined) {
      throw new Error(
        'PermissionGuard دون @RequirePermission: استعمل الديكوريتر لا الحارس مباشرة.',
      );
    }
    const auth = authOf(context);
    if (auth.tenantId === null) throw schoolNotSelected();
    if (!(await this.permissions.has(auth.tenantId, auth.userId, required))) {
      throw permissionDenied(required);
    }
    return true;
  }
}

/** مسارات مدير المنصة (is_platform_admin من القاعدة في كل طلب، عبر AuthGuard). */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!authOf(context).isPlatformAdmin) throw platformAdminRequired();
    return true;
  }
}
