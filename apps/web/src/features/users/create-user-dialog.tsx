import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FormDialog } from '../../components/ui/form-dialog';
import { FormField } from '../../components/ui/form-field';
import { Input } from '../../components/ui/input';
import { t } from '../../i18n/t';
import { useRequiredMe } from '../../lib/auth/hooks';
import { can } from '../../lib/auth/session';
import { errorMessage } from '../../lib/errors';
import { rolesApi, usersApi } from '../../lib/settings-api';
import { useSecretMutation } from '../../lib/use-secret-mutation';
import { RoleCheckboxes } from './role-checkboxes';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CreatedUser {
  fullName: string;
  /** null: الحساب موجود، أُضيفت العضوية فقط. */
  tempPassword: string | null;
  tempPasswordExpiresInHours: number | null;
}

export interface CreateUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (result: CreatedUser) => void;
}

function CreateUserForm({ onOpenChange, onCreated }: Omit<CreateUserDialogProps, 'open'>) {
  const me = useRequiredMe();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [touched, setTouched] = useState(false);
  const create = useSecretMutation(usersApi.create);
  const roles = useQuery({
    queryKey: ['roles'],
    queryFn: ({ signal }) => rolesApi.list(signal),
    enabled: can(me, 'roles.read'),
  });

  const nameError = fullName.trim() === '' ? t('common.required') : undefined;
  const emailError =
    email.trim() === ''
      ? t('common.required')
      : EMAIL_PATTERN.test(email.trim())
        ? undefined
        : t('users.form.invalidEmail');

  function submit() {
    setTouched(true);
    if (nameError || emailError) return;
    void create
      .run({ email: email.trim(), fullName: fullName.trim(), roleIds: [...selected] })
      .then((result) =>
        onCreated({
          fullName: fullName.trim(),
          tempPassword: result.tempPassword,
          tempPasswordExpiresInHours: result.tempPasswordExpiresInHours,
        }),
      )
      .catch(() => undefined);
  }

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onOpenChange(false);
      }}
      title={t('users.form.title')}
      submitLabel={t('users.form.submit')}
      onSubmit={submit}
      loading={create.isPending}
      error={create.error ? errorMessage(create.error) : undefined}
    >
      <FormField label={t('users.form.fullName')} error={touched ? nameError : undefined}>
        {(control) => (
          <Input
            {...control}
            value={fullName}
            maxLength={200}
            autoComplete="off"
            invalid={touched && !!nameError}
            onChange={(event) => setFullName(event.target.value)}
          />
        )}
      </FormField>
      <FormField label={t('users.form.email')} error={touched ? emailError : undefined}>
        {(control) => (
          <Input
            {...control}
            type="email"
            dir="ltr"
            value={email}
            maxLength={254}
            autoComplete="off"
            invalid={touched && !!emailError}
            onChange={(event) => setEmail(event.target.value)}
            className="text-start"
          />
        )}
      </FormField>
      {roles.data && roles.data.length > 0 && (
        <>
          <RoleCheckboxes
            legend={t('users.form.roles')}
            roles={roles.data}
            selected={selected}
            onToggle={(id) =>
              setSelected((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
          />
          <p className="-mt-2 text-xs text-muted">{t('users.form.rolesHint')}</p>
        </>
      )}
    </FormDialog>
  );
}

/** الحالة تُنشأ من جديد عند كل فتح: لا يبقى بريد أو اسم أو خطأ من فتحة سابقة. */
export function CreateUserDialog({ open, onOpenChange, onCreated }: CreateUserDialogProps) {
  if (!open) return null;
  return <CreateUserForm onOpenChange={onOpenChange} onCreated={onCreated} />;
}
