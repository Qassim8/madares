import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { t } from '../../i18n/t';
import { useRequiredMe, useSelectSchool } from '../../lib/auth/hooks';
import { cn } from '../../lib/utils';

/** يظهر فقط إن كان المستخدم عضواً في أكثر من مدرسة. التبديل يمسح الـ cache (انظر resetSession). */
export function SchoolSwitcher() {
  const me = useRequiredMe();
  const navigate = useNavigate();
  const select = useSelectSchool();
  if (me.schools.length < 2) return null;

  return (
    <Menu.Root dir="rtl">
      <Menu.Trigger
        aria-label={t('layout.header.switchSchool')}
        className="flex h-9 items-center gap-1 rounded-control px-2 text-xs font-medium text-muted hover:bg-background"
      >
        {t('layout.header.switchSchool')}
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="start"
          sideOffset={6}
          className="z-50 min-w-48 rounded-control border border-border bg-card p-1 text-text shadow-sm"
        >
          {me.schools.map((school) => (
            <Menu.Item
              key={school.id}
              disabled={select.isPending}
              onSelect={() => {
                if (school.id === me.selectedSchoolId) return;
                select.mutate(school.id, { onSuccess: () => void navigate('/') });
              }}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-3 rounded-control px-3 py-2 text-sm outline-none data-[highlighted]:bg-primary-soft',
                school.id === me.selectedSchoolId && 'font-semibold text-primary',
              )}
            >
              {school.name}
              {school.id === me.selectedSchoolId && <Check className="size-4" aria-hidden="true" />}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
