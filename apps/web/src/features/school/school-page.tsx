import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SchoolHoliday } from '@school/shared';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Card, CardTitle } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { DataTable, type DataTableColumn } from '../../components/ui/data-table';
import { ErrorState } from '../../components/ui/error-state';
import { Notice } from '../../components/ui/notice';
import { PageHeader } from '../../components/ui/page-header';
import { Skeleton } from '../../components/ui/skeleton';
import { t, type MessageKey } from '../../i18n/t';
import { useRequiredMe } from '../../lib/auth/hooks';
import { can } from '../../lib/auth/session';
import { errorMessage } from '../../lib/errors';
import { formatDate } from '../../lib/format';
import { schoolApi } from '../../lib/settings-api';
import { cn } from '../../lib/utils';
import { HolidayFormDialog } from './holiday-form-dialog';

/** من الأحد إلى السبت (ترقيم ISO: الأحد 7). */
const WEEK_ORDER = [7, 1, 2, 3, 4, 5, 6] as const;

function WorkDaysCard({
  workDays,
  canManage,
  notice,
  onNotice,
}: {
  workDays: number[];
  canManage: boolean;
  /** الإشعار في الصفحة الأم: البطاقة تُعاد تهيئتها بعد الحفظ (key) فلا يصح أن يعيش فيها. */
  notice: string | undefined;
  onNotice: (message: string | undefined) => void;
}) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set(workDays));
  const save = useMutation({
    mutationFn: () => schoolApi.setWorkDays([...selected].sort((a, b) => a - b)),
    onSuccess: (settings) => {
      queryClient.setQueryData(['school'], settings);
      onNotice(t('school.workDays.saved'));
    },
  });
  const empty = selected.size === 0;

  return (
    <Card className="flex flex-col gap-3">
      <div>
        <CardTitle>{t('school.workDays.title')}</CardTitle>
        <p className="mt-1 text-sm text-muted">{t('school.workDays.description')}</p>
      </div>
      <Notice message={notice} onDismiss={() => onNotice(undefined)} />
      <fieldset className="flex flex-wrap gap-2" disabled={!canManage}>
        <legend className="sr-only">{t('school.workDays.title')}</legend>
        {WEEK_ORDER.map((day) => (
          <label
            key={day}
            className={cn(
              'flex h-10 items-center gap-2 rounded-control border border-border px-3 text-sm',
              canManage ? 'cursor-pointer' : 'cursor-default opacity-80',
              selected.has(day) && 'border-primary bg-primary-soft font-medium text-primary',
            )}
          >
            <input
              type="checkbox"
              checked={selected.has(day)}
              onChange={() =>
                setSelected((current) => {
                  const next = new Set(current);
                  if (next.has(day)) next.delete(day);
                  else next.add(day);
                  return next;
                })
              }
              className="size-4 accent-primary"
            />
            {t(`school.workDays.days.${String(day)}` as MessageKey)}
          </label>
        ))}
      </fieldset>
      {empty && (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('school.workDays.atLeastOne')}
        </p>
      )}
      {save.error && (
        <p role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">
          {errorMessage(save.error)}
        </p>
      )}
      {canManage && (
        <div>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={empty}>
            {t('school.workDays.save')}
          </Button>
        </div>
      )}
    </Card>
  );
}

function HolidaysCard({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const holidays = useQuery({
    queryKey: ['school', 'holidays'],
    queryFn: ({ signal }) => schoolApi.holidays(signal),
  });
  const [form, setForm] = useState<{ holiday: SchoolHoliday | null }>();
  const [deleting, setDeleting] = useState<SchoolHoliday | null>(null);
  const [notice, setNotice] = useState<string>();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['school', 'holidays'] });
  const remove = useMutation({
    mutationFn: (id: string) => schoolApi.removeHoliday(id),
    onSuccess: () => {
      setDeleting(null);
      setNotice(t('school.holidays.deleted'));
      refresh();
    },
  });

  const columns: DataTableColumn<SchoolHoliday>[] = [
    { id: 'name', header: t('school.holidays.columns.name'), primary: true, cell: (h) => h.name },
    {
      id: 'from',
      header: t('school.holidays.columns.from'),
      cell: (h) => formatDate(h.startsOn),
    },
    { id: 'to', header: t('school.holidays.columns.to'), cell: (h) => formatDate(h.endsOn) },
  ];

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t('school.holidays.title')}</CardTitle>
        {canManage && (
          <Button size="sm" onClick={() => setForm({ holiday: null })}>
            <Plus className="size-4" aria-hidden="true" />
            {t('school.holidays.add')}
          </Button>
        )}
      </div>
      <Notice message={notice} onDismiss={() => setNotice(undefined)} />
      <DataTable
        caption={t('school.holidays.title')}
        columns={columns}
        rows={holidays.data}
        rowKey={(h) => h.id}
        isLoading={holidays.isFetching}
        errorMessage={holidays.isError && !holidays.data ? errorMessage(holidays.error) : undefined}
        onRetry={() => void holidays.refetch()}
        empty={{
          title: t('school.holidays.empty.title'),
          description: t('school.holidays.empty.description'),
        }}
        hidePagination
        {...(canManage
          ? {
              rowActions: (holiday: SchoolHoliday) => (
                <span className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`${t('school.holidays.actions.edit')} ${holiday.name}`}
                    onClick={() => setForm({ holiday })}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                    {t('school.holidays.actions.edit')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger"
                    aria-label={`${t('school.holidays.actions.delete')} ${holiday.name}`}
                    onClick={() => {
                      remove.reset();
                      setDeleting(holiday);
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    {t('school.holidays.actions.delete')}
                  </Button>
                </span>
              ),
            }
          : {})}
      />
      {form && (
        <HolidayFormDialog
          key={form.holiday?.id ?? 'new'}
          holiday={form.holiday}
          onClose={() => setForm(undefined)}
          onSaved={() => {
            setForm(undefined);
            setNotice(t('school.holidays.saved'));
            refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t('school.holidays.delete.title', { name: deleting?.name ?? '' })}
        description={t('school.holidays.delete.description')}
        confirmLabel={t('school.holidays.delete.confirm')}
        destructive
        loading={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : undefined}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </Card>
  );
}

/**
 * الإعدادات ← المدرسة (ORG-001 قراءة، ORG-010 للمدرسة): الاسم والمنطقة الزمنية قراءة فقط (التعديل عبر
 * إدارة المنصة)، وأيام الدوام والعطلات. لا تُحسب بها أي شاشة بعد (الحضور في الخطوة 11).
 */
export function SchoolSettingsPage() {
  const me = useRequiredMe();
  const canManage = can(me, 'settings.manage');
  const school = useQuery({ queryKey: ['school'], queryFn: ({ signal }) => schoolApi.get(signal) });
  const [workDaysNotice, setWorkDaysNotice] = useState<string>();

  return (
    <>
      <PageHeader title={t('school.title')} description={t('school.description')} />
      {school.isPending ? (
        <div role="status" aria-label={t('common.loading')} className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : school.isError ? (
        <ErrorState
          message={errorMessage(school.error)}
          onRetry={() => void school.refetch()}
          retrying={school.isFetching}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <CardTitle>{t('school.info.title')}</CardTitle>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted">{t('school.info.name')}</dt>
                <dd className="font-medium">{school.data.name}</dd>
              </div>
              <div>
                <dt className="text-muted">{t('school.info.timezone')}</dt>
                <dd dir="ltr" className="text-start font-medium">
                  {school.data.defaultTimezone}
                </dd>
              </div>
            </dl>
            <p className="text-xs text-muted">{t('school.info.note')}</p>
          </Card>
          {/* key: إعادة التهيئة من الخادم بعد الحفظ أو تبديل المدرسة. */}
          <WorkDaysCard
            key={school.data.workDays.join(',')}
            workDays={school.data.workDays}
            canManage={canManage}
            notice={workDaysNotice}
            onNotice={setWorkDaysNotice}
          />
          <HolidaysCard canManage={canManage} />
        </div>
      )}
    </>
  );
}
