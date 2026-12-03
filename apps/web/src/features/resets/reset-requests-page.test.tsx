import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SchoolResetRequestView } from '@school/shared';
import { describe, expect, it } from 'vitest';
import { apiError, jsonResponse, makeMe, sentBody, mockApi, renderWithMe } from '../../test/render';
import { ResetRequestsPage } from './reset-requests-page';

const REQUEST: SchoolResetRequestView = {
  id: 'q1',
  userId: 'u1',
  fullName: 'نسيت كلمتي',
  email: 'forgot@example.test',
  requestedAt: '2026-12-03T10:00:00.000Z',
  expiresAt: '2026-12-10T10:00:00.000Z',
};
const ME = makeMe({ permissions: ['users.reset_password'] });

describe('صفحة طلبات إعادة التعيين', () => {
  it('تعرض الطلبات المفتوحة، وفارغة بإرشاد', async () => {
    mockApi({ 'GET /api/password-reset-requests': () => jsonResponse([REQUEST]) });
    const first = renderWithMe(<ResetRequestsPage />, { me: ME });
    expect(await screen.findByText('نسيت كلمتي')).toBeInTheDocument();
    expect(screen.getByText('forgot@example.test')).toBeInTheDocument();
    first.unmount();

    mockApi({ 'GET /api/password-reset-requests': () => jsonResponse([]) });
    renderWithMe(<ResetRequestsPage />, { me: ME });
    expect(await screen.findByText('لا طلبات مفتوحة')).toBeInTheDocument();
  });

  it('الموافقة: تنبيه التحقق من الهوية، ثم كلمة مؤقتة مرة واحدة لا تبقى في أي cache', async () => {
    let open = [REQUEST];
    mockApi({
      'GET /api/password-reset-requests': () => jsonResponse(open),
      'POST /api/password-reset-requests/q1/approve': () => {
        open = [];
        return jsonResponse({
          userId: 'u1',
          tempPassword: 'Appr#Pass-1234567',
          expiresInHours: 24,
        });
      },
    });
    const user = userEvent.setup();
    const { client } = renderWithMe(<ResetRequestsPage />, { me: ME });
    await user.click(await screen.findByRole('button', { name: 'موافقة نسيت كلمتي' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/تحقق من هوية صاحب الطلب أولاً/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'موافقة وإصدار كلمة مؤقتة' }));

    expect(await screen.findByText('Appr#Pass-1234567')).toBeInTheDocument();
    expect(
      JSON.stringify(
        client
          .getMutationCache()
          .getAll()
          .map((m) => m.state),
      ),
    ).not.toContain('Appr#Pass-1234567');
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      ),
    ).not.toContain('Appr#Pass-1234567');
    await user.click(screen.getByRole('button', { name: 'تم' }));
    await waitFor(() => expect(document.body.textContent).not.toContain('Appr#Pass-1234567'));
    expect(await screen.findByText('لا طلبات مفتوحة')).toBeInTheDocument();
  });

  it('الرفض يتطلب سبباً ويرسله', async () => {
    let open = [REQUEST];
    const calls = mockApi({
      'GET /api/password-reset-requests': () => jsonResponse(open),
      'POST /api/password-reset-requests/q1/reject': () => {
        open = [];
        return new Response(null, { status: 204 });
      },
    });
    const user = userEvent.setup();
    renderWithMe(<ResetRequestsPage />, { me: ME });
    await user.click(await screen.findByRole('button', { name: 'رفض نسيت كلمتي' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'رفض الطلب' }));
    expect(within(dialog).getByText('السبب إلزامي.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('السبب'), 'لم أتحقق من الهوية');
    await user.click(within(dialog).getByRole('button', { name: 'رفض الطلب' }));
    expect(await screen.findByText('تم رفض الطلب.')).toBeInTheDocument();
    expect(sentBody(calls, 'POST')).toEqual({
      reason: 'لم أتحقق من الهوية',
    });
  });

  it('RESET_ROUTED_TO_PLATFORM: رسالة أن الطلب ذهب لمدير المنصة وتحديث القائمة', async () => {
    let open = [REQUEST];
    mockApi({
      'GET /api/password-reset-requests': () => jsonResponse(open),
      'POST /api/password-reset-requests/q1/approve': () => {
        open = [];
        return apiError(409, 'RESET_ROUTED_TO_PLATFORM');
      },
    });
    const user = userEvent.setup();
    renderWithMe(<ResetRequestsPage />, { me: ME });
    await user.click(await screen.findByRole('button', { name: 'موافقة نسيت كلمتي' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'موافقة وإصدار كلمة مؤقتة',
      }),
    );
    expect(await screen.findByText(/تتم الآن عبر مدير المنصة/)).toBeInTheDocument();
    expect(await screen.findByText('لا طلبات مفتوحة')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('RESET_REQUEST_NOT_OPEN يظهر في النافذة', async () => {
    mockApi({
      'GET /api/password-reset-requests': () => jsonResponse([REQUEST]),
      'POST /api/password-reset-requests/q1/approve': () => apiError(409, 'RESET_REQUEST_NOT_OPEN'),
    });
    const user = userEvent.setup();
    renderWithMe(<ResetRequestsPage />, { me: ME });
    await user.click(await screen.findByRole('button', { name: 'موافقة نسيت كلمتي' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'موافقة وإصدار كلمة مؤقتة' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('الطلب مغلق أو منتهي');
  });
});
