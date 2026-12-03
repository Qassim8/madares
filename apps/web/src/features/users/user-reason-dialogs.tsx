import { useMutation } from '@tanstack/react-query';
import type { SchoolMember } from '@school/shared';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import type { SecretDialogProps } from '../../components/ui/secret-dialog';
import { t } from '../../i18n/t';
import { errorMessage } from '../../lib/errors';
import { usersApi } from '../../lib/settings-api';
import { useSecretMutation } from '../../lib/use-secret-mutation';

export interface ReasonAction {
  type: 'disable' | 'enable' | 'reset' | 'unlock';
  member: SchoolMember;
}

export type DoneResult =
  | { kind: 'notice'; message: string }
  | { kind: 'secret'; secret: NonNullable<SecretDialogProps['secret']> };

interface Props {
  action: ReasonAction | null;
  onClose: () => void;
  onDone: (result: DoneResult) => void;
}

function ReasonDialog({ action, onClose, onDone }: Props & { action: ReasonAction }) {
  const { type, member } = action;
  const plain = useMutation({
    mutationFn: (reason: string) => {
      if (type === 'disable') return usersApi.disable(member.userId, reason);
      if (type === 'enable') return usersApi.enable(member.userId, reason);
      return usersApi.unlock(member.userId, reason);
    },
    onSuccess: () =>
      onDone({
        kind: 'notice',
        message: t(
          type === 'disable'
            ? 'users.disabledDone'
            : type === 'enable'
              ? 'users.enabledDone'
              : 'users.unlock.done',
        ),
      }),
  });
  const reset = useSecretMutation((reason: string) =>
    usersApi.resetPassword(member.userId, reason),
  );

  const copy = {
    disable: {
      title: 'users.disable.title',
      body: 'users.disable.description',
      ok: 'users.disable.confirm',
    },
    enable: {
      title: 'users.enable.title',
      body: 'users.enable.description',
      ok: 'users.enable.confirm',
    },
    reset: {
      title: 'users.reset.title',
      body: 'users.reset.description',
      ok: 'users.reset.confirm',
    },
    unlock: {
      title: 'users.unlock.title',
      body: 'users.unlock.description',
      ok: 'users.unlock.confirm',
    },
  } as const;
  const keys = copy[type];
  const pending = type === 'reset' ? reset.isPending : plain.isPending;
  const error = type === 'reset' ? reset.error : plain.error;

  function confirm(reason: string | undefined) {
    if (reason === undefined) return;
    if (type === 'reset') {
      void reset
        .run(reason)
        .then((issued) =>
          onDone({
            kind: 'secret',
            secret: {
              title: t('users.reset.doneTitle'),
              body: t('users.reset.done', { name: member.fullName, hours: issued.expiresInHours }),
              value: issued.tempPassword,
            },
          }),
        )
        .catch(() => undefined);
    } else {
      plain.mutate(reason);
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(keys.title, { name: member.fullName })}
      description={t(keys.body)}
      confirmLabel={t(keys.ok)}
      destructive={type === 'disable'}
      requireReason
      loading={pending}
      error={error ? errorMessage(error) : undefined}
      onConfirm={confirm}
    />
  );
}

/** نوافذ التأكيد بسبب إلزامي (التعطيل والتفعيل وإعادة التعيين وفك القفل). تُنشأ بحالة نظيفة لكل إجراء. */
export function UserReasonDialogs({ action, onClose, onDone }: Props) {
  if (!action) return null;
  return (
    <ReasonDialog
      key={`${action.type}:${action.member.userId}`}
      action={action}
      onClose={onClose}
      onDone={onDone}
    />
  );
}
