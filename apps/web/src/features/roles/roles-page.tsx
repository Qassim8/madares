import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RoleView } from '@school/shared';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { DataTable, type DataTableColumn } from '../../components/ui/data-table';
import { Notice } from '../../components/ui/notice';
import { PageHeader } from '../../components/ui/page-header';
import { t } from '../../i18n/t';
import { useRequiredMe } from '../../lib/auth/hooks';
import { can } from '../../lib/auth/session';
import { errorMessage } from '../../lib/errors';
import { rolesApi } from '../../lib/settings-api';
import { RoleFormDialog } from './role-form-dialog';

/** الإعدادات ← الأدوار (AUTH-005). الأدوار الافتراضية للعرض فقط، والمخصصة تُنشأ وتُعدَّل وتُحذف. */
export function RolesPage() {
  const me = useRequiredMe();
  const queryClient = useQueryClient();
  const canManage = can(me, 'roles.manage');
  const [form, setForm] = useState<{ role: RoleView | null; mode: 'create' | 'edit' | 'view' }>();
  const [deleting, setDeleting] = useState<RoleView | null>(null);
  const [notice, setNotice] = useState<string>();

  const roles = useQuery({ queryKey: ['roles'], queryFn: ({ signal }) => rolesApi.list(signal) });
  const remove = useMutation({
    mutationFn: (roleId: string) => rolesApi.remove(roleId),
    onSuccess: () => {
      setDeleting(null);
      setNotice(t('roles.deletedDone'));
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const columns: DataTableColumn<RoleView>[] = [
    {
      id: 'name',
      header: t('roles.form.name'),
      primary: true,
      cell: (role) => (
        <span className="flex flex-wrap items-center gap-2">
          {role.name}
          {role.isSystem && (
            <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted">
              {t('roles.system')}
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'description',
      header: t('roles.form.description'),
      cell: (role) => role.description || '—',
    },
    {
      id: 'members',
      header: t('roles.membersHeader'),
      cell: (role) => t('roles.members', { count: role.memberCount }),
    },
    {
      id: 'permissions',
      header: t('roles.form.permissions'),
      cell: (role) =>
        role.permissions.length === 0
          ? t('roles.noPermissions')
          : t('roles.permissionsCount', { count: role.permissions.length }),
    },
  ];

  function renderActions(role: RoleView) {
    const label = (key: 'view' | 'edit' | 'delete') => `${t(`roles.actions.${key}`)} ${role.name}`;
    return (
      <span className="flex items-center gap-1">
        {role.isSystem || !canManage ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={label('view')}
            onClick={() => setForm({ role, mode: 'view' })}
          >
            <Eye className="size-4" aria-hidden="true" />
            {t('roles.actions.view')}
          </Button>
        ) : (
          <>
            <Button
              variant="ghost"
              size="sm"
              aria-label={label('edit')}
              onClick={() => setForm({ role, mode: 'edit' })}
            >
              <Pencil className="size-4" aria-hidden="true" />
              {t('roles.actions.edit')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={label('delete')}
              className="text-danger"
              onClick={() => {
                remove.reset();
                setDeleting(role);
              }}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              {t('roles.actions.delete')}
            </Button>
          </>
        )}
      </span>
    );
  }

  return (
    <>
      <PageHeader
        title={t('roles.title')}
        description={t('roles.description')}
        actions={
          canManage ? (
            <Button onClick={() => setForm({ role: null, mode: 'create' })}>
              <Plus className="size-4" aria-hidden="true" />
              {t('roles.create')}
            </Button>
          ) : undefined
        }
      />
      <Notice message={notice} onDismiss={() => setNotice(undefined)} />
      <DataTable
        caption={t('roles.title')}
        columns={columns}
        rows={roles.data}
        rowKey={(role) => role.id}
        isLoading={roles.isFetching}
        errorMessage={roles.isError && !roles.data ? errorMessage(roles.error) : undefined}
        onRetry={() => void roles.refetch()}
        empty={{ title: t('roles.empty.title'), description: t('roles.empty.description') }}
        rowActions={renderActions}
        hidePagination
      />

      {form && (
        <RoleFormDialog
          key={form.role?.id ?? 'new'}
          role={form.role}
          mode={form.mode}
          onClose={() => setForm(undefined)}
          onSaved={() => {
            setForm(undefined);
            setNotice(t('roles.savedDone'));
            void queryClient.invalidateQueries({ queryKey: ['roles'] });
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t('roles.delete.title', { name: deleting?.name ?? '' })}
        description={t('roles.delete.description')}
        confirmLabel={t('roles.delete.confirm')}
        destructive
        loading={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : undefined}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </>
  );
}
