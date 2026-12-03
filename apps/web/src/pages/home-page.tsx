import { Sparkles } from 'lucide-react';
import { PageHeader } from '../components/ui/page-header';
import { Card, CardTitle } from '../components/ui/card';
import { t } from '../i18n/t';
import { useRequiredMe } from '../lib/auth/hooks';

/** صفحة ترحيب مؤقتة. لوحة التحكم الحقيقية في الخطوة 13. */
export function HomePage() {
  const me = useRequiredMe();
  const school = me.schools.find((s) => s.id === me.selectedSchoolId);
  return (
    <>
      <PageHeader
        title={t('layout.home.welcome', { name: me.user.fullName })}
        description={school ? t('layout.home.inSchool', { school: school.name }) : undefined}
      />
      <Card className="flex items-start gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-tint-1 text-primary">
          <Sparkles className="size-5" aria-hidden="true" />
        </span>
        <div>
          <CardTitle>{t('layout.home.cardTitle')}</CardTitle>
          <p className="mt-1 text-sm text-muted">{t('layout.home.cardBody')}</p>
        </div>
      </Card>
    </>
  );
}
