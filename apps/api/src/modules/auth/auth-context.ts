import type { Request } from 'express';

/**
 * سياق الطلب الموثق. يضعه AuthGuard من الجلسة في القاعدة وحدها، لا من جسم الطلب
 * ولا من query ولا من الترويسات. tenantId هو المدرسة المختارة في الجلسة (أو null).
 */
export interface AuthContext {
  userId: string;
  sessionId: string;
  /** المدرسة المختارة بعد التحقق من العضوية النشطة والمدرسة النشطة في هذا الطلب نفسه. */
  tenantId: string | null;
  isPlatformAdmin: boolean;
  mustChangePassword: boolean;
}

/** بيانات الطلب للتدقيق وحد المعدل. */
export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export type AuthenticatedRequest = Request & { auth?: AuthContext; id?: unknown };

const MAX_USER_AGENT = 512;

export function requestMetaOf(request: AuthenticatedRequest): RequestMeta {
  const userAgent = request.headers['user-agent'];
  return {
    ip: request.ip ?? null,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, MAX_USER_AGENT) : null,
    requestId:
      typeof request.id === 'string' || typeof request.id === 'number' ? String(request.id) : null,
  };
}
