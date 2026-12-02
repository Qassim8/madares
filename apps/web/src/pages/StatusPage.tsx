import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '../lib/api';
import { errorMessage } from '../lib/errors';

type RowState = 'up' | 'down' | 'loading';

const STATE_STYLES: Record<RowState, string> = {
  up: 'bg-emerald-50 text-emerald-700',
  down: 'bg-red-50 text-red-700',
  loading: 'bg-slate-100 text-slate-500',
};

function StatusRow({ label, state, text }: { label: string; state: RowState; text: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd
        data-state={state}
        className={`rounded-full px-3 py-1 text-sm font-medium ${STATE_STYLES[state]} ${
          state === 'loading' ? 'animate-pulse' : ''
        }`}
      >
        {text}
      </dd>
    </div>
  );
}

export function StatusPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    retry: false,
  });

  const serverState: RowState = health.isPending ? 'loading' : health.isError ? 'down' : 'up';
  const databaseState: RowState = health.isPending ? 'loading' : health.isSuccess ? 'up' : 'down';

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-slate-900">
      <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold">منصة إدارة المدارس</h1>
        <p className="mt-1 text-sm text-slate-500">حالة النظام</p>

        <dl className="mt-6 divide-y divide-slate-100" aria-live="polite">
          <StatusRow
            label="الخادم"
            state={serverState}
            text={health.isPending ? 'جارٍ الفحص…' : health.isError ? 'لا يعمل' : 'يعمل'}
          />
          <StatusRow
            label="قاعدة البيانات"
            state={databaseState}
            text={health.isPending ? 'جارٍ الفحص…' : health.isSuccess ? 'متصلة' : 'غير متاحة'}
          />
        </dl>

        {health.isError && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            <span>{errorMessage(health.error)}</span>
            <button
              type="button"
              onClick={() => void health.refetch()}
              disabled={health.isFetching}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 font-medium text-red-700 hover:bg-red-100 disabled:opacity-60"
            >
              إعادة المحاولة
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
