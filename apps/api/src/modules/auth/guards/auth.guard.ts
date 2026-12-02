import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import type { AppConfig } from '../../../config/app-config.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AuthenticatedRequest } from '../auth-context.js';
import { ALLOW_DURING_PASSWORD_CHANGE_KEY, IS_PUBLIC_KEY } from '../auth.decorators.js';
import { passwordChangeRequired, unauthenticated } from '../auth-errors.js';
import { clearSessionCookie, readSessionToken } from '../session-cookie.js';
import { SessionService } from '../session.service.js';

/**
 * Guard عام (APP_GUARD): كل نقطة نهاية محمية ما لم تحمل @Public().
 * يضع request.auth من الجلسة في القاعدة (لا من الطلب)، ويطبّق must_change_password:
 * لا شيء مسموح قبل التغيير إلا ما يحمل @AllowDuringPasswordChange().
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets) === true) return true;

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const { secureCookies } = this.config.auth;

    const token = readSessionToken(request, secureCookies);
    const auth = token === undefined ? undefined : await this.sessions.authenticate(token);
    if (auth === undefined) {
      if (token !== undefined) clearSessionCookie(http.getResponse<Response>(), secureCookies);
      throw unauthenticated();
    }

    const allowed =
      this.reflector.getAllAndOverride<boolean>(ALLOW_DURING_PASSWORD_CHANGE_KEY, targets) === true;
    if (auth.mustChangePassword && !allowed) throw passwordChangeRequired();

    request.auth = auth;
    return true;
  }
}
