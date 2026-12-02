import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { PlatformResetRequestView, TempPasswordIssued } from '@school/shared';
import { z } from 'zod';
import { optionalReasonBody, reasonBody } from '../../common/request-schemas.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PlatformAdminOnly } from '../access/access.decorators.js';
import { requestMetaOf, type AuthContext, type AuthenticatedRequest } from './auth-context.js';
import { CurrentAuth } from './auth.decorators.js';
import { PlatformPasswordAdmin } from './platform-password-admin.service.js';
import type { PlatformAdminActor } from './school-admin.js';

const requestIdParam = new ZodValidationPipe(z.uuid());

function actorOf(auth: AuthContext, request: AuthenticatedRequest): PlatformAdminActor {
  return { userId: auth.userId, sessionId: auth.sessionId, meta: requestMetaOf(request) };
}

/** طلبات إعادة التعيين الموجهة للمنصة (AUTH-003b). لمدير المنصة فقط، بلا سياق مدرسة. */
@Controller('platform/password-reset-requests')
export class PlatformResetRequestsController {
  constructor(private readonly admin: PlatformPasswordAdmin) {}

  @PlatformAdminOnly()
  @Get()
  list(): Promise<PlatformResetRequestView[]> {
    return this.admin.list();
  }

  @PlatformAdminOnly()
  @Post(':requestId/approve')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  approve(
    @CurrentAuth() auth: AuthContext,
    @Req() request: AuthenticatedRequest,
    @Param('requestId', requestIdParam) requestId: string,
    @Body(new ZodValidationPipe(optionalReasonBody)) body: z.output<typeof optionalReasonBody>,
  ): Promise<TempPasswordIssued> {
    return this.admin.approve(actorOf(auth, request), requestId, body.reason ?? null);
  }

  @PlatformAdminOnly()
  @Post(':requestId/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Req() request: AuthenticatedRequest,
    @Param('requestId', requestIdParam) requestId: string,
    @Body(new ZodValidationPipe(reasonBody)) body: z.output<typeof reasonBody>,
  ): Promise<void> {
    return this.admin.reject(actorOf(auth, request), requestId, body.reason);
  }
}
