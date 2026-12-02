import { Global, Module } from '@nestjs/common';
import { DefaultRolesService } from './default-roles.service.js';
import { PermissionGuard, PlatformAdminGuard } from './guards.js';
import { PermissionService } from './permission.service.js';
import { PermissionsController, RolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';

/**
 * الصلاحيات (الخطوة 02b). عامة: أي module يستعمل @RequirePermission ويحقن PermissionService.
 * الحارسان يُنشآن عبر @UseGuards داخل الديكوريترات، فيعملان دائماً بعد CsrfGuard وAuthGuard.
 */
@Global()
@Module({
  controllers: [RolesController, PermissionsController],
  providers: [
    PermissionService,
    PermissionGuard,
    PlatformAdminGuard,
    RolesService,
    DefaultRolesService,
  ],
  exports: [PermissionService, PermissionGuard, PlatformAdminGuard, DefaultRolesService],
})
export class AccessModule {}
