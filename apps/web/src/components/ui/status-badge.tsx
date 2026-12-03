import { cva } from 'class-variance-authority';
import { t, type MessageKey } from '../../i18n/t';

export type Status =
  'paid' | 'partial' | 'overdue' | 'cancelled' | 'active' | 'archived' | 'disabled';

const badge = cva('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', {
  variants: {
    tone: {
      success: 'bg-success-soft text-success',
      warning: 'bg-warning-soft text-warning',
      danger: 'bg-danger-soft text-danger',
      neutral: 'bg-background text-muted border border-border',
    },
  },
});

const TONES: Record<Status, 'success' | 'warning' | 'danger' | 'neutral'> = {
  paid: 'success',
  partial: 'warning',
  overdue: 'danger',
  cancelled: 'danger',
  active: 'success',
  archived: 'neutral',
  disabled: 'neutral',
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={badge({ tone: TONES[status] })}>
      {t(`common.status.${status}` satisfies MessageKey)}
    </span>
  );
}
