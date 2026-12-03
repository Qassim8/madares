import { School } from 'lucide-react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthLayout } from '../components/layout/auth-layout';
import { ErrorState } from '../components/ui/error-state';
import { StatusBadge } from '../components/ui/status-badge';
import { t } from '../i18n/t';
import { useRequiredMe, useSelectSchool } from '../lib/auth/hooks';
import { safeReturnTo } from '../lib/auth/return-to';
import { errorMessage } from '../lib/errors';
import { cn } from '../lib/utils';
import { NoSchoolPage } from './no-school-page';

export function SelectSchoolPage() {
  const me = useRequiredMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const select = useSelectSchool();

  if (me.schools.length === 0) {
    return me.user.isPlatformAdmin ? <Navigate to="/platform" replace /> : <NoSchoolPage />;
  }

  return (
    <AuthLayout title={t('auth.selectSchool.title')} subtitle={t('auth.selectSchool.subtitle')}>
      {select.isError && <ErrorState message={errorMessage(select.error)} />}
      <ul className="flex flex-col gap-2">
        {me.schools.map((school) => (
          <li key={school.id}>
            <button
              type="button"
              disabled={select.isPending}
              onClick={() =>
                select.mutate(school.id, {
                  onSuccess: () =>
                    void navigate(safeReturnTo(params.get('returnTo')), { replace: true }),
                })
              }
              className={cn(
                'flex w-full items-center gap-3 rounded-card border border-border bg-card p-3 text-start hover:bg-primary-soft disabled:opacity-60',
                school.id === me.selectedSchoolId && 'border-primary',
              )}
            >
              <span className="flex size-10 items-center justify-center rounded-control bg-tint-1 text-primary">
                <School className="size-5" aria-hidden="true" />
              </span>
              <span className="flex-1 font-medium">{school.name}</span>
              {school.isOwner && (
                <span className="text-xs text-muted">{t('auth.selectSchool.ownerBadge')}</span>
              )}
              {school.id === me.selectedSchoolId && <StatusBadge status="active" />}
            </button>
          </li>
        ))}
      </ul>
    </AuthLayout>
  );
}
