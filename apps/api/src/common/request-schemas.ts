import { z } from 'zod';

/** سبب العملية (7.6): يُسجَّل في التدقيق. */
export const reason = z.string().trim().min(1).max(500);

/** جسم فارغ أو غائب يُعامل كـ {} (POST بلا جسم). */
function emptyAsObject<S extends z.ZodType>(schema: S): z.ZodPreprocess<S, unknown> {
  return z.preprocess((value) => value ?? {}, schema);
}

/** السبب إلزامي (التعطيل، إعادة التعيين، فك القفل، الرفض). */
export const reasonBody = emptyAsObject(z.strictObject({ reason }));

/** السبب اختياري (الموافقة على طلب). */
export const optionalReasonBody = emptyAsObject(z.strictObject({ reason: reason.optional() }));
