import { SearchX } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { t } from '../i18n/t';

export function NotFoundPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <EmptyState
        icon={SearchX}
        title={t('common.notFound.title')}
        description={t('common.notFound.description')}
        action={
          <Button asChild>
            <Link to="/">{t('common.notFound.action')}</Link>
          </Button>
        }
      />
    </main>
  );
}
