import * as Dialog from '@radix-ui/react-dialog';
import { t } from '../../i18n/t';
import { Button } from './button';
import { OneTimeSecret } from './one-time-secret';

export interface SecretDialogProps {
  /** undefined = مغلقة. القيمة تعيش في حالة الصفحة وحدها وتُمسح بالإغلاق. */
  secret: { title: string; body: string; value: string | null } | undefined;
  onClose: () => void;
}

/**
 * يعرض كلمة مؤقتة مرة واحدة (OneTimeSecret) أو ملاحظة بلا كلمة (value = null). عند الإغلاق يستدعي
 * onClose فتمسح الصفحة القيمة من حالتها، فلا تبقى في الذاكرة ولا تُخزَّن في أي cache.
 */
export function SecretDialog({ secret, onClose }: SecretDialogProps) {
  return (
    <Dialog.Root open={secret !== undefined} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay" />
        <Dialog.Content
          dir="rtl"
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-w-md -translate-y-1/2 flex-col gap-4 rounded-card border border-border bg-card p-5 text-text"
        >
          <Dialog.Title className="text-base font-semibold">{secret?.title}</Dialog.Title>
          <Dialog.Description className="text-sm text-muted">{secret?.body}</Dialog.Description>
          {secret?.value && <OneTimeSecret secret={secret.value} />}
          <div className="flex justify-end">
            <Dialog.Close asChild>
              <Button>{t('users.created.done')}</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
