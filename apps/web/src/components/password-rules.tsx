import { Check, Circle } from 'lucide-react';
import { t } from '../i18n/t';
import { passwordRuleStates, type PasswordRuleContext } from '../lib/auth/password-rules';
import { cn } from '../lib/utils';

/** شروط كلمة المرور قائمةً تتحقق أمام المستخدم أثناء الكتابة. الخادم هو المرجع النهائي. */
export function PasswordRules({
  password,
  context,
}: {
  password: string;
  context: PasswordRuleContext;
}) {
  const states = passwordRuleStates(password, context);
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted">{t('auth.changePassword.rulesTitle')}</p>
      <ul aria-live="polite" className="flex flex-col gap-1">
        {states.map(({ rule, ok }) => (
          <li
            key={rule}
            data-rule={rule}
            data-ok={ok}
            className={cn('flex items-center gap-2 text-xs', ok ? 'text-success' : 'text-muted')}
          >
            {ok ? (
              <Check className="size-3.5" aria-hidden="true" />
            ) : (
              <Circle className="size-3.5" aria-hidden="true" />
            )}
            <span>{t(`auth.rules.${rule}`)}</span>
            <span className="sr-only">{ok ? '✓' : '✗'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
