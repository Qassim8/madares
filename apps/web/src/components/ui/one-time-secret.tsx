import { Check, Copy, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { t } from '../../i18n/t';
import { Button } from './button';

export interface OneTimeSecretProps {
  secret: string;
  label?: string;
}

/**
 * يعرض كلمة المرور المؤقتة مرة واحدة مع زر نسخ وتحذير. لا يخزنها في أي مكان:
 * تختفي بإغلاق الشاشة التي تحتويه. الاتجاه ltr لأنها حروف وأرقام ورموز.
 */
export function OneTimeSecret({ secret, label }: OneTimeSecretProps) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-card border border-warning bg-warning-soft p-4">
      <div className="flex items-start gap-2 text-sm text-warning">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>{t('common.secret.warning')}</p>
      </div>
      <div className="flex items-center gap-2">
        <code
          dir="ltr"
          aria-label={label ?? t('common.secret.label')}
          className="min-w-0 flex-1 select-all break-all rounded-control border border-border bg-card px-3 py-2 text-start font-mono text-sm text-text"
        >
          {secret}
        </code>
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )}
          {copied ? t('common.copied') : t('common.copy')}
        </Button>
      </div>
    </div>
  );
}
