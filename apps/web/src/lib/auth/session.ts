import {
  hashKey,
  queryOptions,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type { AuthMeResponse } from '@school/shared';
import { ApiError } from '../api';
import { authApi } from '../auth-api';

export const ME_KEY = ['me'] as const;

/** null = غير مسجل الدخول (401 على /me ليس خطأً: هو حالة). غيره من الأخطاء يبقى خطأً. */
export const meQuery = queryOptions({
  queryKey: ME_KEY,
  queryFn: async ({ signal }): Promise<AuthMeResponse | null> => {
    try {
      return await authApi.me(signal);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  retry: false,
  staleTime: Infinity,
});

/** حالة المستخدم: المصدر الوحيد للحقيقة. */
export function useMe() {
  return useQuery(meQuery);
}

/**
 * يمسح كل بيانات الـ cache ثم يضع رد /me الجديد (أو null). يُستعمل عند الدخول والخروج واختيار
 * المدرسة وتبديلها وعند أي 401: لا تبقى بيانات مستخدم أو مدرسة سابقة على جهاز مشترك.
 *
 * لا نستعمل queryClient.clear() حرفياً: يحذف query الـ /me نفسها، فتبقى المكونات المشتركة فيها
 * (useMe) مرتبطة بنسخة محذوفة ولا ترى /me الجديد (اختبار session.test يثبت ذلك). لذلك تُلغى
 * الطلبات الجارية (حتى لا يعود رد مدرسة سابقة)، وتُحذف كل الـ queries عدا /me، ثم تُكتب قيمتها.
 *
 * وتُمسح الـ mutations أيضاً: متغيراتها قد تحمل كلمات مرور (الدخول، تغيير كلمة المرور) أو كلمات
 * مؤقتة، ولا يجوز أن تبقى في الذاكرة. الـ mutation الجارية التي استدعت المسح (الدخول، اختيار المدرسة)
 * لا تنقطع: المراقب يحتفظ بها، ويكتمل onSuccess/onSettled (اختبار session.test).
 */
export function resetSession(queryClient: QueryClient, me: AuthMeResponse | null): void {
  void queryClient.cancelQueries();
  const cache = queryClient.getQueryCache();
  for (const query of cache.getAll()) {
    if (query.queryHash !== hashKey(ME_KEY)) cache.remove(query);
  }
  queryClient.getMutationCache().clear();
  queryClient.setQueryData(ME_KEY, me);
}

/** نفس resetSession (يمسح كل شيء عدا /me ثم يضع قيمته): عند تغيير كلمة المرور وما يشبهه. */
export function useSessionReset() {
  const queryClient = useQueryClient();
  return (me: AuthMeResponse | null) => resetSession(queryClient, me);
}

/** فحص الصلاحية للإخفاء فقط. الخادم هو صاحب القرار. بالاسم دون النطاقات (تُضاف مع نطاق الفرع في 1.2، DEC-020). */
export function can(
  me: AuthMeResponse | null | undefined,
  permission: string | undefined,
): boolean {
  if (permission === undefined) return true;
  return me?.permissions.includes(permission) ?? false;
}
