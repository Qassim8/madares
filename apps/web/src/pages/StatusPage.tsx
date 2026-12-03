import { useQuery } from '@tanstack/react-query';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { t } from '../i18n/t';
import { fetchHealth } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { cn } from '../lib/utils';

type RowState = 'up' | 'down' | 'loading';

const STATE_STYLES: Record<RowState, string> = {
  up: 'bg-success-soft text-success',
  down: 'bg-danger-soft text-danger',
  loading: 'bg-background text-muted',
};

function StatusRow({ label, state, text }: { label: string; state: RowState; text: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd
        data-state={state}
        className={cn(
          'rounded-full px-3 py-1 text-sm font-medium',
          STATE_STYLES[state],
          state === 'loading' && 'animate-pulse',
        )}
      >
        {text}
      </dd>
    </div>
  );
}

/** حالة الخادم والقاعدة (عامة، بلا دخول). */
export function StatusPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    retry: false,
  });

  const serverState: RowState = health.isPending ? 'loading' : health.isError ? 'down' : 'up';
  const databaseState: RowState = health.isPending ? 'loading' : health.isSuccess ? 'up' : 'down';

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4 text-text">
      <Card className="w-full max-w-md p-6">
        <h1 className="text-xl font-semibold">{t('common.appName')}</h1>
        <p className="mt-1 text-sm text-muted">{t('common.statusPage.title')}</p>

        <dl className="mt-6 divide-y divide-border" aria-live="polite">
          <StatusRow
            label={t('common.statusPage.server')}
            state={serverState}
            text={
              health.isPending
                ? t('common.statusPage.checking')
                : health.isError
                  ? t('common.statusPage.serverDown')
                  : t('common.statusPage.serverUp')
            }
          />
          <StatusRow
            label={t('common.statusPage.database')}
            state={databaseState}
            text={
              health.isPending
                ? t('common.statusPage.checking')
                : health.isSuccess
                  ? t('common.statusPage.dbUp')
                  : t('common.statusPage.dbDown')
            }
          />
        </dl>

        {health.isError && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-control bg-danger-soft p-3 text-sm text-danger"
          >
            <span>{errorMessage(health.error)}</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void health.refetch()}
              loading={health.isFetching}
            >
              {t('common.retry')}
            </Button>
          </div>
        )}
      </Card>
    </main>
  );
}
