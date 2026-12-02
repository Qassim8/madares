import { routeResetRequest } from './password-reset.service.js';

describe('توجيه طلب إعادة التعيين (يمنع التصعيد بين المدارس)', () => {
  const school = (tenantId: string, opts: { isOwner?: boolean; isActive?: boolean } = {}) => ({
    tenantId,
    isOwner: opts.isOwner ?? false,
    isActive: opts.isActive ?? true,
  });

  it('عضوية واحدة (نشطة) وليس مالكاً → المدرسة نفسها', () => {
    expect(routeResetRequest(false, [school('a')])).toEqual({
      routedTo: 'school',
      targetTenantId: 'a',
    });
  });

  it.each([
    ['عضويتان نشطتان', false, [school('a'), school('b')]],
    ['نشطة في مدرسة ومعطلة في أخرى', false, [school('a'), school('b', { isActive: false })]],
    ['معطلة في مدرسة ونشطة في أخرى', false, [school('a', { isActive: false }), school('b')]],
    ['مالك', false, [school('a', { isOwner: true })]],
    ['مدير منصة', true, []],
    ['مدير منصة وعضو', true, [school('a')]],
    ['مدير منصة بعضوية معطلة', true, [school('a', { isActive: false })]],
  ])('%s → المنصة', (_label, isPlatformAdmin, memberships) => {
    expect(routeResetRequest(isPlatformAdmin, memberships)).toEqual({
      routedTo: 'platform',
      targetTenantId: null,
    });
  });

  it.each([
    ['بلا عضويات', []],
    ['عضويته الوحيدة معطلة', [school('a', { isActive: false })]],
    ['مالك بعضوية وحيدة معطلة', [school('a', { isOwner: true, isActive: false })]],
    ['كل عضوياته معطلة', [school('a', { isActive: false }), school('b', { isActive: false })]],
  ])('%s وليس مدير منصة → لا طلب', (_label, memberships) => {
    expect(routeResetRequest(false, memberships)).toBeUndefined();
  });
});
