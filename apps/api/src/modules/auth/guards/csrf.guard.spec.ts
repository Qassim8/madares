import type { ExecutionContext } from '@nestjs/common';
import type { AppConfig } from '../../../config/app-config.js';
import { AppException } from '../../../common/app.exception.js';
import { CsrfGuard } from './csrf.guard.js';

function contextFor(method: string, headers: Record<string, string>): ExecutionContext {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const request = { method, get: (name: string) => lower[name.toLowerCase()] };
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('CsrfGuard', () => {
  const guard = new CsrfGuard({ webOrigin: 'http://localhost:5173' } as AppConfig);
  const header = { 'X-Requested-With': 'fetch' };

  it('يمرر الطرق الآمنة دون شروط', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(guard.canActivate(contextFor(method, {}))).toBe(true);
    }
  });

  it('يمرر الطلب المغيّر بالترويسة، مع Origin وSec-Fetch-Site الصحيحين أو دونهما', () => {
    expect(guard.canActivate(contextFor('POST', header))).toBe(true);
    expect(
      guard.canActivate(
        contextFor('DELETE', {
          ...header,
          Origin: 'http://localhost:5173',
          'Sec-Fetch-Site': 'same-site',
        }),
      ),
    ).toBe(true);
  });

  it.each([
    ['بلا الترويسة', {}],
    ['بقيمة خاطئة', { 'X-Requested-With': 'XMLHttpRequest' }],
    ['Origin غريب', { ...header, Origin: 'http://evil.test' }],
    ['Origin بمنفذ آخر', { ...header, Origin: 'http://localhost:5174' }],
    ['cross-site', { ...header, 'Sec-Fetch-Site': 'cross-site' }],
    ['none', { ...header, 'Sec-Fetch-Site': 'none' }],
  ])('يرفض %s بـ CSRF_REJECTED', (_label, headers) => {
    try {
      guard.canActivate(contextFor('POST', headers));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).code).toBe('CSRF_REJECTED');
      expect((error as AppException).getStatus()).toBe(403);
    }
  });
});
