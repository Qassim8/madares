import * as Menu from '@radix-ui/react-dropdown-menu';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SchoolMember } from '@school/shared';
import { KeyRound, Lock, MoreHorizontal, Plus, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { DataTable, type DataTableColumn, type SortOrder } from '../../components/ui/data-table';
import { Notice } from '../../components/ui/notice';
import { PageHeader } from '../../components/ui/page-header';
import { SecretDialog, type SecretDialogProps } from '../../components/ui/secret-dialog';
import { StatusBadge } from '../../components/ui/status-badge';
import { t } from '../../i18n/t';
import { useRequiredMe } from '../../lib/auth/hooks';
import { can } from '../../lib/auth/session';
import { errorMessage } from '../../lib/errors';
import { usersApi, type UsersListParams } from '../../lib/settings-api';
import { CreateUserDialog } from './create-user-dialog';
import { EditRolesDialog } from './edit-roles-dialog';
import { UserReasonDialogs, type ReasonAction } from './user-reason-dialogs';

const SORTABLE = ['name', 'email', 'status'] as const;
type SortId = (typeof SORTABLE)[number];

function isSortId(value: string): value is SortId {
  return (SORTABLE as readonly string[]).includes(value);
}

type RowAction = { type: 'roles'; member: SchoolMember } | ReasonAction;

/** الإعدادات ← المستخدمون (AUTH-002، AUTH-003a، AUTH-007). الخادم يفحص كل إجراء بصلاحيته. */
export function UsersPage() {
  const me = useRequiredMe();
  const queryClient = useQueryClient();
  const canManage = can(me, 'users.manage');
  const canReset = can(me, 'users.reset_password');

  const [params, setParams] = useState<UsersListParams>({
    page: 1,
    pageSize: 25,
    q: '',
    sort: 'name',
    order: 'asc',
  });
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<RowAction | null>(null);
  const [secret, setSecret] = useState<SecretDialogProps['secret']>();
  const [notice, setNotice] = useState<string>();

  const users = useQuery({
    queryKey: ['users', params],
    queryFn: ({ signal }) => usersApi.list(params, signal),
    placeholderData: keepPreviousData,
  });

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['roles'] });
  }

  const columns: DataTableColumn<SchoolMember>[] = [
    {
      id: 'name',
      header: t('users.columns.name'),
      primary: true,
      sortable: true,
      cell: (member) => (
        <span className="flex flex-wrap items-center gap-2">
          {member.fullName}
          {member.isOwner && (
            <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
              {t('users.owner')}
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'email',
      header: t('users.columns.email'),
      sortable: true,
      cell: (member) => (
        <span dir="ltr" className="inline-block text-start">
          {member.email}
        </span>
      ),
    },
    {
      id: 'roles',
      header: t('users.columns.roles'),
      cell: (member) =>
        member.roles.length === 0 ? (
          <span className="text-muted">{t('users.noRoles')}</span>
        ) : (
          member.roles.map((role) => role.name).join('، ')
        ),
    },
    {
      id: 'status',
      header: t('users.columns.status'),
      sortable: true,
      cell: (member) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={member.status} />
          {member.isLocked && (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
              <Lock className="size-3" aria-hidden="true" />
              {t('users.locked')}
            </span>
          )}
        </span>
      ),
    },
  ];

  const hasActions = canManage || canReset;

  function renderActions(member: SchoolMember) {
    const self = member.userId === me.user.id;
    const items: Array<{
      key: string;
      label: string;
      icon: typeof Lock;
      run: () => void;
      danger?: boolean;
    }> = [];
    if (canManage) {
      items.push({
        key: 'roles',
        label: t('users.actions.editRoles'),
        icon: ShieldCheck,
        run: () => setAction({ type: 'roles', member }),
      });
      if (!self) {
        items.push(
          member.status === 'active'
            ? {
                key: 'disable',
                label: t('users.actions.disable'),
                icon: UserX,
                danger: true,
                run: () => setAction({ type: 'disable', member }),
              }
            : {
                key: 'enable',
                label: t('users.actions.enable'),
                icon: UserCheck,
                run: () => setAction({ type: 'enable', member }),
              },
        );
      }
    }
    if (canReset && !self) {
      items.push({
        key: 'reset',
        label: t('users.actions.resetPassword'),
        icon: KeyRound,
        run: () => setAction({ type: 'reset', member }),
      });
      if (member.isLocked) {
        items.push({
          key: 'unlock',
          label: t('users.actions.unlock'),
          icon: Lock,
          run: () => setAction({ type: 'unlock', member }),
        });
      }
    }
    if (items.length === 0) return null;
    return (
      <Menu.Root dir="rtl">
        <Menu.Trigger
          aria-label={t('users.actions.label', { name: member.fullName })}
          className="flex size-9 items-center justify-center rounded-control hover:bg-background"
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            align="end"
            sideOffset={4}
            className="z-50 min-w-52 rounded-control border border-border bg-card p-1 text-text shadow-sm"
          >
            {items.map((item) => (
              <Menu.Item
                key={item.key}
                onSelect={item.run}
                className={`flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-sm outline-none ${
                  item.danger
                    ? 'text-danger data-[highlighted]:bg-danger-soft'
                    : 'data-[highlighted]:bg-primary-soft'
                }`}
              >
                <item.icon className="size-4" aria-hidden="true" />
                {item.label}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
    );
  }

  return (
    <>
      <PageHeader
        title={t('users.title')}
        description={t('users.description')}
        actions={
          canManage ? (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" />
              {t('users.create')}
            </Button>
          ) : undefined
        }
      />
      <Notice message={notice} onDismiss={() => setNotice(undefined)} />
      <DataTable
        caption={t('users.title')}
        columns={columns}
        rows={users.data?.items}
        rowKey={(member) => member.userId}
        isLoading={users.isFetching}
        errorMessage={users.isError && !users.data ? errorMessage(users.error) : undefined}
        onRetry={() => void users.refetch()}
        empty={{
          title: t('users.empty.title'),
          description: t('users.empty.description'),
          ...(canManage
            ? {
                action: (
                  <Button onClick={() => setCreating(true)}>
                    <Plus className="size-4" aria-hidden="true" />
                    {t('users.create')}
                  </Button>
                ),
              }
            : {}),
        }}
        {...(hasActions ? { rowActions: renderActions } : {})}
        page={params.page}
        pageSize={params.pageSize}
        total={users.data?.total ?? 0}
        onPageChange={(page) => setParams((p) => ({ ...p, page }))}
        onPageSizeChange={(pageSize) => setParams((p) => ({ ...p, pageSize, page: 1 }))}
        sort={{ id: params.sort, order: params.order }}
        onSortChange={(next: { id: string; order: SortOrder }) => {
          if (isSortId(next.id)) {
            setParams((p) => ({ ...p, sort: next.id as SortId, order: next.order, page: 1 }));
          }
        }}
        search={{
          value: params.q,
          onChange: (q) => setParams((p) => ({ ...p, q, page: 1 })),
          placeholder: t('users.search'),
        }}
      />

      <CreateUserDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(result) => {
          setCreating(false);
          refresh();
          setSecret({
            title: t('users.created.title'),
            body: result.tempPassword
              ? t('users.created.body', {
                  name: result.fullName,
                  hours: result.tempPasswordExpiresInHours ?? 24,
                })
              : t('users.created.existing'),
            value: result.tempPassword,
          });
        }}
      />
      <EditRolesDialog
        member={action?.type === 'roles' ? action.member : null}
        onClose={() => setAction(null)}
        onSaved={() => {
          setAction(null);
          refresh();
          setNotice(t('users.rolesDone'));
        }}
      />
      <UserReasonDialogs
        action={action && action.type !== 'roles' ? action : null}
        onClose={() => setAction(null)}
        onDone={(result) => {
          setAction(null);
          refresh();
          if (result.kind === 'secret') setSecret(result.secret);
          else setNotice(result.message);
        }}
      />
      <SecretDialog secret={secret} onClose={() => setSecret(undefined)} />
    </>
  );
}
