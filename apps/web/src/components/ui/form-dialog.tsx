import * as Dialog from '@radix-ui/react-dialog';
import type { FormEvent, ReactNode } from 'react';
import { t } from '../../i18n/t';
import { Button } from './button';

export interface FormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  submitLabel: string;
  onSubmit: () => void;
  loading?: boolean;
  /** رسالة خطأ جاهزة (مترجمة). تبقى النافذة مفتوحة لإعادة المحاولة. */
  error?: string | undefined;
  /** نافذة عرض فقط: زر إغلاق بلا إرسال. */
  readOnly?: boolean;
  children: ReactNode;
}

/** نافذة نموذج: عنوان وحقول وخطأ وإرسال. المحتوى الطويل يتمرر داخلها (الهاتف). */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  onSubmit,
  loading = false,
  error,
  readOnly = false,
  children,
}: FormDialogProps) {
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay" />
        <Dialog.Content
          dir="rtl"
          className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-h-[90vh] max-w-lg -translate-y-1/2 flex-col rounded-card border border-border bg-card text-text"
        >
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
            <div className="flex flex-col gap-1 p-5 pb-3">
              <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
              {description ? (
                <Dialog.Description className="text-sm text-muted">
                  {description}
                </Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{title}</Dialog.Description>
              )}
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-2">
              {children}
              {error && (
                <p role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">
                  {error}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 p-5 pt-3">
              <Dialog.Close asChild>
                <Button variant="secondary">
                  {readOnly ? t('common.close') : t('common.cancel')}
                </Button>
              </Dialog.Close>
              {!readOnly && (
                <Button type="submit" loading={loading}>
                  {submitLabel}
                </Button>
              )}
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
