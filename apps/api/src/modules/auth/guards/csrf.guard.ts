import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@school/shared';
import type { Request } from 'express';
import type { AppConfig } from '../../../config/app-config.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import { csrfRejected } from '../auth-errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALLOWED_FETCH_SITES = new Set(['same-origin', 'same-site']);

/**
 * حماية CSRF فوق cookie بـ SameSite=Strict. تعمل قبل AuthGuard على كل طلب يغيّر حالة،
 * بما فيه الدخول (منعاً لـ login CSRF):
 * 1) ترويسة مخصصة إلزامية (X-Requested-With: fetch): لا يرسلها موقع آخر إلا بعد preflight،
 *    وCORS لا يقبل إلا WEB_ORIGIN.
 * 2) Origin إن وُجدت = WEB_ORIGIN، وSec-Fetch-Site إن وُجدت = same-origin أو same-site.
 * طلبات GET يجب ألا تغيّر حالة مهمة (تحديث last_seen_at فقط).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method.toUpperCase())) return true;

    if (request.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) throw csrfRejected();

    const origin = request.get('origin');
    if (origin !== undefined && origin !== this.config.webOrigin) throw csrfRejected();

    const fetchSite = request.get('sec-fetch-site');
    if (fetchSite !== undefined && !ALLOWED_FETCH_SITES.has(fetchSite)) throw csrfRejected();

    return true;
  }
}
