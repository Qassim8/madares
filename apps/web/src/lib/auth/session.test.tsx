import { useQuery, useQueryClient } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '../../app/query-client';
import { jsonResponse, makeMe, mockApi, renderApp } from '../../test/render';
import { ME_KEY, can, resetSession, useMe } from './session';

describe('can (للإخفاء فقط)', () => {
  it('بلا صلاحية مطلوبة: متاح. وإلا بالاسم', () => {
    const me = makeMe({ permissions: ['users.read'] });
    expect(can(me, undefined)).toBe(true);
    expect(can(me, 'users.read')).toBe(true);
    expect(can(me, 'users.manage')).toBe(false);
    expect(can(null, 'users.read')).toBe(false);
  });
});

describe('resetSession: لا تبقى بيانات مدرسة أو مستخدم سابق', () => {
  it('تبديل المدرسة لا يُبقي أي query سابق في الـ cache', () => {
    const client = createQueryClient();
    client.setQueryData(ME_KEY, makeMe({ selectedSchoolId: 's1' }));
    client.setQueryData(['students', 's1'], [{ name: 'طالب المدرسة الأولى' }]);
    client.setQueryData(['fees', 's1', { page: 2 }], { total: 5 });
    expect(client.getQueryCache().getAll()).toHaveLength(3);

    const next = makeMe({
      selectedSchoolId: 's2',
      schools: [
        { id: 's1', name: 'مدرسة الأمل', isOwner: false },
        { id: 's2', name: 'مدرسة النور', isOwner: false },
      ],
    });
    resetSession(client, next);

    const keys = client
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey);
    expect(keys).toEqual([ME_KEY]);
    expect(client.getQueryData(ME_KEY)).toEqual(next);
    expect(client.getQueryData(['students', 's1'])).toBeUndefined();
  });

  it('الخروج: لا يبقى شيء، و/me = null', () => {
    const client = createQueryClient();
    client.setQueryData(ME_KEY, makeMe());
    client.setQueryData(['students'], [1]);
    resetSession(client, null);
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ).toEqual([ME_KEY]);
    expect(client.getQueryData(ME_KEY)).toBeNull();
  });

  it('مكون مرتبط بـ useMe يرى /me الجديد بعد المسح (المراقب لا يبقى على query محذوف)', async () => {
    mockApi({ 'GET /api/auth/me': () => jsonResponse(makeMe({ selectedSchoolId: 's1' })) });
    let reset: ((me: ReturnType<typeof makeMe> | null) => void) | undefined;
    function Probe() {
      const me = useMe();
      const client = useQueryClient();
      reset = (next) => resetSession(client, next);
      const other = useQuery({ queryKey: ['students', 's1'], queryFn: () => ['قديم'] });
      return (
        <p data-testid="out">
          {me.data?.selectedSchoolId ?? 'none'}|{other.data?.[0] ?? '-'}
        </p>
      );
    }
    renderApp(<Probe />);
    expect(await screen.findByText('s1|قديم')).toBeInTheDocument();

    act(() => reset?.(makeMe({ selectedSchoolId: 's2' })));
    expect(await screen.findByText(/^s2\|/)).toBeInTheDocument();
    // الـ query القديمة لم تعد في الـ cache.
  });
});
