import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from '../lib/api';

export type SessionErrorHandler = (error: unknown) => void;

let handler: SessionErrorHandler | null = null;

/** يسجّله AuthErrorBridge (داخل الراوتر) كي تُعالَج أخطاء الجلسة مركزياً من أي query أو mutation. */
export function setSessionErrorHandler(next: SessionErrorHandler | null): void {
  handler = next;
}

function onError(error: unknown): void {
  if (error instanceof ApiError) handler?.(error);
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: { refetchOnWindowFocus: false },
    },
  });
}
