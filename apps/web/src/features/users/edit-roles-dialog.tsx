import { useMutation, useQuery } from '@tanstack/react-query';
import type { SchoolMember } from '@school/shared';
import { useState } from 'react';
import { FormDialog } from '../../components/ui/form-dialog';
import { t } from '../../i18n/t';
import { errorMessage } from '../../lib/errors';
import { rolesApi, usersApi } from '../../lib/settings-api';
import { RoleCheckboxes } from './role-checkboxes';

export interface EditRolesDialogProps {
  member: SchoolMember | null;
  onClose: () => void;
  onSaved: () => void;
}

function EditRolesForm({
  member,
  onClose,
  onSaved,
}: { member: SchoolMember } & Omit<EditRolesDialogProps, 'member'>) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(member.roles.map((role) => role.id)),
  );
  const [reason, setReason] = useState('');
  const roles = useQuery({ queryKey: ['roles'], queryFn: ({ signal }) => rolesApi.list(signal) });
  const save = useMutation({
    mutationFn: () => usersApi.setRoles(member.userId, [...selected], reason.trim() || undefined),
    onSuccess: onSaved,
  });

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('users.rolesDialog.title', { name: member.fullName })}
      description={t('users.rolesDialog.description')}
      submitLabel={t('users.rolesDialog.submit')}
      onSubmit={() => save.mutate()}
      loading={save.isPending}
      error={
        save.error
          ? errorMessage(save.error)
          : roles.isError
            ? errorMessage(roles.error)
            : undefined
      }
    >
      {roles.data && (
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
      )}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t('users.rolesDialog.reasonLabel')}
        <textarea
          value={reason}
          maxLength={500}
          rows={2}
          onChange={(event) => setReason(event.target.value)}
          className="w-full rounded-control border border-border bg-card p-3 text-sm font-normal text-text"
        />
      </label>
    </FormDialog>
  );
}

export function EditRolesDialog({ member, onClose, onSaved }: EditRolesDialogProps) {
  if (!member) return null;
  return <EditRolesForm key={member.userId} member={member} onClose={onClose} onSaved={onSaved} />;
}
