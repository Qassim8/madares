import { describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest } from './api';
import { errorMessage } from './errors';
import { apiError, jsonResponse } from '../test/render';

function stubFetch(response: Response | Error) {
  const fn = vi.fn(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('عميل fetch', () => {
  it('GET بلا ترويسة CSRF، ومع cookie الجلسة', async () => {
    const fn = stubFetch(jsonResponse({ ok: true }));
    await apiRequest('/auth/me');
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/auth/me');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).not.toHaveProperty('X-Requested-With');
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    '%s يرسل X-Requested-With: fetch',
    async (method) => {
      const fn = stubFetch(jsonResponse({}));
      await apiRequest('/x', { method, body: { a: 1 } });
      const init = (fn.mock.calls[0] as unknown as [string, RequestInit])[1];
      expect(init.headers).toMatchObject({ 'X-Requested-With': 'fetch' });
      expect(init.body).toBe('{"a":1}');
    },
  );

  it('204 يعيد undefined', async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(apiRequest('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('يحوّل رد الخطأ إلى ApiError بالرمز والتفاصيل', async () => {
    stubFetch(
      jsonResponse(
        {
          statusCode: 400,
          code: 'WEAK_PASSWORD',
          message: 'x',
          details: { reasons: ['too_short'] },
        },
        400,
      ),
    );
    const error = await apiRequest('/x', { method: 'POST' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'WEAK_PASSWORD',
      details: { reasons: ['too_short'] },
    });
  });

  it('فشل الشبكة وجسم غير JSON ← SERVER_UNREACHABLE', async () => {
    stubFetch(new TypeError('failed'));
    await expect(apiRequest('/x')).rejects.toMatchObject({ code: 'SERVER_UNREACHABLE', status: 0 });
    stubFetch(new Response('<html>', { status: 502 }));
    await expect(apiRequest('/x')).rejects.toMatchObject({
      code: 'SERVER_UNREACHABLE',
      status: 502,
    });
  });

  it('الرسالة العربية من الرمز لا من message الخام', async () => {
    stubFetch(apiError(429, 'RATE_LIMITED'));
    const error = await apiRequest('/x').catch((e: unknown) => e);
    expect(errorMessage(error)).toBe('محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.');
    expect(errorMessage(new Error('boom'))).toBe('حدث خطأ غير متوقع.');
  });
});
