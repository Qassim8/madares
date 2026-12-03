import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type {
  CreateSchoolUserResponse,
  SchoolMembersPage,
  SchoolResetRequestView,
  TempPasswordIssued,
} from '@school/shared';
import { z } from 'zod';
import { optionalReasonBody, reason, reasonBody } from '../../common/request-schemas.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { RequirePermission } from '../access/access.decorators.js';
import {
  requestMetaOf,
  type AuthContext,
  type AuthenticatedRequest,
} from '../auth/auth-context.js';
import { CurrentAuth, CurrentTenantId } from '../auth/auth.decorators.js';
import type { SchoolAdminActor } from '../auth/school-admin.js';
import { SchoolMembershipAdmin } from '../auth/school-membership-admin.service.js';
import { SchoolPasswordAdmin } from '../auth/school-password-admin.service.js';
import { usersListQuery, type UsersListQuery } from './users-list-query.js';
import { UsersService } from './users.service.js';

const uuidParam = new ZodValidationPipe(z.uuid());
const roleIds = z.array(z.uuid()).max(50);

const createUserBody = z.strictObject({
  email: z.string().trim().max(254).pipe(z.email()),
  fullName: z.string().trim().min(1).max(200),
  roleIds: roleIds.default([]),
});
const setRolesBody = z.strictObject({ roleIds, reason: reason.optional() });

function actorOf(
  auth: AuthContext,
  tenantId: string,
  request: AuthenticatedRequest,
): SchoolAdminActor {
  return { tenantId, userId: auth.userId, meta: requestMetaOf(request) };
}

/** أعضاء المدرسة المختارة (الخطوة 02b). المدرسة من الجلسة وحدها. */
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly memberships: SchoolMembershipAdmin,
    private readonly passwords: SchoolPasswordAdmin,
  ) {}

  @RequirePermission('users.read')
  @Get()
  list(
    @CurrentTenantId() tenantId: string,
    @Query(new ZodValidationPipe(usersListQuery)) query: UsersListQuery,
  ): Promise<SchoolMembersPage> {
    return this.users.list(tenantId, query);
  }

  /** AUTH-002. الكلمة المؤقتة في الرد مرة واحدة (حساب جديد فقط). */
  @RequirePermission('users.manage')
  @Post()
  @Header('Cache-Control', 'no-store')
  create(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createUserBody)) body: z.output<typeof createUserBody>,
  ): Promise<CreateSchoolUserResponse> {
    return this.memberships.createMember(actorOf(auth, tenantId, request), body);
  }

  @RequirePermission('users.manage')
  @Put(':userId/roles')
  async setRoles(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('userId', uuidParam) userId: string,
    @Body(new ZodValidationPipe(setRolesBody)) body: z.output<typeof setRolesBody>,
  ): Promise<{ roleIds: string[] }> {
    const ids = await this.memberships.setRoles(
      actorOf(auth, tenantId, request),
      userId,
      body.roleIds,
      body.reason ?? null,
    );
    return { roleIds: ids };
  }

  @RequirePermission('users.manage')
  @Post(':userId/disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  disable(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('userId', uuidParam) userId: string,
    @Body(new ZodValidationPipe(reasonBody)) body: z.output<typeof reasonBody>,
  ): Promise<void> {
    return this.memberships.setStatus(
      actorOf(auth, tenantId, request),
      userId,
      'disabled',
      body.reason,
    );
  }

  @RequirePermission('users.manage')
  @Post(':userId/enable')
  @HttpCode(HttpStatus.NO_CONTENT)
  enable(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('userId', uuidParam) userId: string,
    @Body(new ZodValidationPipe(reasonBody)) body: z.output<typeof reasonBody>,
  ): Promise<void> {
    return this.memberships.setStatus(
      actorOf(auth, tenantId, request),
      userId,
      'active',
      body.reason,
    );
  }

  /** AUTH-003a: إعادة تعيين مباشرة. الكلمة المؤقتة في الرد مرة واحدة. */
  @RequirePermission('users.reset_password')
  @Post(':userId/reset-password')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  resetPassword(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('userId', uuidParam) userId: string,
    @Body(new ZodValidationPipe(reasonBody)) body: z.output<typeof reasonBody>,
  ): Promise<TempPasswordIssued> {
    return this.passwords.resetPassword(actorOf(auth, tenantId, request), userId, body.reason);
  }

  @RequirePermission('users.reset_password')
  @Post(':userId/unlock')
  @HttpCode(HttpStatus.NO_CONTENT)
  unlock(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('userId', uuidParam) userId: string,
    @Body(new ZodValidationPipe(reasonBody)) body: z.output<typeof reasonBody>,
  ): Promise<void> {
    return this.passwords.unlock(actorOf(auth, tenantId, request), userId, body.reason);
  }
}

/** طلبات إعادة التعيين الموجهة للمدرسة المختارة (AUTH-003). */
@Controller('password-reset-requests')
export class SchoolResetRequestsController {
  constructor(private readonly passwords: SchoolPasswordAdmin) {}

  @RequirePermission('users.reset_password')
  @Get()
  list(@CurrentTenantId() tenantId: string): Promise<SchoolResetRequestView[]> {
    return this.passwords.listRequests(tenantId);
  }

  @RequirePermission('users.reset_password')
  @Post(':requestId/approve')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  approve(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('requestId', uuidParam) requestId: string,
    @Body(new ZodValidationPipe(optionalReasonBody)) body: z.output<typeof optionalReasonBody>,
  ): Promise<TempPasswordIssued> {
    return this.passwords.approveRequest(
      actorOf(auth, tenantId, request),
      requestId,
      body.reason ?? null,
    );
  }

  @RequirePermission('users.reset_password')
  @Post(':requestId/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  reject(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('requestId', uuidParam) requestId: string,
    @Body(new ZodValidationPipe(reasonBody)) body: z.output<typeof reasonBody>,
  ): Promise<void> {
    return this.passwords.rejectRequest(actorOf(auth, tenantId, request), requestId, body.reason);
  }
}
