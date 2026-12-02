import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import {
  isPermissionKey,
  PERMISSION_KEYS,
  PERMISSIONS,
  type PermissionCatalogEntry,
  type RoleView,
} from '@school/shared';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import {
  requestMetaOf,
  type AuthContext,
  type AuthenticatedRequest,
} from '../auth/auth-context.js';
import { CurrentAuth, CurrentTenantId } from '../auth/auth.decorators.js';
import { RequirePermission } from './access.decorators.js';
import { RolesService, type SchoolActor } from './roles.service.js';

const permissionKey = z
  .string()
  .refine(isPermissionKey, { message: 'صلاحية غير موجودة في الكتالوج' });
const name = z.string().trim().min(1).max(100);
const description = z.string().trim().max(500);
const permissions = z.array(permissionKey).max(100);

const createRoleBody = z.strictObject({
  name,
  description: description.default(''),
  permissions,
});
const updateRoleBody = z
  .strictObject({
    name: name.optional(),
    description: description.optional(),
    permissions: permissions.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'لا تعديل مطلوب',
  });
const roleId = new ZodValidationPipe(z.uuid());

function actorOf(auth: AuthContext, tenantId: string, request: AuthenticatedRequest): SchoolActor {
  return { tenantId, userId: auth.userId, requestId: requestMetaOf(request).requestId };
}

/** الأدوار داخل المدرسة المختارة (الخطوة 02b). */
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @RequirePermission('roles.read')
  @Get()
  list(@CurrentTenantId() tenantId: string): Promise<RoleView[]> {
    return this.roles.list(tenantId);
  }

  @RequirePermission('roles.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createRoleBody)) body: z.output<typeof createRoleBody>,
  ): Promise<RoleView> {
    return this.roles.create(actorOf(auth, tenantId, request), body);
  }

  @RequirePermission('roles.manage')
  @Patch(':roleId')
  update(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('roleId', roleId) id: string,
    @Body(new ZodValidationPipe(updateRoleBody)) body: z.output<typeof updateRoleBody>,
  ): Promise<RoleView> {
    return this.roles.update(actorOf(auth, tenantId, request), id, body);
  }

  @RequirePermission('roles.manage')
  @Delete(':roleId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('roleId', roleId) id: string,
  ): Promise<void> {
    return this.roles.remove(actorOf(auth, tenantId, request), id);
  }
}

/** كتالوج الصلاحيات (من الكود) لشاشة الأدوار. */
@Controller('permissions')
export class PermissionsController {
  @RequirePermission('roles.read')
  @Get()
  catalog(): PermissionCatalogEntry[] {
    return PERMISSION_KEYS.map((key) => ({ key, description: PERMISSIONS[key].description }));
  }
}
