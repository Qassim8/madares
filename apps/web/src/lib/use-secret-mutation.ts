import { useMutation } from '@tanstack/react-query';

/**
 * mutation تعيد كلمة مؤقتة: النتيجة تُسلَّم للمستدعي فقط، ثم تُمسح فوراً من حالة الـ mutation
 * (reset) ومن الـ MutationCache (gcTime = 0). فلا تبقى كلمة مؤقتة في ذاكرة react-query.
 * عند الفشل يبقى error ظاهراً في النافذة إلى المحاولة التالية أو clearError.
 */
export function useSecretMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const mutation = useMutation({ mutationFn: fn, gcTime: 0 });
  async function run(vars: TVars): Promise<TResult> {
    const result = await mutation.mutateAsync(vars);
    mutation.reset();
    return result;
  }
  return { run, isPending: mutation.isPending, error: mutation.error, clearError: mutation.reset };
}
