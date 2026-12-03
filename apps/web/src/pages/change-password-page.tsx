import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PasswordPolicyViolation } from '@school/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/layout/auth-layout';
import { PasswordRules } from '../components/password-rules';
import { Button } from '../components/ui/button';
import { FormField } from '../components/ui/form-field';
import { Input } from '../components/ui/input';
import { t } from '../i18n/t';
import { ApiError } from '../lib/api';
import { authApi } from '../lib/auth-api';
import { useRequiredMe } from '../lib/auth/hooks';
import { violationsOf } from '../lib/auth/password-rules';
import { ME_KEY } from '../lib/auth/session';
import { errorMessage } from '../lib/errors';
import { PASSWORD_RULES } from '../lib/auth/password-rules';

/** أسباب رفض الخادم المعروفة فقط (details.reasons)؛ غيرها يُتجاهل. */
function serverReasons(error: unknown): PasswordPolicyViolation[] {
  if (!(error instanceof ApiError) || error.code !== 'WEAK_PASSWORD') return [];
  const details = error.details as { reasons?: unknown } | undefined;
  if (!Array.isArray(details?.reasons)) return [];
  return details.reasons.filter((r): r is PasswordPolicyViolation =>
    PASSWORD_RULES.includes(r as PasswordPolicyViolation),
  );
}

export function ChangePasswordPage() {
  const me = useRequiredMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const change = useMutation({
    mutationFn: () => authApi.changePassword(current, next),
    onSuccess: (updated) => {
      queryClient.setQueryData(ME_KEY, updated);
      void navigate('/', { replace: true });
    },
  });

  const forced = me.mustChangePassword;
  const mismatch = confirm !== '' && confirm !== next;
  const policyOk =
    violationsOf(next, { email: me.user.email, currentPassword: current }).length === 0;
  const reasons = serverReasons(change.error);

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (!policyOk || next !== confirm || current === '') return;
    change.mutate();
  }

  return (
    <AuthLayout
      title={t('auth.changePassword.title')}
      subtitle={
        forced ? t('auth.changePassword.forcedSubtitle') : t('auth.changePassword.subtitle')
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {change.isError && (
          <div role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">
            <p>{errorMessage(change.error)}</p>
            {reasons.length > 0 && (
              <ul className="mt-2 list-disc ps-5">
                {reasons.map((reason) => (
                  <li key={reason}>{t(`auth.rules.${reason}`)}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <FormField
          label={t('auth.changePassword.current')}
          error={submitted && current === '' ? t('common.required') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              className="text-start"
            />
          )}
        </FormField>
        <FormField label={t('auth.changePassword.next')}>
          {(control) => (
            <Input
              {...control}
              type="password"
              dir="ltr"
              autoComplete="new-password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
              className="text-start"
            />
          )}
        </FormField>
        <PasswordRules
          password={next}
          context={{ email: me.user.email, currentPassword: current }}
        />
        <FormField
          label={t('auth.changePassword.confirm')}
          error={mismatch ? t('auth.changePassword.mismatch') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              type="password"
              dir="ltr"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              className="text-start"
            />
          )}
        </FormField>
        <Button type="submit" size="lg" loading={change.isPending}>
          {t('auth.changePassword.submit')}
        </Button>
        {!forced && (
          <Link to="/" className="text-center text-sm font-medium text-primary">
            {t('common.back')}
          </Link>
        )}
      </form>
    </AuthLayout>
  );
}
