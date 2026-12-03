import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { AuthMeResponse } from '@school/shared';
import type { ReactElement } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import { createQueryClient } from '../app/query-client';
import { MeContext } from '../lib/auth/hooks';

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function apiError(status: number, code: string): Response {
  return jsonResponse({ statusCode: status, code, message: 'x' }, status);
}

export function makeMe(overrides: Partial<AuthMeResponse> = {}): AuthMeResponse {
  return {
    user: { id: 'u1', email: 'u@example.test', fullName: 'مستخدم اختبار', isPlatformAdmin: false },
    mustChangePassword: false,
    schools: [{ id: 's1', name: 'مدرسة الأمل', isOwner: false }],
    selectedSchoolId: 's1',
    permissions: [],
    ...overrides,
  };
}

export interface RecordedCall {
  method: string;
  path: string;
  init: RequestInit | undefined;
}

/** جسم JSON المرسل في أول طلب بهذه الطريقة (للتحقق مما أُرسل فعلاً). */
export function sentBody(calls: RecordedCall[], method: string): unknown {
  const body = calls.find((c) => c.method === method)?.init?.body;
  return typeof body === 'string' ? JSON.parse(body) : undefined;
}

type Handler = (call: RecordedCall) => Response | Promise<Response>;

/**
 * يستبدل fetch العام بموجّه حسب "METHOD /path". المسار غير المعرّف يفشل الاختبار (لا طلب خفي).
 * يعيد قائمة الطلبات المسجلة.
 */
export function mockApi(handlers: Record<string, Handler>): RecordedCall[] {
  const calls: RecordedCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const path =
        typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
      const call = { method, path, init };
      calls.push(call);
      const handler = handlers[`${method} ${path}`];
      if (!handler) throw new Error(`طلب غير متوقع: ${method} ${path}`);
      return handler(call);
    }),
  );
  return calls;
}

export function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

export function renderApp(
  ui: ReactElement,
  options: { route?: string; client?: QueryClient } = {},
) {
  const client = options.client ?? createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } });
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[options.route ?? '/']}>
        {ui}
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, ...result };
}

/** يعرض صفحة محمية: MeContext كما يضعه RequireSession (useRequiredMe). */
export function renderWithMe(
  ui: ReactElement,
  options: { me?: AuthMeResponse; route?: string; client?: QueryClient } = {},
) {
  return renderApp(
    <MeContext.Provider value={options.me ?? makeMe()}>{ui}</MeContext.Provider>,
    options,
  );
}
