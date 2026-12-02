import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { isPermissionKey, type PermissionKey } from '@school/shared';
import {
  NO_PERMISSION_REASON_KEY,
  PLATFORM_ADMIN_ONLY_KEY,
  REQUIRED_PERMISSION_KEY,
} from './access.constants.js';
import { PermissionGuard, PlatformAdminGuard } from './guards.js';

/**
 * كل نقطة نهاية مدرسية تحمل صلاحية من الكتالوج، أو @NoPermissionRequired صريحاً مع السبب.
 * اختبار test/permission-coverage.int-spec.ts يفشل غير ذلك.
 *
 *   @RequirePermission('users.manage')
 *   @Post()
 *   create(@CurrentTenantId() tenantId: string, ...) { ... }
 */
export function RequirePermission(permission: PermissionKey): MethodDecorator & ClassDecorator {
  if (!isPermissionKey(permission)) {
    throw new Error(`صلاحية غير موجودة في الكتالوج: ${String(permission)}`);
  }
  return applyDecorators(
    SetMetadata(REQUIRED_PERMISSION_KEY, permission),
    UseGuards(PermissionGuard),
  );
}

/** نقطة مدرسية لا تحتاج صلاحية (استثناء نادر). السبب إلزامي ويظهر في المراجعة. */
export function NoPermissionRequired(reason: string): MethodDecorator & ClassDecorator {
  if (reason.trim() === '') throw new Error('@NoPermissionRequired يحتاج سبباً');
  return SetMetadata(NO_PERMISSION_REASON_KEY, reason);
}

/** مسار مدير المنصة فقط (بلا سياق مدرسة). كل مسار تحت /api/platform يحمله. */
export function PlatformAdminOnly(): MethodDecorator & ClassDecorator {
  return applyDecorators(SetMetadata(PLATFORM_ADMIN_ONLY_KEY, true), UseGuards(PlatformAdminGuard));
}
