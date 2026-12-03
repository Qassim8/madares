import { describe, expect, it } from 'vitest';
import { loginUrl, safeReturnTo } from './return-to';

describe('safeReturnTo (منع إعادة التوجيه المفتوحة)', () => {
  it.each([
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['https://evil.com', '/'],
    ['https://evil.com/students', '/'],
    ['javascript:alert(1)', '/'],
    ['data:text/html,<script>1</script>', '/'],
    ['/students\n/x', '/'],
    ['/stu\u0000dents', '/'],
    ['', '/'],
    [null, '/'],
    [undefined, '/'],
    ['/login', '/'],
    ['/login?returnTo=/x', '/'],
  ])('%j ← %j', (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });

  it('مسار داخلي بمعاملات وhash مقبول كما هو', () => {
    expect(safeReturnTo('/students?x=1')).toBe('/students?x=1');
    expect(safeReturnTo('/fees?a=1&b=2#top')).toBe('/fees?a=1&b=2#top');
    expect(safeReturnTo('/')).toBe('/');
  });

  it('رابط من أصل الصفحة نفسه يُختزل إلى المسار فقط', () => {
    expect(safeReturnTo(`${window.location.origin}/students?x=1`)).toBe('/students?x=1');
  });

  it('loginUrl يرمّز الصفحة المطلوبة ويتجاهل غير الآمن', () => {
    expect(loginUrl('/students?x=1')).toBe('/login?returnTo=%2Fstudents%3Fx%3D1');
    expect(loginUrl('/')).toBe('/login');
    expect(loginUrl('//evil.com')).toBe('/login');
  });
});
