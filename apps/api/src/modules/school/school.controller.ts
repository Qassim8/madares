import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { SchoolHoliday, SchoolSettings } from '@school/shared';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { RequirePermission } from '../access/access.decorators.js';
import {
  requestMetaOf,
  type AuthContext,
  type AuthenticatedRequest,
} from '../auth/auth-context.js';
import { CurrentAuth, CurrentTenantId } from '../auth/auth.decorators.js';
import { SchoolService, type SettingsActor } from './school.service.js';

const workDaysBody = z.strictObject({
  workDays: z
    .array(z.number().int().min(1).max(7))
    .min(1)
    .max(7)
    .refine((days) => new Set(days).size === days.length, { message: 'أيام مكررة' }),
});

const holidayBody = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
  })
  .refine((body) => body.endsOn >= body.startsOn, {
    message: 'نهاية العطلة قبل بدايتها',
    path: ['endsOn'],
  });

const holidayId = new ZodValidationPipe(z.uuid());

function actorOf(
  auth: AuthContext,
  tenantId: string,
  request: AuthenticatedRequest,
): SettingsActor {
  return { tenantId, userId: auth.userId, requestId: requestMetaOf(request).requestId };
}

/** إعدادات المدرسة المختارة (الخطوة 04): قراءة الاسم والمنطقة، أيام الدوام، والعطلات. */
@Controller('school')
export class SchoolController {
  constructor(private readonly school: SchoolService) {}

  @RequirePermission('settings.read')
  @Get()
  get(@CurrentTenantId() tenantId: string): Promise<SchoolSettings> {
    return this.school.get(tenantId);
  }

  @RequirePermission('settings.manage')
  @Put('work-days')
  setWorkDays(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(workDaysBody)) body: z.output<typeof workDaysBody>,
  ): Promise<SchoolSettings> {
    return this.school.setWorkDays(actorOf(auth, tenantId, request), body.workDays);
  }

  @RequirePermission('settings.read')
  @Get('holidays')
  listHolidays(@CurrentTenantId() tenantId: string): Promise<SchoolHoliday[]> {
    return this.school.listHolidays(tenantId);
  }

  @RequirePermission('settings.manage')
  @Post('holidays')
  createHoliday(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(holidayBody)) body: z.output<typeof holidayBody>,
  ): Promise<SchoolHoliday> {
    return this.school.createHoliday(actorOf(auth, tenantId, request), body);
  }

  @RequirePermission('settings.manage')
  @Put('holidays/:holidayId')
  updateHoliday(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('holidayId', holidayId) id: string,
    @Body(new ZodValidationPipe(holidayBody)) body: z.output<typeof holidayBody>,
  ): Promise<SchoolHoliday> {
    return this.school.updateHoliday(actorOf(auth, tenantId, request), id, body);
  }

  @RequirePermission('settings.manage')
  @Delete('holidays/:holidayId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeHoliday(
    @CurrentAuth() auth: AuthContext,
    @CurrentTenantId() tenantId: string,
    @Req() request: AuthenticatedRequest,
    @Param('holidayId', holidayId) id: string,
  ): Promise<void> {
    return this.school.removeHoliday(actorOf(auth, tenantId, request), id);
  }
}
