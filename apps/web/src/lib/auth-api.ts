import type { AuthMeResponse, PasswordResetRequestAccepted } from '@school/shared';
import { apiRequest } from './api';

/** نقاط /api/auth/* (STEP-02a). كلها تمر بعميل fetch الواحد. */
export const authApi = {
  me: (signal?: AbortSignal) => apiRequest<AuthMeResponse>('/auth/me', signal ? { signal } : {}),
  login: (email: string, password: string) =>
    apiRequest<AuthMeResponse>('/auth/login', { method: 'POST', body: { email, password } }),
  logout: () => apiRequest<void>('/auth/logout', { method: 'POST' }),
  selectSchool: (schoolId: string) =>
    apiRequest<AuthMeResponse>('/auth/select-school', { method: 'POST', body: { schoolId } }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<AuthMeResponse>('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),
  requestPasswordReset: (email: string) =>
    apiRequest<PasswordResetRequestAccepted>('/auth/password-reset-requests', {
      method: 'POST',
      body: { email },
    }),
};
