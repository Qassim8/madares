import { assertTenantId, isTenantId, TenantContextError } from './tenant-id.js';

describe('isTenantId / assertTenantId', () => {
  it.each([
    '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    '3F2504E0-4F89-41D3-9A0C-0305E82C3301',
    '00000000-0000-0000-0000-000000000000',
  ])('يقبل uuid صالحاً: %s', (value) => {
    expect(isTenantId(value)).toBe(true);
    expect(() => assertTenantId(value)).not.toThrow();
  });

  it.each([
    ['فارغ', ''],
    ['نص', 'school-a'],
    ['بأقواس', '{3f2504e0-4f89-41d3-9a0c-0305e82c3301}'],
    ['دون شرطات', '3f2504e04f8941d39a0c0305e82c3301'],
    ['بمسافة', ' 3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
    ['محاولة حقن', "3f2504e0-4f89-41d3-9a0c-0305e82c3301' or '1'='1"],
    ['حرف غير ست عشري', '3f2504e0-4f89-41d3-9a0c-0305e82c330g'],
    ['ليس نصاً', 42],
    ['undefined', undefined],
  ])('يرفض: %s', (_label, value) => {
    expect(isTenantId(value)).toBe(false);
    expect(() => assertTenantId(value)).toThrow(TenantContextError);
  });
});
