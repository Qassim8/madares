import { useEffect, useRef } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ErrorState } from '../components/ui/error-state';
import { Skeleton } from '../components/ui/skeleton';
import { t } from '../i18n/t';
import { MeContext, useRequiredMe, useSelectSchool } from '../lib/auth/hooks';
import { loginUrl } from '../lib/auth/return-to';
import { can, useMe } from '../lib/auth/session';
import { errorMessage } from '../lib/errors';
import { NoSchoolPage } from '../pages/no-school-page';
import { ForbiddenPage } from '../pages/forbidden-page';
import { NotFoundPage } from '../pages/not-found-page';

export function FullPageLoading() {
  return (
    <div
      role="status"
      aria-label={t('common.loading')}
      className="flex min-h-screen flex-col gap-4 p-6"
    >
      <Skeleton className="h-10 w-1/3" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

/** يحمّل /me مرة واحدة قبل أي مسار: مصدر الحقيقة الوحيد لحالة المستخدم. */
export function SessionBoot() {
  const me = useMe();
  if (me.isPending) return <FullPageLoading />;
  if (me.isError) {
    return (
      <ErrorState
        message={errorMessage(me.error)}
        onRetry={() => void me.refetch()}
        retrying={me.isFetching}
      />
    );
  }
  return <Outlet />;
}

/** بلا جلسة ← الدخول مع حفظ الصفحة المطلوبة. وكلمة مؤقتة ← تغيير كلمة المرور فقط. */
export function RequireSession() {
  const { data: me } = useMe();
  const location = useLocation();
  if (!me) return <Navigate to={loginUrl(location.pathname + location.search)} replace />;
  if (me.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return (
    <MeContext.Provider value={me}>
      <Outlet />
    </MeContext.Provider>
  );
}

function AutoSelectSchool({ schoolId }: { schoolId: string }) {
  const select = useSelectSchool();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    select.mutate(schoolId);
  }, [schoolId, select]);
  if (select.isError) {
    return (
      <ErrorState
        message={errorMessage(select.error)}
        onRetry={() => select.mutate(schoolId)}
        retrying={select.isPending}
      />
    );
  }
  return <FullPageLoading />;
}

/**
 * مسارات المدرسة: مدرسة واحدة تُختار تلقائياً، وأكثر من واحدة تُرسل إلى شاشة الاختيار، ولا مدرسة
 * ← رسالة. مدير المنصة بلا مدرسة مختارة يذهب إلى صفحة المنصة.
 */
export function RequireSchool() {
  const me = useRequiredMe();
  const location = useLocation();
  if (me.selectedSchoolId) return <Outlet />;
  if (me.user.isPlatformAdmin) return <Navigate to="/platform" replace />;
  const [only, ...rest] = me.schools;
  if (only === undefined) return <NoSchoolPage />;
  if (rest.length === 0) return <AutoSelectSchool schoolId={only.id} />;
  const returnTo = encodeURIComponent(location.pathname + location.search);
  return <Navigate to={`/select-school?returnTo=${returnTo}`} replace />;
}

/** مسار المنصة لمديرها فقط. غيره يرى 404 (لا نؤكد وجوده). الخادم يفحص دائماً. */
export function RequirePlatformAdmin() {
  const me = useRequiredMe();
  return me.user.isPlatformAdmin ? <Outlet /> : <NotFoundPage />;
}

/**
 * يحجب الصفحة عمن لا يملك الصلاحية (رابط مباشر). للتسهيل فقط: كل طلب API يفحصه الخادم على أي حال.
 * بالاسم دون نطاق (مثل can).
 */
export function RequireCan({ permission }: { permission: string }) {
  const me = useRequiredMe();
  return can(me, permission) ? <Outlet /> : <ForbiddenPage />;
}
