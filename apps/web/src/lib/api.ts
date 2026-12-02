import { API_PREFIX, type ApiErrorBody, type HealthResponse } from '@school/shared';

/** رموز إضافية خاصة بالعميل (لا يعيدها الخادم). */
export type ClientErrorCode = ApiErrorBody['code'] | 'SERVER_UNREACHABLE';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ClientErrorCode,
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

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch(`/${API_PREFIX}/health`, {
      signal,
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'SERVER_UNREACHABLE');
  }

  if (!response.ok) {
    // الـ proxy يعيد خطأً بجسم غير JSON عندما يكون الـ API نفسه متوقفاً.
    const body: unknown = await response.json().catch(() => null);
    throw new ApiError(response.status, isApiErrorBody(body) ? body.code : 'SERVER_UNREACHABLE');
  }

  return (await response.json()) as HealthResponse;
}
