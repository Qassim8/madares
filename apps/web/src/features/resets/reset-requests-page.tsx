import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SchoolResetRequestView } from '@school/shared';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { DataTable, type DataTableColumn } from '../../components/ui/data-table';
import { Notice } from '../../components/ui/notice';
import { PageHeader } from '../../components/ui/page-header';
import { SecretDialog, type SecretDialogProps } from '../../components/ui/secret-dialog';
import { t } from '../../i18n/t';
import { ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { formatDateTime } from '../../lib/format';
import { resetRequestsApi } from '../../lib/settings-api';
import { useSecretMutation } from '../../lib/use-secret-mutation';
import { RESET_REQUESTS_KEY, useResetRequests } from './use-reset-requests';

type Action = { type: 'approve' | 'reject'; request: SchoolResetRequestView };

function RequestDialog({
  action,
  onClose,
  onApproved,
  onRejected,
  onRerouted,
}: {
  action: Action;
  onClose: () => void;
  onApproved: (secret: NonNullable<SecretDialogProps['secret']>) => void;
  onRejected: () => void;
  onRerouted: () => void;
}) {
  const { type, request } = action;
  const approve = useSecretMutation(() => resetRequestsApi.approve(request.id));
  const reject = useMutation({
    mutationFn: (reason: string) => resetRequestsApi.reject(request.id, reason),
    onSuccess: onRejected,
  });
  const failure = type === 'approve' ? approve.error : reject.error;

  // الخادم يعيد حساب التوجيه لحظة الموافقة: قد يكون الطلب انتقل إلى مدير المنصة.
  function handleFailure(error: unknown) {
    if (error instanceof ApiError && error.code === 'RESET_ROUTED_TO_PLATFORM') onRerouted();
  }

  function confirm(reason: string | undefined) {
    if (type === 'approve') {
      void approve
        .run(undefined)
        .then((issued) =>
          onApproved({
            title: t('resets.approve.doneTitle'),
            body: t('resets.approve.done', {
              name: request.fullName,
              hours: issued.expiresInHours,
            }),
            value: issued.tempPassword,
          }),
        )
        .catch(handleFailure);
    } else if (reason !== undefined) {
      reject.mutate(reason, { onError: handleFailure });
    }
  }

  const keys = type === 'approve' ? 'resets.approve' : 'resets.reject';
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(`${keys}.title`, { name: request.fullName })}
      description={t(`${keys}.description`)}
      confirmLabel={t(`${keys}.confirm`)}
      destructive={type === 'reject'}
      requireReason={type === 'reject'}
      loading={type === 'approve' ? approve.isPending : reject.isPending}
      error={failure ? errorMessage(failure) : undefined}
      onConfirm={confirm}
    />
  );
}

/** الإعدادات ← طلبات إعادة التعيين (AUTH-003). الموافقة تُصدر كلمة مؤقتة تُعرض مرة واحدة. */
export function ResetRequestsPage() {
  const queryClient = useQueryClient();
  const requests = useResetRequests();
  const [action, setAction] = useState<Action | null>(null);
  const [secret, setSecret] = useState<SecretDialogProps['secret']>();
  const [notice, setNotice] = useState<string>();

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: RESET_REQUESTS_KEY });
  }

  const columns: DataTableColumn<SchoolResetRequestView>[] = [
    { id: 'name', header: t('resets.columns.name'), primary: true, cell: (r) => r.fullName },
    {
      id: 'email',
      header: t('resets.columns.email'),
      cell: (r) => (
        <span dir="ltr" className="inline-block text-start">
          {r.email}
        </span>
      ),
    },
    {
      id: 'requestedAt',
      header: t('resets.columns.requestedAt'),
      cell: (r) => formatDateTime(r.requestedAt),
    },
    {
      id: 'expiresAt',
      header: t('resets.columns.expiresAt'),
      cell: (r) => formatDateTime(r.expiresAt),
    },
  ];

  return (
    <>
      <PageHeader title={t('resets.title')} description={t('resets.description')} />
      <Notice message={notice} onDismiss={() => setNotice(undefined)} />
      <DataTable
        caption={t('resets.title')}
        columns={columns}
        rows={requests.data}
        rowKey={(r) => r.id}
        isLoading={requests.isFetching}
        errorMessage={requests.isError && !requests.data ? errorMessage(requests.error) : undefined}
        onRetry={() => void requests.refetch()}
        empty={{ title: t('resets.empty.title'), description: t('resets.empty.description') }}
        hidePagination
        rowActions={(request) => (
          <span className="flex items-center gap-1">
            <Button
              size="sm"
              aria-label={`${t('resets.actions.approve')} ${request.fullName}`}
              onClick={() => setAction({ type: 'approve', request })}
            >
              <Check className="size-4" aria-hidden="true" />
              {t('resets.actions.approve')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              aria-label={`${t('resets.actions.reject')} ${request.fullName}`}
              onClick={() => setAction({ type: 'reject', request })}
            >
              <X className="size-4" aria-hidden="true" />
              {t('resets.actions.reject')}
            </Button>
          </span>
        )}
      />
      {action && (
        <RequestDialog
          key={`${action.type}:${action.request.id}`}
          action={action}
          onClose={() => setAction(null)}
          onApproved={(next) => {
            setAction(null);
            refresh();
            setSecret(next);
          }}
          onRejected={() => {
            setAction(null);
            refresh();
            setNotice(t('resets.reject.done'));
          }}
          onRerouted={() => {
            setAction(null);
            refresh();
            setNotice(t('resets.routedToPlatform'));
          }}
        />
      )}
      <SecretDialog secret={secret} onClose={() => setSecret(undefined)} />
    </>
  );
}
