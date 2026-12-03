import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { AuthLayout } from '../components/layout/auth-layout';
import { Button } from '../components/ui/button';
import { FormField } from '../components/ui/form-field';
import { Input } from '../components/ui/input';
import { t } from '../i18n/t';
import { authApi } from '../lib/auth-api';
import { resetSession, useMe } from '../lib/auth/session';
import { safeReturnTo } from '../lib/auth/return-to';
import { errorMessage } from '../lib/errors';

export function LoginPage() {
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const me = useMe();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const login = useMutation({
    mutationFn: () => authApi.login(email, password),
    // الدخول يمسح كل ما سبق (مستخدم أو مدرسة سابقة) قبل وضع /me الجديد.
    onSuccess: (next) => resetSession(queryClient, next),
  });

  if (me.data) return <Navigate to={safeReturnTo(params.get('returnTo'))} replace />;

  function submit(event: FormEvent) {
    event.preventDefault();
    login.mutate();
  }

  return (
    <AuthLayout title={t('auth.login.title')} subtitle={t('auth.login.subtitle')}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {login.isError && (
          <p role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">
            {errorMessage(login.error)}
          </p>
        )}
        <FormField label={t('auth.login.email')}>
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
        <FormField label={t('auth.login.password')}>
          {(control) => (
            <Input
              {...control}
              type="password"
              dir="ltr"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="text-start"
            />
          )}
        </FormField>
        <Button type="submit" size="lg" loading={login.isPending} disabled={!email || !password}>
          {t('auth.login.submit')}
        </Button>
        <Link to="/forgot-password" className="text-center text-sm font-medium text-primary">
          {t('auth.login.forgot')}
        </Link>
      </form>
    </AuthLayout>
  );
}
