import { useQuery } from '@tanstack/react-query';
import { useRequiredMe } from '../../lib/auth/hooks';
import { can } from '../../lib/auth/session';
import { resetRequestsApi } from '../../lib/settings-api';

export const RESET_REQUESTS_KEY = ['reset-requests'] as const;

/** طلبات إعادة التعيين المفتوحة. تُجلب فقط لمن يملك users.reset_password (الخادم يفحص أيضاً). */
export function useResetRequests() {
  const me = useRequiredMe();
  return useQuery({
    queryKey: RESET_REQUESTS_KEY,
    queryFn: ({ signal }) => resetRequestsApi.list(signal),
    enabled: can(me, 'users.reset_password'),
  });
}
