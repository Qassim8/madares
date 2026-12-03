import { SchoolIcon } from 'lucide-react';
import { AuthLayout } from '../components/layout/auth-layout';
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { t } from '../i18n/t';
import { useLogout } from '../lib/auth/hooks';

/** لا مدرسة نشطة وليس مدير منصة. */
export function NoSchoolPage() {
  const logout = useLogout();
  return (
    <AuthLayout title={t('auth.noSchool.title')}>
      <EmptyState
        icon={SchoolIcon}
        title={t('auth.noSchool.title')}
        description={t('auth.noSchool.description')}
        action={
          <Button variant="secondary" onClick={() => logout.mutate()} loading={logout.isPending}>
            {t('layout.header.logout')}
          </Button>
        }
      />
    </AuthLayout>
  );
}
