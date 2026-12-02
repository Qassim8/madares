/** صيغة uuid القياسية 8-4-4-4-12 (أي إصدار، أي حالة أحرف). */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTenantId(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** خطأ برمجي في استعمال سياق المدرسة (ليس خطأ مستخدم): يظهر 500 دون تفاصيل. */
export class TenantContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantContextError';
  }
}

export function assertTenantId(value: unknown): asserts value is string {
  if (!isTenantId(value)) {
    throw new TenantContextError('معرّف المدرسة ليس uuid صالحاً؛ لن يُضبط سياق المدرسة.');
  }
}
