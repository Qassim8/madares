import { HttpException, HttpStatus } from '@nestjs/common';
import { ERROR_CODES, type ApiErrorBody, type ErrorCode } from '@school/shared';
import { ZodError } from 'zod';
import { AppException } from './app.exception.js';

const CODE_BY_STATUS: Readonly<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: ERROR_CODES.BAD_REQUEST,
  [HttpStatus.UNAUTHORIZED]: ERROR_CODES.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: ERROR_CODES.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ERROR_CODES.NOT_FOUND,
  [HttpStatus.CONFLICT]: ERROR_CODES.CONFLICT,
  [HttpStatus.UNPROCESSABLE_ENTITY]: ERROR_CODES.VALIDATION_FAILED,
};

function codeForStatus(status: number): ErrorCode {
  return (
    CODE_BY_STATUS[status] ?? (status >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.BAD_REQUEST)
  );
}

function messageOf(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'string') return response;
  if (typeof response === 'object' && 'message' in response) {
    const { message } = response;
    if (Array.isArray(message)) return message.join('; ');
    if (typeof message === 'string') return message;
  }
  return exception.message;
}

/**
 * يحوّل أي استثناء إلى الشكل الموحد للخطأ.
 * لا يضع stack trace ولا رسالة خطأ غير متوقع في الاستجابة: تُسجَّل في الخادم فقط.
 */
export function toErrorBody(exception: unknown, requestId?: string): ApiErrorBody {
  const base = requestId === undefined ? {} : { requestId };

  if (exception instanceof AppException) {
    const status = exception.getStatus();
    return {
      statusCode: status,
      code: exception.code,
      message: messageOf(exception),
      ...base,
      ...(exception.details === undefined ? {} : { details: exception.details }),
    };
  }

  if (exception instanceof ZodError) {
    return {
      statusCode: HttpStatus.BAD_REQUEST,
      code: ERROR_CODES.VALIDATION_FAILED,
      message: 'Validation failed',
      ...base,
      details: exception.issues,
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    return {
      statusCode: status,
      code: codeForStatus(status),
      message: messageOf(exception),
      ...base,
    };
  }

  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    code: ERROR_CODES.INTERNAL_ERROR,
    message: 'Internal server error',
    ...base,
  };
}
