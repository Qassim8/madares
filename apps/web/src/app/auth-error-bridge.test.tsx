import { useQuery } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, jsonResponse, makeMe, mockApi, renderApp } from '../test/render';
import { apiRequest } from '../lib/api';
import { ME_KEY } from '../lib/auth/session';
import { AuthErrorBridge } from './auth-error-bridge';

function Failing() {
  useQuery({
    queryKey: ['students'],
    queryFn: () => apiRequest('/students'),
    retry: false,
  });
  return <p>الصفحة</p>;
}

function setup(response: Response) {
  mockApi({ 'GET /api/students': () => response });
  const utils = renderApp(
    <>
      <AuthErrorBridge />
      <Failing />
    </>,
    { route: '/students?page=2' },
  );
  utils.client.setQueryData(ME_KEY, makeMe());
  return utils;
}

const loc = () => screen.getByTestId('location').textContent;

describe('AuthErrorBridge: معالجة أكواد الجلسة مركزياً من أي query', () => {
  it('401 ← الدخول مع returnTo، ويُمسح الـ cache', async () => {
    const { client } = setup(apiError(401, 'UNAUTHORIZED'));
    await screen.findByText('الصفحة');
    await vi_waitFor(() => expect(loc()).toBe('/login?returnTo=%2Fstudents%3Fpage%3D2'));
    expect(client.getQueryData(ME_KEY)).toBeNull();
    expect(client.getQueryData(['students'])).toBeUndefined();
  });

  it('PASSWORD_CHANGE_REQUIRED ← /change-password', async () => {
    setup(apiError(403, 'PASSWORD_CHANGE_REQUIRED'));
    await vi_waitFor(() => expect(loc()).toBe('/change-password'));
  });

  it('SCHOOL_NOT_SELECTED ← /select-school', async () => {
    setup(apiError(403, 'SCHOOL_NOT_SELECTED'));
    await vi_waitFor(() => expect(loc()).toBe('/select-school'));
  });

  it('غيرها: لا تحويل', async () => {
    setup(apiError(403, 'PERMISSION_DENIED'));
    await new Promise((r) => setTimeout(r, 50));
    expect(loc()).toBe('/students?page=2');
  });

  it('خطأ mutation يُعالَج مثل query', async () => {
    mockApi({
      'POST /api/x': () =>
        jsonResponse({ statusCode: 401, code: 'UNAUTHORIZED', message: '' }, 401),
    });
    function Mut() {
      const m = useMutationLike();
      return <button onClick={() => m()}>اذهب</button>;
    }
    renderApp(
      <>
        <AuthErrorBridge />
        <Mut />
      </>,
      { route: '/fees' },
    );
    (await screen.findByRole('button', { name: 'اذهب' })).click();
    await vi_waitFor(() => expect(loc()).toBe('/login?returnTo=%2Ffees'));
  });
});

import { waitFor as vi_waitFor } from '@testing-library/react';
import { useMutation } from '@tanstack/react-query';
function useMutationLike() {
  const m = useMutation({ mutationFn: () => apiRequest('/x', { method: 'POST' }) });
  return () => m.mutate();
}
