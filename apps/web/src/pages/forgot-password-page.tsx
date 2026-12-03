import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from '../components/layout/auth-layout';
import { Button } from '../components/ui/button';
import { FormField } from '../components/ui/form-field';
import { Input } from '../components/ui/input';
import { t } from '../i18n/t';
import { authApi } from '../lib/auth-api';
import { errorMessage } from '../lib/errors';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const request = useMutation({ mutationFn: () => authApi.requestPasswordReset(email) });

  function submit(event: FormEvent) {
    event.preventDefault();
    request.mutate();
  }

  return (
    <AuthLayout title={t('auth.forgot.title')} subtitle={t('auth.forgot.subtitle')}>
      {request.isSuccess ? (
        // الرسالة نفسها دائماً: لا شيء يكشف إن كان البريد مسجلاً.
        <p role="status" className="rounded-control bg-primary-soft p-3 text-sm text-primary">
          {t('auth.forgot.accepted')}
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {request.isError && (
            <p role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">
              {errorMessage(request.error)}
            </p>
          )}
          <FormField label={t('auth.forgot.email')}>
            {(control) => (
              <Input
                {...control}
                type="email"
                dir="ltr"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="text-start"
              />
            )}
          </FormField>
          <Button type="submit" size="lg" loading={request.isPending} disabled={!email}>
            {t('auth.forgot.submit')}
          </Button>
        </form>
      )}
      <Link to="/login" className="mt-4 block text-center text-sm font-medium text-primary">
        {t('auth.forgot.backToLogin')}
      </Link>
    </AuthLayout>
  );
}
