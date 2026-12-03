import { CheckCircle2, X } from 'lucide-react';
import { t } from '../../i18n/t';

export interface NoticeProps {
  message: string | undefined;
  onDismiss: () => void;
}

/** إشعار نجاح عابر داخل الصفحة (role=status). لا يحمل أي بيانات حساسة. */
export function Notice({ message, onDismiss }: NoticeProps) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="mb-4 flex items-center gap-2 rounded-control border border-success bg-success-soft px-3 py-2 text-sm text-success"
    >
      <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex-1">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('common.close')}
        className="rounded-control p-1 hover:bg-card"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
