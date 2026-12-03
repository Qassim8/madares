import * as Dialog from '@radix-ui/react-dialog';
import { useState, type FormEvent } from 'react';
import { t } from '../../i18n/t';
import { Button } from './button';
import { FormField } from './form-field';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  /** إجراء حساس: زر أحمر. */
  destructive?: boolean;
  /** السبب إلزامي (الإلغاء المالي والتعطيل): لا يُؤكَّد دونه. */
  requireReason?: boolean;
  loading?: boolean;
  /** رسالة خطأ جاهزة (مترجمة) من فشل التنفيذ: تبقى النافذة مفتوحة لإعادة المحاولة. */
  error?: string | undefined;
  onConfirm: (reason: string | undefined) => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  requireReason = false,
  loading = false,
  error,
  onConfirm,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const reasonMissing = requireReason && reason.trim() === '';

  function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (reasonMissing) return;
    onConfirm(requireReason ? reason.trim() : undefined);
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setReason('');
          setTouched(false);
        }
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay" />
        <Dialog.Content
          dir="rtl"
          className="fixed inset-x-4 top-1/2 z-50 mx-auto max-w-md -translate-y-1/2 rounded-card border border-border bg-card p-5 text-text"
        >
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            {description ? (
              <Dialog.Description className="text-sm text-muted">{description}</Dialog.Description>
            ) : (
              <Dialog.Description className="sr-only">{title}</Dialog.Description>
            )}
            {requireReason && (
              <FormField
                label={t('common.reason')}
                error={touched && reasonMissing ? t('common.reasonRequired') : undefined}
              >
                {(control) => (
                  <textarea
                    {...control}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    rows={3}
                    className="w-full rounded-control border border-border bg-card p-3 text-sm text-text"
                  />
                )}
              </FormField>
            )}
            {error && (
              <p role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button variant="secondary">{t('common.cancel')}</Button>
              </Dialog.Close>
              <Button type="submit" variant={destructive ? 'danger' : 'primary'} loading={loading}>
                {confirmLabel ?? t('common.confirm')}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
