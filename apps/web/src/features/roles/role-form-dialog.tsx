import { useMutation, useQuery } from '@tanstack/react-query';
import type { PermissionCatalogEntry, PermissionKey, RoleView } from '@school/shared';
import { useState } from 'react';
import { FormDialog } from '../../components/ui/form-dialog';
import { FormField } from '../../components/ui/form-field';
import { Input } from '../../components/ui/input';
import { t, type MessageKey } from '../../i18n/t';
import { errorMessage } from '../../lib/errors';
import { rolesApi } from '../../lib/settings-api';
import { cn } from '../../lib/utils';

function moduleLabel(module: string): string {
  const key = `roles.modules.${module}` as MessageKey;
  const label = t(key);
  return label === key ? module : label;
}

function groupByModule(catalog: readonly PermissionCatalogEntry[]) {
  const groups = new Map<string, PermissionCatalogEntry[]>();
  for (const entry of catalog) {
    const module = entry.key.split('.')[0] ?? entry.key;
    groups.set(module, [...(groups.get(module) ?? []), entry]);
  }
  return [...groups.entries()];
}

export interface RoleFormDialogProps {
  /** null = إنشاء. */
  role: RoleView | null;
  mode: 'create' | 'edit' | 'view';
  onClose: () => void;
  onSaved: () => void;
}

/** نموذج الدور: الاسم والوصف ومصفوفة الصلاحيات من كتالوج الخادم بأوصافها. */
export function RoleFormDialog({ role, mode, onClose, onSaved }: RoleFormDialogProps) {
  const readOnly = mode === 'view';
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [selected, setSelected] = useState<ReadonlySet<PermissionKey>>(
    () => new Set(role?.permissions ?? []),
  );
  const [touched, setTouched] = useState(false);

  const catalog = useQuery({
    queryKey: ['permissions'],
    queryFn: ({ signal }) => rolesApi.permissions(signal),
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        description: description.trim(),
        permissions: [...selected],
      };
      return role ? rolesApi.update(role.id, body) : rolesApi.create(body);
    },
    onSuccess: onSaved,
  });
  const nameError = name.trim() === '' ? t('common.required') : undefined;

  function toggle(key: PermissionKey) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(
        mode === 'create'
          ? 'roles.form.createTitle'
          : mode === 'edit'
            ? 'roles.form.editTitle'
            : 'roles.form.viewTitle',
      )}
      description={role?.isSystem ? t('roles.form.systemNote') : undefined}
      submitLabel={t('roles.form.submit')}
      readOnly={readOnly}
      onSubmit={() => {
        setTouched(true);
        if (!nameError) save.mutate();
      }}
      loading={save.isPending}
      error={
        save.error
          ? errorMessage(save.error)
          : catalog.isError
            ? errorMessage(catalog.error)
            : undefined
      }
    >
      <FormField label={t('roles.form.name')} error={touched ? nameError : undefined}>
        {(control) => (
          <Input
            {...control}
            value={name}
            maxLength={100}
            readOnly={readOnly}
            invalid={touched && !!nameError}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </FormField>
      <FormField label={t('roles.form.description')}>
        {(control) => (
          <Input
            {...control}
            value={description}
            maxLength={500}
            readOnly={readOnly}
            onChange={(event) => setDescription(event.target.value)}
          />
        )}
      </FormField>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{t('roles.form.permissions')}</span>
          <span className="text-xs text-muted">
            {t('roles.form.selectedCount', { count: selected.size })}
          </span>
        </div>
        {catalog.data &&
          groupByModule(catalog.data).map(([module, entries]) => (
            <fieldset key={module} className="flex flex-col gap-1.5">
              <legend className="mb-1 text-xs font-semibold text-muted">
                {moduleLabel(module)}
              </legend>
              {entries.map((entry) => (
                <label
                  key={entry.key}
                  className={cn(
                    'flex items-start gap-2 rounded-control border border-border p-2.5 text-sm',
                    readOnly ? 'cursor-default' : 'cursor-pointer',
                    selected.has(entry.key) && 'border-primary bg-primary-soft',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={selected.has(entry.key)}
                    disabled={readOnly}
                    onChange={() => toggle(entry.key)}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span className="min-w-0">
                    <span dir="ltr" className="block text-start font-mono text-xs">
                      {entry.key}
                    </span>
                    <span className="block text-sm">{entry.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
      </div>
    </FormDialog>
  );
}
