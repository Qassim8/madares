import {
  API_PREFIX,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  type ApiErrorBody,
  type HealthResponse,
} from '@school/shared';
import type { ClientOnlyCode } from '../i18n/ar/errors';

/** رموز الخطأ التي تراها الواجهة: رموز الخادم + رموز يولدها العميل. */
export type ClientErrorCode = ApiErrorBody['code'] | ClientOnlyCode;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ClientErrorCode,
    /** details من الخادم (مثل reasons في WEAK_PASSWORD). */
    readonly details?: unknown,
  ) {
    super(`API error ${status} (${code})`);
    this.name = 'ApiError';
  }
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === 'object' && value !== null && 'code' in value && typeof value.code === 'string'
  );
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

/**
 * عميل الـ API الوحيد في الواجهة. الـ cookie مع كل طلب، وترويسة CSRF على كل طلب غير GET
 * (CsrfGuard في الخادم)، وأي فشل يصبح ApiError بالرمز. المسارات نسبية: /api تمرّره Vite إلى الخادم.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers[CSRF_HEADER] = CSRF_HEADER_VALUE;
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`/${API_PREFIX}${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'SERVER_UNREACHABLE');
  }

  if (!response.ok) {
    // الـ proxy يعيد خطأً بجسم غير JSON عندما يكون الـ API نفسه متوقفاً.
    const body: unknown = await response.json().catch(() => null);
    throw isApiErrorBody(body)
      ? new ApiError(response.status, body.code, body.details)
      : new ApiError(response.status, 'SERVER_UNREACHABLE');
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/health', signal ? { signal } : {});
}
