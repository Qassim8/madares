import { routeResetRequest } from './password-reset.service.js';

describe('توجيه طلب إعادة التعيين (يمنع التصعيد بين المدارس)', () => {
  const school = (tenantId: string, isOwner = false) => ({ tenantId, isOwner });

  it('عضوية نشطة واحدة وليس مالكاً → المدرسة نفسها', () => {
    expect(routeResetRequest(false, [school('a')])).toEqual({
      routedTo: 'school',
      targetTenantId: 'a',
    });
  });

  it.each([
    ['عضويتان', false, [school('a'), school('b')]],
    ['مالك', false, [school('a', true)]],
    ['مدير منصة', true, []],
    ['مدير منصة وعضو', true, [school('a')]],
  ])('%s → المنصة', (_label, isPlatformAdmin, memberships) => {
    expect(routeResetRequest(isPlatformAdmin, memberships)).toEqual({
      routedTo: 'platform',
      targetTenantId: null,
    });
  });

  it('بلا عضويات نشطة وليس مدير منصة → لا طلب', () => {
    expect(routeResetRequest(false, [])).toBeUndefined();
  });
});
