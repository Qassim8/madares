import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/**
 * يتحقق من جسم الطلب بمخطط zod: `@Body(new ZodValidationPipe(schema)) body`.
 * الفشل يرمي ZodError، فيحوّله AllExceptionsFilter إلى 400 VALIDATION_FAILED.
 * zod 4 لا يضع القيم المدخلة في الأخطاء افتراضياً، فلا تظهر كلمة مرور في الرد.
 */
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    return this.schema.parse(value);
  }
}
