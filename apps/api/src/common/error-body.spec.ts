import { NotFoundException } from '@nestjs/common';
import { ERROR_CODES } from '@school/shared';
import { z } from 'zod';
import { AppException } from './app.exception.js';
import { toErrorBody } from './error-body.js';

describe('toErrorBody', () => {
  it('يحافظ على رمز AppException وحالته ومعرّف الطلب', () => {
    const body = toErrorBody(
      new AppException(503, ERROR_CODES.DATABASE_UNAVAILABLE, 'Database is unavailable'),
      'req-1',
    );

    expect(body).toEqual({
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database is unavailable',
      requestId: 'req-1',
    });
  });

  it('يحوّل استثناءات Nest إلى رمز مناسب', () => {
    const body = toErrorBody(new NotFoundException('Cannot GET /x'));

    expect(body).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Cannot GET /x',
    });
  });

  it('يحوّل أخطاء zod إلى VALIDATION_FAILED مع التفاصيل', () => {
    const result = z.object({ name: z.string() }).safeParse({});
    const error = result.success ? undefined : result.error;

    const body = toErrorBody(error);

    expect(body.statusCode).toBe(400);
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(Array.isArray(body.details)).toBe(true);
  });

  it('لا يكشف رسالة الخطأ غير المتوقع ولا stack trace', () => {
    const body = toErrorBody(new Error('password=secret at /srv/app/db.ts:10'));
    const serialized = JSON.stringify(body);

    expect(body.statusCode).toBe(500);
    expect(body.code).toBe('INTERNAL_ERROR');
    expect(body.message).toBe('Internal server error');
    expect(serialized).not.toContain('secret');
    expect(serialized).not.toContain('stack');
  });
});
