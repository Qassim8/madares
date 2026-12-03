import { ArrowLeftRight, Building2, GitBranch } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../i18n/t';
import { useRequiredMe } from '../../lib/auth/hooks';
import { cn } from '../../lib/utils';
import { SchoolSwitcher } from './school-switcher';
import { UserMenu } from './user-menu';

export interface HeaderProps {
  variant: 'school' | 'platform';
  menuButton: ReactNode;
}

export function Header({ variant, menuButton }: HeaderProps) {
  const me = useRequiredMe();
  const platform = variant === 'platform';
  const school = me.schools.find((s) => s.id === me.selectedSchoolId);
  const canSwitchContext = me.user.isPlatformAdmin && (platform ? me.schools.length > 0 : true);

  return (
    <header
      className={cn(
        'sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 md:px-6',
        platform
          ? 'border-platform bg-platform text-platform-foreground'
          : 'border-border bg-card text-text',
      )}
    >
      {menuButton}

      {platform ? (
        <span className="flex items-center gap-2 text-sm font-bold">
          <Building2 className="size-4" aria-hidden="true" />
          {t('layout.header.platformBadge')}
        </span>
      ) : (
        <>
          <span className="truncate text-sm font-bold" title={school?.name}>
            {school?.name}
          </span>
          <SchoolSwitcher />
          {/* مكان محجوز لمحدد الفرع (الخطوة 04): معطّل الآن، دون منطق. */}
          <span
            aria-disabled="true"
            title={t('layout.header.branchSoon')}
            className="hidden items-center gap-1.5 rounded-control border border-dashed border-border px-2.5 py-1 text-xs text-muted sm:flex"
          >
            <GitBranch className="size-3.5" aria-hidden="true" />
            {t('layout.header.allBranches')}
          </span>
        </>
      )}

      <div className="ms-auto flex items-center gap-2">
        {canSwitchContext && (
          <Link
            to={platform ? '/select-school' : '/platform'}
            className={cn(
              'flex h-9 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium',
              platform ? 'bg-white/15 hover:bg-white/25' : 'bg-platform-soft text-platform',
            )}
          >
            <ArrowLeftRight className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">
              {platform ? t('layout.header.goSchool') : t('layout.header.goPlatform')}
            </span>
          </Link>
        )}
        <UserMenu inverted={platform} />
      </div>
    </header>
  );
}
