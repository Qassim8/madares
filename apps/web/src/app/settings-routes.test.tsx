import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { jsonResponse, makeMe, mockApi, renderApp } from '../test/render';
import { AppRoutes } from './App';

const REQUEST = {
  id: 'q1',
  userId: 'u1',
  fullName: 'نسيت كلمتي',
  email: 'forgot@example.test',
  requestedAt: '2026-12-03T10:00:00.000Z',
  expiresAt: '2026-12-10T10:00:00.000Z',
};

describe('مسارات الإعدادات والصلاحيات', () => {
  it('رابط مباشر بلا صلاحية: صفحة "لا تملك صلاحية" ولا يُطلب شيء من الخادم', async () => {
    const calls = mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe({ permissions: ['students.read'] })),
    });
    renderApp(<AppRoutes />, { route: '/settings/users' });
    expect(await screen.findByText('لا تملك صلاحية عرض هذه الصفحة')).toBeInTheDocument();
    expect(calls.map((c) => c.path)).toEqual(['/api/auth/me']);
    expect(screen.queryByRole('link', { name: 'الأدوار' })).not.toBeInTheDocument();
  });

  it('كل مسار إعدادات يُحرس بصلاحية القراءة الخاصة به', async () => {
    for (const route of ['/settings/roles', '/settings/reset-requests', '/settings/school']) {
      mockApi({ 'GET /api/auth/me': () => jsonResponse(makeMe({ permissions: ['users.read'] })) });
      const view = renderApp(<AppRoutes />, { route });
      expect(await screen.findByText('لا تملك صلاحية عرض هذه الصفحة')).toBeInTheDocument();
      view.unmount();
    }
  });

  it('القائمة تعرض عناصر الإعدادات تحت عنوان "الإعدادات" حسب الصلاحيات', async () => {
    mockApi({
      'GET /api/auth/me': () =>
        jsonResponse(makeMe({ permissions: ['users.read', 'settings.read'] })),
      'GET /api/users': () => jsonResponse({ items: [], total: 0, page: 1, pageSize: 25 }),
    });
    renderApp(<AppRoutes />, { route: '/settings/users' });
    const nav = await screen.findByRole('navigation', { name: 'القائمة الرئيسية' });
    expect(within(nav).getByText('الإعدادات')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'المستخدمون' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'المدرسة' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'الأدوار' })).not.toBeInTheDocument();
    expect(
      within(nav).queryByRole('link', { name: /طلبات إعادة التعيين/ }),
    ).not.toBeInTheDocument();
  });

  it('عدّاد طلبات إعادة التعيين المفتوحة يظهر بجانب العنصر لمن يملك الصلاحية فقط', async () => {
    mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe({ permissions: ['users.reset_password'] })),
      'GET /api/password-reset-requests': () => jsonResponse([REQUEST, { ...REQUEST, id: 'q2' }]),
    });
    const withPerm = renderApp(<AppRoutes />, { route: '/' });
    const link = await screen.findByRole('link', { name: /طلبات إعادة التعيين/ });
    await waitFor(() => expect(link).toHaveTextContent('2'));
    withPerm.unmount();

    const calls = mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe({ permissions: [] })),
    });
    renderApp(<AppRoutes />, { route: '/' });
    await screen.findByText(/مرحباً/);
    expect(calls.some((c) => c.path.includes('password-reset-requests'))).toBe(false);
  });

  it('الترويسة بلا مبدّل فروع ولا نص "فرع"', async () => {
    mockApi({ 'GET /api/auth/me': () => jsonResponse(makeMe()) });
    renderApp(<AppRoutes />, { route: '/' });
    await screen.findByText(/مرحباً/);
    expect(screen.getByRole('banner')).not.toHaveTextContent(/فرع|الفروع/);
    expect(document.body.textContent).not.toMatch(/فرع|الفروع/);
    expect(screen.queryByRole('button', { name: /الفروع/ })).not.toBeInTheDocument();
    void userEvent;
  });
});
