import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StatusPage } from './StatusPage';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <StatusPage />
    </QueryClientProvider>,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('StatusPage', () => {
  it('يعرض حالة الفحص ثم نجاح الخادم والقاعدة', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ status: 'ok', database: 'up', timestamp: '2026-12-01T00:00:00.000Z' }),
        ),
    );

    renderPage();

    expect(screen.getAllByText('جارٍ الفحص…')).toHaveLength(2);
    expect(await screen.findByText('يعمل')).toBeInTheDocument();
    expect(screen.getByText('متصلة')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('يعرض رسالة عربية عند توقف القاعدة ويعيد المحاولة بزر', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ statusCode: 503, code: 'DATABASE_UNAVAILABLE', message: 'x' }, 503),
      )
      .mockResolvedValueOnce(
        jsonResponse({ status: 'ok', database: 'up', timestamp: '2026-12-01T00:00:00.000Z' }),
      );
    vi.stubGlobal('fetch', fetchMock);

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('قاعدة البيانات غير متاحة حالياً.');
    expect(screen.getByText('غير متاحة')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));

    expect(await screen.findByText('متصلة')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('يعرض رسالة الوصول عند تعذّر الاتصال بالخادم', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('تعذّر الوصول إلى الخادم.');
    expect(screen.getByText('لا يعمل')).toBeInTheDocument();
  });
});
