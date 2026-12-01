import { HttpException } from '@nestjs/common';
import type { ErrorCode } from '@school/shared';

/** خطأ أعمال برمز ثابت يترجمه العميل. استعمله بدل HttpException الخام. */
export class AppException extends HttpException {
  constructor(
    status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super({ code, message }, status);
  }
}
