import type { SchoolMember } from '@school/shared';
import { pageMembers, usersListQuery } from './users-list-query.js';

const member = (n: number, over: Partial<SchoolMember> = {}): SchoolMember => ({
  userId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  membershipId: `m${String(n)}`,
  fullName: `عضو ${String(n)}`,
  email: `user${String(n)}@example.test`,
  status: 'active',
  isOwner: false,
  isLocked: false,
  roles: [],
  ...over,
});

describe('usersListQuery', () => {
  it('الافتراضيات', () => {
    expect(usersListQuery.parse({})).toEqual({
      page: 1,
      pageSize: 25,
      sort: 'name',
      order: 'asc',
    });
  });

  it('يحوّل النصوص الرقمية ويقص q ويعامل الفارغ كغائب', () => {
    expect(usersListQuery.parse({ page: '2', pageSize: '10', q: '  أحمد ' })).toMatchObject({
      page: 2,
      pageSize: 10,
      q: 'أحمد',
    });
    expect(usersListQuery.parse({ q: '   ' }).q).toBeUndefined();
  });

  it.each([
    [{ page: '0' }],
    [{ page: '-1' }],
    [{ page: '1.5' }],
    [{ page: 'abc' }],
    [{ pageSize: '0' }],
    [{ pageSize: '101' }],
    [{ q: 'x'.repeat(101) }],
    [{ sort: 'password' }],
    [{ sort: 'name:asc' }],
    [{ order: 'up' }],
    [{ unknown: '1' }],
  ])('يرفض %j', (input) => {
    expect(usersListQuery.safeParse(input).success).toBe(false);
  });
});

describe('pageMembers', () => {
  const all = [
    member(1, { fullName: 'ب', email: 'z@example.test' }),
    member(2, { fullName: 'أ', email: 'a@example.test', status: 'disabled' }),
    member(3, { fullName: 'ج', email: 'm@example.test' }),
  ];
  const q = (over: object) => usersListQuery.parse(over);

  it('يرتب بالاسم والبريد والحالة، تصاعدياً وتنازلياً', () => {
    expect(pageMembers(all, q({})).items.map((m) => m.fullName)).toEqual(['أ', 'ب', 'ج']);
    expect(pageMembers(all, q({ order: 'desc' })).items.map((m) => m.fullName)).toEqual([
      'ج',
      'ب',
      'أ',
    ]);
    expect(pageMembers(all, q({ sort: 'email' })).items.map((m) => m.email[0])).toEqual([
      'a',
      'm',
      'z',
    ]);
    expect(pageMembers(all, q({ sort: 'status' })).items.map((m) => m.status)).toEqual([
      'active',
      'active',
      'disabled',
    ]);
  });

  it('يبحث بالاسم أو البريد دون حساسية لحالة الأحرف، والإجمالي قبل الترقيم', () => {
    expect(pageMembers(all, q({ q: 'M@EXAMPLE' })).items.map((m) => m.fullName)).toEqual(['ج']);
    const result = pageMembers(all, q({ q: 'example', pageSize: 2, page: 2 }));
    expect(result.total).toBe(3);
    expect(result.items).toHaveLength(1);
  });

  it('صفحة بعد النهاية فارغة مع إجمالي صحيح', () => {
    expect(pageMembers(all, q({ page: 9 }))).toEqual({ items: [], total: 3 });
  });
});
