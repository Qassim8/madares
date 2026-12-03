import { ShieldOff } from 'lucide-react';
import { EmptyState } from '../components/ui/empty-state';
import { t } from '../i18n/t';

/** صفحة بلا صلاحية (رابط مباشر). الإخفاء للتسهيل؛ الخادم يرفض الطلبات بـ 403 على أي حال. */
export function ForbiddenPage() {
  return (
    <EmptyState
      icon={ShieldOff}
      title={t('layout.forbidden.title')}
      description={t('layout.forbidden.description')}
    />
  );
}
