import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AuthMeResponse } from '@school/shared';
import { createContext, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../auth-api';
import { resetSession } from './session';

/**
 * /me يوفره RequireSession عبر سياق React. المكونات تحته تقرأ السياق لا الـ query مباشرة، فلا ترى
 * أبداً null أثناء الخروج: تغيّر القيمة يمرّ من الأب أولاً، فيستبدل الحارس الشجرة كلها بالتحويل.
 */
export const MeContext = createContext<AuthMeResponse | null>(null);

/** /me بعد اجتياز الحارسات: لا يكون null. */
export function useRequiredMe(): AuthMeResponse {
  const me = useContext(MeContext);
  if (!me) throw new Error('useRequiredMe خارج مسار محمي بجلسة');
  return me;
}

/** اختيار المدرسة أو تبديلها: يمسح الـ cache كاملاً ثم يضع /me الجديد. */
export function useSelectSchool() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (schoolId: string) => authApi.selectSchool(schoolId),
    onSuccess: (me) => resetSession(queryClient, me),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => authApi.logout(),
    // حتى لو فشل الطلب (جلسة منتهية أصلاً) تُمسح الحالة المحلية.
    onSettled: () => {
      resetSession(queryClient, null);
      void navigate('/login', { replace: true });
    },
  });
}
