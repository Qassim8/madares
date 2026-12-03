import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { redirectFor } from '../lib/auth/error-redirect';
import { resetSession } from '../lib/auth/session';
import { setSessionErrorHandler } from './query-client';

/**
 * يربط المعالجة المركزية لأخطاء الجلسة بالراوتر: 401 ← الدخول (مع مسح كل الـ cache)،
 * PASSWORD_CHANGE_REQUIRED ← تغيير كلمة المرور، SCHOOL_NOT_SELECTED ← اختيار المدرسة.
 */
export function AuthErrorBridge() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const location = useLocation();
  const current = location.pathname + location.search;

  useEffect(() => {
    setSessionErrorHandler((error) => {
      const target = redirectFor(error, current);
      if (target === null) return;
      if (error instanceof ApiError && error.status === 401) resetSession(queryClient, null);
      void navigate(target, { replace: true });
    });
    return () => setSessionErrorHandler(null);
  }, [navigate, queryClient, current]);

  return null;
}
