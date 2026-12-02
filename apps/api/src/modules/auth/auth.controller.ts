import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { AuthMeResponse, PasswordResetRequestAccepted } from '@school/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import type { AppConfig } from '../../config/app-config.js';
import { APP_CONFIG } from '../../config/config.module.js';
import { requestMetaOf, type AuthContext, type AuthenticatedRequest } from './auth-context.js';
import { AllowDuringPasswordChange, CurrentAuth, Public } from './auth.decorators.js';
import { AuthService } from './auth.service.js';
import { PasswordResetService } from './password-reset.service.js';
import { clearSessionCookie, readSessionToken, setSessionCookie } from './session-cookie.js';

const email = z.string().trim().max(254).pipe(z.email());
/** حد أعلى قبل التجزئة يمنع استنزاف المعالج بمدخلات ضخمة. السياسة (10..128) للكلمة الجديدة فقط. */
const password = z.string().min(1).max(1024);

const loginBody = z.strictObject({ email, password });
const selectSchoolBody = z.strictObject({ schoolId: z.uuid() });
const changePasswordBody = z.strictObject({ currentPassword: password, newPassword: password });
const resetRequestBody = z.strictObject({ email });

const RESET_ACCEPTED: PasswordResetRequestAccepted = { status: 'accepted' };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly passwordReset: PasswordResetService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginBody)) body: z.output<typeof loginBody>,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthMeResponse> {
    const { token, me } = await this.auth.login(
      body.email,
      body.password,
      requestMetaOf(request),
      readSessionToken(request, this.config.auth.secureCookies),
    );
    setSessionCookie(response, token, this.config.auth.secureCookies);
    return me;
  }

  @AllowDuringPasswordChange()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(auth, requestMetaOf(request));
    clearSessionCookie(response, this.config.auth.secureCookies);
  }

  @AllowDuringPasswordChange()
  @Get('me')
  me(@CurrentAuth() auth: AuthContext): Promise<AuthMeResponse> {
    return this.auth.me(auth);
  }

  @Post('select-school')
  @HttpCode(HttpStatus.OK)
  selectSchool(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(selectSchoolBody)) body: z.output<typeof selectSchoolBody>,
    @Req() request: AuthenticatedRequest,
  ): Promise<AuthMeResponse> {
    return this.auth.selectSchool(auth, body.schoolId, requestMetaOf(request));
  }

  @AllowDuringPasswordChange()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(changePasswordBody)) body: z.output<typeof changePasswordBody>,
    @Req() request: AuthenticatedRequest,
  ): Promise<AuthMeResponse> {
    return this.auth.changePassword(
      auth,
      body.currentPassword,
      body.newPassword,
      requestMetaOf(request),
    );
  }

  /** AUTH-004: 202 بالجسم نفسه دائماً، سواء وُجد البريد أم لا. */
  @Public()
  @Post('password-reset-requests')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestPasswordReset(
    @Body(new ZodValidationPipe(resetRequestBody)) body: z.output<typeof resetRequestBody>,
    @Req() request: AuthenticatedRequest,
  ): Promise<PasswordResetRequestAccepted> {
    await this.passwordReset.request(body.email, requestMetaOf(request));
    return RESET_ACCEPTED;
  }
}
