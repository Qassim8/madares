import * as Menu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, KeyRound, LogOut, UserCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { t } from '../../i18n/t';
import { useLogout, useRequiredMe } from '../../lib/auth/hooks';
import { cn } from '../../lib/utils';

export function UserMenu({ inverted = false }: { inverted?: boolean }) {
  const me = useRequiredMe();
  const navigate = useNavigate();
  const logout = useLogout();

  return (
    <Menu.Root dir="rtl">
      <Menu.Trigger
        aria-label={t('layout.header.userMenu')}
        className={cn(
          'flex h-9 items-center gap-2 rounded-control px-2 text-sm font-medium',
          inverted ? 'hover:bg-white/15' : 'hover:bg-background',
        )}
      >
        <UserCircle className="size-5" aria-hidden="true" />
        <span className="hidden max-w-32 truncate sm:inline">{me.user.fullName}</span>
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={6}
          className="z-50 min-w-52 rounded-control border border-border bg-card p-1 text-text shadow-sm"
        >
          <Menu.Label className="px-3 py-2">
            <span className="block text-sm font-semibold">{me.user.fullName}</span>
            <span dir="ltr" className="block text-start text-xs text-muted">
              {me.user.email}
            </span>
          </Menu.Label>
          <Menu.Separator className="my-1 h-px bg-border" />
          <Menu.Item
            onSelect={() => void navigate('/change-password')}
            className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-sm outline-none data-[highlighted]:bg-primary-soft"
          >
            <KeyRound className="size-4" aria-hidden="true" />
            {t('layout.header.changePassword')}
          </Menu.Item>
          <Menu.Item
            onSelect={() => logout.mutate()}
            className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-sm text-danger outline-none data-[highlighted]:bg-danger-soft"
          >
            <LogOut className="size-4 rtl:rotate-180" aria-hidden="true" />
            {t('layout.header.logout')}
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
