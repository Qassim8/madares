import * as Dialog from '@radix-ui/react-dialog';
import { Menu, PanelRightClose, PanelRightOpen, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { PLATFORM_NAV, SCHOOL_NAV, visibleNavItems, type NavItem } from '../../config/nav';
import { t } from '../../i18n/t';
import { useRequiredMe } from '../../lib/auth/hooks';
import { cn } from '../../lib/utils';
import { useResetRequests } from '../../features/resets/use-reset-requests';
import { Button } from '../ui/button';
import { Header } from './header';

const COLLAPSE_KEY = 'sidebar-collapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsed(value: boolean): void {
  try {
    window.localStorage.setItem(COLLAPSE_KEY, value ? '1' : '0');
  } catch {
    // التخزين غير متاح (وضع خاص أو ممتلئ): الطي يعمل لهذه الجلسة فقط.
  }
}

function NavList({
  items,
  collapsed,
  onNavigate,
}: {
  items: readonly NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const resetRequests = useResetRequests();
  const counts: Record<NonNullable<NavItem['badge']>, number> = {
    resetRequests: resetRequests.data?.length ?? 0,
  };
  return (
    <nav aria-label={t('layout.sidebar')} className="flex flex-col gap-1 p-3">
      {items.map((item, index) => (
        <Fragment key={item.id}>
          {item.section && items[index - 1]?.section !== item.section && (
            <p
              className={cn(
                'px-3 pb-1 pt-3 text-xs font-semibold text-muted',
                collapsed && 'sr-only',
              )}
            >
              {t('layout.nav.settings')}
            </p>
          )}
          <NavLink
            to={item.to}
            end={item.end ?? false}
            onClick={onNavigate}
            title={collapsed ? t(item.labelKey) : undefined}
            className={({ isActive }) =>
              cn(
                'flex h-10 items-center gap-3 rounded-control px-3 text-sm font-medium',
                isActive ? 'bg-primary-soft text-primary' : 'text-text hover:bg-background',
                collapsed && 'justify-center px-0',
              )
            }
          >
            <item.icon className="size-5 shrink-0" aria-hidden="true" />
            <span className={cn('flex-1', collapsed && 'sr-only')}>{t(item.labelKey)}</span>
            {item.badge && counts[item.badge] > 0 && (
              <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-xs font-semibold text-primary-foreground">
                {counts[item.badge]}
                <span className="sr-only"> {t('layout.nav.openRequests')}</span>
              </span>
            )}
          </NavLink>
        </Fragment>
      ))}
    </nav>
  );
}

/** الهيكل العام: قائمة جانبية (يميناً في RTL) + ترويسة + المحتوى. */
export function AppShell({ variant }: { variant: 'school' | 'platform' }) {
  const me = useRequiredMe();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const items = visibleNavItems(variant === 'platform' ? PLATFORM_NAV : SCHOOL_NAV, me);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    writeCollapsed(next);
  }

  return (
    <div className="flex min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-card focus:px-3 focus:py-2"
      >
        {t('layout.skipToContent')}
      </a>

      <aside
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 flex-col border-e border-border bg-card md:flex',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        <div className="flex h-14 items-center justify-between gap-2 border-b border-border px-3">
          <span className={cn('truncate text-sm font-bold text-primary', collapsed && 'sr-only')}>
            {t('common.appName')}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            onClick={toggleCollapsed}
            aria-label={collapsed ? t('layout.expand') : t('layout.collapse')}
            aria-expanded={!collapsed}
          >
            {collapsed ? (
              <PanelRightOpen className="size-4" aria-hidden="true" />
            ) : (
              <PanelRightClose className="size-4" aria-hidden="true" />
            )}
          </Button>
        </div>
        <NavList items={items} collapsed={collapsed} />
      </aside>

      <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay fixed inset-0 z-40 bg-overlay md:hidden" />
          <Dialog.Content
            dir="rtl"
            aria-describedby={undefined}
            className="drawer-content fixed inset-y-0 start-0 z-50 flex w-72 max-w-[85vw] flex-col bg-card text-text md:hidden"
          >
            <div className="flex h-14 items-center justify-between border-b border-border px-3">
              <Dialog.Title className="text-sm font-bold text-primary">
                {t('common.appName')}
              </Dialog.Title>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label={t('layout.closeMenu')}>
                  <X className="size-5" aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
            <NavList items={items} collapsed={false} onNavigate={() => setDrawerOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          variant={variant}
          menuButton={
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setDrawerOpen(true)}
              aria-label={t('layout.openMenu')}
            >
              <Menu className="size-5" aria-hidden="true" />
            </Button>
          }
        />
        <main id="main" className="flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
