import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/app-shell';
import { ResetRequestsPage } from '../features/resets/reset-requests-page';
import { RolesPage } from '../features/roles/roles-page';
import { SchoolSettingsPage } from '../features/school/school-page';
import { UsersPage } from '../features/users/users-page';
import { ChangePasswordPage } from '../pages/change-password-page';
import { ForgotPasswordPage } from '../pages/forgot-password-page';
import { HomePage } from '../pages/home-page';
import { LoginPage } from '../pages/login-page';
import { NotFoundPage } from '../pages/not-found-page';
import { PlatformHomePage } from '../pages/platform-home-page';
import { SelectSchoolPage } from '../pages/select-school-page';
import { StatusPage } from '../pages/StatusPage';
import { AuthErrorBridge } from './auth-error-bridge';
import { ErrorBoundary } from './error-boundary';
import {
  RequireCan,
  RequirePlatformAdmin,
  RequireSchool,
  RequireSession,
  SessionBoot,
} from './guards';

/**
 * المسارات. لإضافة شاشة في خطوة قادمة: أضف <Route> داخل مجموعة RequireSchool (مدرسة)
 * أو RequirePlatformAdmin (منصة)، وعنصر القائمة في config/nav.ts.
 */
export function AppRoutes() {
  return (
    <>
      <AuthErrorBridge />
      <Routes>
        <Route path="/status" element={<StatusPage />} />
        <Route element={<SessionBoot />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route element={<RequireSession />}>
            <Route path="/change-password" element={<ChangePasswordPage />} />
            <Route path="/select-school" element={<SelectSchoolPage />} />
            <Route element={<RequireSchool />}>
              <Route element={<AppShell variant="school" />}>
                <Route index element={<HomePage />} />
                <Route element={<RequireCan permission="users.read" />}>
                  <Route path="/settings/users" element={<UsersPage />} />
                </Route>
                <Route element={<RequireCan permission="roles.read" />}>
                  <Route path="/settings/roles" element={<RolesPage />} />
                </Route>
                <Route element={<RequireCan permission="users.reset_password" />}>
                  <Route path="/settings/reset-requests" element={<ResetRequestsPage />} />
                </Route>
                <Route element={<RequireCan permission="settings.read" />}>
                  <Route path="/settings/school" element={<SchoolSettingsPage />} />
                </Route>
              </Route>
            </Route>
            <Route element={<RequirePlatformAdmin />}>
              <Route element={<AppShell variant="platform" />}>
                <Route path="/platform" element={<PlatformHomePage />} />
              </Route>
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </ErrorBoundary>
  );
}
