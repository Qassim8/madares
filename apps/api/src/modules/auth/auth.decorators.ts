import {
  createParamDecorator,
  type ExecutionContext,
  HttpStatus,
  SetMetadata,
} from '@nestjs/common';
import { ERROR_CODES } from '@school/shared';
import { AppException } from '../../common/app.exception.js';
import type { AuthContext, AuthenticatedRequest } from './auth-context.js';

export const IS_PUBLIC_KEY = 'auth:public';
export const ALLOW_DURING_PASSWORD_CHANGE_KEY = 'auth:allowDuringPasswordChange';

/**
 * يستثني نقطة نهاية من المصادقة. الاستثناء الوحيد من "كل شيء محمي افتراضياً"، ولا يُضاف
 * إلا بقرار: القائمة مثبتة في test/auth-coverage.int-spec.ts (login، طلب إعادة التعيين، health).
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

/** مسموحة لمن عليه must_change_password. فقط: change-password وlogout وme. */
export const AllowDuringPasswordChange = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ALLOW_DURING_PASSWORD_CHANGE_KEY, true);

function authOf(context: ExecutionContext): AuthContext {
  const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!request.auth) {
    // خطأ برمجي: الديكوريتر على نقطة نهاية @Public، أو AuthGuard غير مسجّل.
    throw new Error('لا سياق مصادقة في الطلب: هل نقطة النهاية @Public؟');
  }
  return request.auth;
}

/** سياق المستخدم الموثق. */
export const CurrentAuth = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  authOf(context),
);

/**
 * المصدر الوحيد لـ tenantId في نقاط نهاية أعمال المدرسة: المدرسة المختارة في الجلسة.
 * لا مدرسة مختارة (أو فقد الوصول إليها) = 403 SCHOOL_NOT_SELECTED.
 *
 *   list(@CurrentTenantId() tenantId: string) {
 *     return this.tenantDb.withTenant(tenantId, (trx) => ...);
 *   }
 */
export const CurrentTenantId = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { tenantId } = authOf(context);
  if (tenantId === null) {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      ERROR_CODES.SCHOOL_NOT_SELECTED,
      'School not selected',
    );
  }
  return tenantId;
});
