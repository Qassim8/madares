import { Building2 } from 'lucide-react';
import { Card } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { t } from '../i18n/t';
import { useRequiredMe } from '../lib/auth/hooks';

/** صفحة مؤقتة. لوحة المنصة الحقيقية في الخطوة 04p. */
export function PlatformHomePage() {
  const me = useRequiredMe();
  return (
    <>
      <PageHeader
        title={t('layout.platform.title')}
        description={t('layout.platform.welcome', { name: me.user.fullName })}
      />
      <Card className="flex items-start gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-platform-soft text-platform">
          <Building2 className="size-5" aria-hidden="true" />
        </span>
        <p className="text-sm text-muted">{t('layout.platform.body')}</p>
      </Card>
    </>
  );
}
