import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { apiError, jsonResponse, makeMe, mockApi, renderApp } from '../test/render';
import { AppRoutes } from './App';

const loc = () => screen.getByTestId('location').textContent;

describe('الحارسات والتوجيه', () => {
  it('بلا جلسة (401 على /me): إلى الدخول مع حفظ الصفحة المطلوبة', async () => {
    mockApi({ 'GET /api/auth/me': () => apiError(401, 'UNAUTHORIZED') });
    renderApp(<AppRoutes />, { route: '/' });
    expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeInTheDocument();
    expect(loc()).toBe('/login');
  });

  it('401 على مسار عميق يحفظ المسار في returnTo', async () => {
    mockApi({ 'GET /api/auth/me': () => apiError(401, 'UNAUTHORIZED') });
    renderApp(<AppRoutes />, { route: '/platform?tab=1' });
    await screen.findByRole('heading', { name: 'تسجيل الدخول' });
    expect(loc()).toBe('/login?returnTo=%2Fplatform%3Ftab%3D1');
  });

  it('كلمة مؤقتة: كل مسار محمي يذهب إلى تغيير كلمة المرور', async () => {
    mockApi({
      'GET /api/auth/me': () =>
        jsonResponse(makeMe({ mustChangePassword: true, selectedSchoolId: null })),
    });
    renderApp(<AppRoutes />, { route: '/' });
    expect(await screen.findByRole('heading', { name: 'تغيير كلمة المرور' })).toBeInTheDocument();
    expect(screen.getByText('يجب تغيير كلمة المرور المؤقتة قبل المتابعة.')).toBeInTheDocument();
    expect(loc()).toBe('/change-password');
    // إجباري: لا رابط رجوع.
    expect(screen.queryByRole('link', { name: 'رجوع' })).toBeNull();
  });

  it('مدرسة واحدة غير مختارة: تُختار تلقائياً ثم تظهر الرئيسية', async () => {
    let selected = false;
    const calls = mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe({ selectedSchoolId: null })),
      'POST /api/auth/select-school': () => {
        selected = true;
        return jsonResponse(makeMe({ selectedSchoolId: 's1' }));
      },
    });
    renderApp(<AppRoutes />, { route: '/' });
    expect(await screen.findByText('مرحباً مستخدم اختبار')).toBeInTheDocument();
    expect(selected).toBe(true);
    expect(calls.filter((c) => c.path.endsWith('select-school'))).toHaveLength(1);
    const body = calls.find((c) => c.method === 'POST')?.init?.body;
    expect(JSON.parse(typeof body === 'string' ? body : '')).toEqual({ schoolId: 's1' });
  });

  it('أكثر من مدرسة: شاشة الاختيار، والاختيار يعيد إلى الصفحة المطلوبة', async () => {
    const two = [
      { id: 's1', name: 'مدرسة الأمل', isOwner: false },
      { id: 's2', name: 'مدرسة النور', isOwner: true },
    ];
    mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe({ schools: two, selectedSchoolId: null })),
      'POST /api/auth/select-school': () =>
        jsonResponse(makeMe({ schools: two, selectedSchoolId: 's2' })),
    });
    renderApp(<AppRoutes />, { route: '/' });
    expect(await screen.findByRole('heading', { name: 'اختر المدرسة' })).toBeInTheDocument();
    expect(loc()).toBe('/select-school?returnTo=%2F');
    await userEvent.click(screen.getByRole('button', { name: /مدرسة النور/ }));
    expect(await screen.findByText('أنت في مدرسة مدرسة النور')).toBeInTheDocument();
    expect(loc()).toBe('/');
  });

  it('لا مدارس وليس مدير منصة: "لا توجد مدرسة نشطة مرتبطة بحسابك"', async () => {
    mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe({ schools: [], selectedSchoolId: null })),
    });
    renderApp(<AppRoutes />, { route: '/' });
    expect(
      await screen.findByText('لا توجد مدرسة نشطة مرتبطة بحسابك. تواصل مع مسؤول المدرسة.'),
    ).toBeInTheDocument();
  });

  it('مدير منصة: يذهب إلى صفحة المنصة بترويسة المنصة، ومن يملك مدرسة يبدّل بينهما', async () => {
    mockApi({
      'GET /api/auth/me': () =>
        jsonResponse(
          makeMe({
            user: {
              id: 'p',
              email: 'p@example.test',
              fullName: 'مدير المنصة',
              isPlatformAdmin: true,
            },
            selectedSchoolId: null,
          }),
        ),
    });
    renderApp(<AppRoutes />, { route: '/' });
    expect(await screen.findByText('لوحة المنصة تُبنى في الخطوة 04p.')).toBeInTheDocument();
    expect(loc()).toBe('/platform');
    expect(screen.getByRole('banner')).toHaveClass('bg-platform');
    expect(screen.getByRole('link', { name: /الانتقال إلى المدرسة/ })).toHaveAttribute(
      'href',
      '/select-school',
    );
  });

  it('غير مدير منصة على /platform: 404', async () => {
    mockApi({ 'GET /api/auth/me': () => jsonResponse(makeMe()) });
    renderApp(<AppRoutes />, { route: '/platform' });
    expect(await screen.findByText('الصفحة غير موجودة')).toBeInTheDocument();
  });

  it('مسار مجهول: صفحة 404', async () => {
    mockApi({ 'GET /api/auth/me': () => jsonResponse(makeMe()) });
    renderApp(<AppRoutes />, { route: '/nowhere' });
    expect(await screen.findByText('الصفحة غير موجودة')).toBeInTheDocument();
  });

  it('فشل تحميل /me (ليس 401): شاشة خطأ بإعادة المحاولة', async () => {
    let attempt = 0;
    mockApi({
      'GET /api/auth/me': () =>
        attempt++ === 0 ? apiError(503, 'DATABASE_UNAVAILABLE') : jsonResponse(makeMe()),
    });
    renderApp(<AppRoutes />, { route: '/' });
    expect(await screen.findByText('قاعدة البيانات غير متاحة حالياً.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('مرحباً مستخدم اختبار')).toBeInTheDocument();
  });
});

describe('الهيكل العام', () => {
  it('القائمة بالرئيسية فقط لمن بلا صلاحيات، واسم المدرسة والمستخدم في الترويسة', async () => {
    mockApi({ 'GET /api/auth/me': () => jsonResponse(makeMe()) });
    renderApp(<AppRoutes />, { route: '/' });
    await screen.findByText('مرحباً مستخدم اختبار');
    const nav = screen.getAllByRole('navigation', { name: 'القائمة الرئيسية' })[0];
    expect(within(nav as HTMLElement).getAllByRole('link')).toHaveLength(1);
    expect(within(nav as HTMLElement).getByRole('link', { name: 'الرئيسية' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(screen.getByRole('banner')).getByText('مدرسة الأمل')).toBeInTheDocument();
    // مدرسة واحدة: لا محدد مدارس، ولا أي مكان للفروع (DEC-020: مؤجلة إلى 1.2).
    expect(screen.queryByRole('button', { name: 'تبديل المدرسة' })).toBeNull();
    expect(screen.queryByText(/فرع|الفروع/)).toBeNull();
  });

  it('طي القائمة يُحفظ، وفشل localStorage لا يكسر الواجهة', async () => {
    mockApi({ 'GET /api/auth/me': () => jsonResponse(makeMe()) });
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    try {
      renderApp(<AppRoutes />, { route: '/' });
      await screen.findByText('مرحباً مستخدم اختبار');
      await userEvent.click(screen.getByRole('button', { name: 'طي القائمة' }));
      expect(await screen.findByRole('button', { name: 'توسيع القائمة' })).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('قراءة localStorage المعطوبة تعود إلى الافتراضي (غير مطوية)', async () => {
    mockApi({ 'GET /api/auth/me': () => jsonResponse(makeMe()) });
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      renderApp(<AppRoutes />, { route: '/' });
      expect(await screen.findByRole('button', { name: 'طي القائمة' })).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('الخروج يمسح الحالة ويعيد إلى الدخول، فلا يُرى المحمي بعده', async () => {
    let loggedIn = true;
    mockApi({
      'GET /api/auth/me': () => (loggedIn ? jsonResponse(makeMe()) : apiError(401, 'UNAUTHORIZED')),
      'POST /api/auth/logout': () => {
        loggedIn = false;
        return new Response(null, { status: 204 });
      },
    });
    const { client } = renderApp(<AppRoutes />, { route: '/' });
    await screen.findByText('مرحباً مستخدم اختبار');
    client.setQueryData(['students', 's1'], ['بيانات']);

    await userEvent.click(screen.getByRole('button', { name: 'قائمة المستخدم' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'تسجيل الخروج' }));
    expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeInTheDocument();
    expect(client.getQueryData(['students', 's1'])).toBeUndefined();
    expect(client.getQueryData(['me'])).toBeNull();
    expect(loc()).toBe('/login');
  });

  it('تبديل المدرسة من الترويسة يمسح الـ cache كاملاً', async () => {
    const two = [
      { id: 's1', name: 'مدرسة الأمل', isOwner: false },
      { id: 's2', name: 'مدرسة النور', isOwner: false },
    ];
    mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe({ schools: two, selectedSchoolId: 's1' })),
      'POST /api/auth/select-school': () =>
        jsonResponse(makeMe({ schools: two, selectedSchoolId: 's2' })),
    });
    const { client } = renderApp(<AppRoutes />, { route: '/' });
    await screen.findByText('أنت في مدرسة مدرسة الأمل');
    client.setQueryData(['students', 's1'], ['من المدرسة الأولى']);

    await userEvent.click(screen.getByRole('button', { name: 'تبديل المدرسة' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'مدرسة النور' }));
    expect(await screen.findByText('أنت في مدرسة مدرسة النور')).toBeInTheDocument();
    await waitFor(() => expect(client.getQueryData(['students', 's1'])).toBeUndefined());
    expect(
      client
        .getQueryCache()
        .getAll()
        .filter((q) => q.state.data !== undefined)
        .map((q) => q.queryKey),
    ).toEqual([['me']]);
  });
});

describe('الدخول', () => {
  it('فشل الدخول: رسالة واحدة، دون تحويل', async () => {
    mockApi({
      'GET /api/auth/me': () => apiError(401, 'UNAUTHORIZED'),
      'POST /api/auth/login': () => apiError(401, 'INVALID_CREDENTIALS'),
    });
    renderApp(<AppRoutes />, { route: '/login' });
    await userEvent.type(await screen.findByLabelText('البريد الإلكتروني'), 'a@example.test');
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'دخول' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    );
    expect(loc()).toBe('/login');
  });

  it('RATE_LIMITED: رسالة واضحة', async () => {
    mockApi({
      'GET /api/auth/me': () => apiError(401, 'UNAUTHORIZED'),
      'POST /api/auth/login': () => apiError(429, 'RATE_LIMITED'),
    });
    renderApp(<AppRoutes />, { route: '/login' });
    await userEvent.type(await screen.findByLabelText('البريد الإلكتروني'), 'a@example.test');
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'دخول' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
    );
  });

  it('النجاح يعيد إلى returnTo الآمن، ويتجاهل الخبيث', async () => {
    mockApi({
      'GET /api/auth/me': () => apiError(401, 'UNAUTHORIZED'),
      'POST /api/auth/login': () => jsonResponse(makeMe({ permissions: [] })),
    });
    renderApp(<AppRoutes />, { route: '/login?returnTo=%2F%2Fevil.com' });
    await userEvent.type(await screen.findByLabelText('البريد الإلكتروني'), 'a@example.test');
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'دخول' }));
    expect(await screen.findByText('مرحباً مستخدم اختبار')).toBeInTheDocument();
    expect(loc()).toBe('/');
  });

  it('الدخول يمسح أي cache سابق (مستخدم سابق على جهاز مشترك)', async () => {
    mockApi({
      'GET /api/auth/me': () => apiError(401, 'UNAUTHORIZED'),
      'POST /api/auth/login': () => jsonResponse(makeMe()),
    });
    const { client } = renderApp(<AppRoutes />, { route: '/login' });
    client.setQueryData(['students', 's9'], ['بيانات مستخدم سابق']);
    await userEvent.type(await screen.findByLabelText('البريد الإلكتروني'), 'a@example.test');
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'دخول' }));
    await screen.findByText('مرحباً مستخدم اختبار');
    expect(client.getQueryData(['students', 's9'])).toBeUndefined();
  });

  it('نسيت كلمة المرور: الرسالة نفسها دائماً', async () => {
    mockApi({
      'GET /api/auth/me': () => apiError(401, 'UNAUTHORIZED'),
      'POST /api/auth/password-reset-requests': () => jsonResponse({ status: 'accepted' }, 202),
    });
    renderApp(<AppRoutes />, { route: '/forgot-password' });
    await userEvent.type(await screen.findByLabelText('البريد الإلكتروني'), 'nobody@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }));
    expect(
      await screen.findByText('إن كان البريد مسجلاً، وصل طلبك إلى المسؤول، وسيتواصل معك.'),
    ).toBeInTheDocument();
  });
});

describe('تغيير كلمة المرور', () => {
  it('الشروط تتحقق أثناء الكتابة، والنجاح يذهب إلى الرئيسية', async () => {
    mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe({ mustChangePassword: true })),
      'POST /api/auth/change-password': () => jsonResponse(makeMe()),
    });
    renderApp(<AppRoutes />, { route: '/change-password' });
    await userEvent.type(await screen.findByLabelText('كلمة المرور الحالية'), 'Temp-Pass-1234!');
    const next = screen.getByLabelText('كلمة المرور الجديدة');
    const rule = (id: string) => document.querySelector(`[data-rule="${id}"]`);

    await userEvent.type(next, 'abc');
    expect(rule('too_short')).toHaveAttribute('data-ok', 'false');
    expect(rule('missing_letter')).toHaveAttribute('data-ok', 'true');
    expect(rule('missing_digit')).toHaveAttribute('data-ok', 'false');
    await userEvent.type(next, 'defghi7!');
    for (const id of ['too_short', 'missing_letter', 'missing_digit', 'missing_symbol']) {
      expect(rule(id)).toHaveAttribute('data-ok', 'true');
    }

    await userEvent.type(screen.getByLabelText('تأكيد كلمة المرور الجديدة'), 'different');
    expect(screen.getByText('التأكيد لا يطابق كلمة المرور الجديدة.')).toBeInTheDocument();
  });

  it('WEAK_PASSWORD من الخادم: يعرض أسباب رفضه', async () => {
    mockApi({
      'GET /api/auth/me': () => jsonResponse(makeMe()),
      'POST /api/auth/change-password': () =>
        jsonResponse(
          {
            statusCode: 400,
            code: 'WEAK_PASSWORD',
            message: 'x',
            details: { reasons: ['missing_symbol', 'unknown_reason'] },
          },
          400,
        ),
    });
    renderApp(<AppRoutes />, { route: '/change-password' });
    await userEvent.type(await screen.findByLabelText('كلمة المرور الحالية'), 'Old-Pass-1234!');
    await userEvent.type(screen.getByLabelText('كلمة المرور الجديدة'), 'Newpass12345!');
    await userEvent.type(screen.getByLabelText('تأكيد كلمة المرور الجديدة'), 'Newpass12345!');
    await userEvent.click(screen.getByRole('button', { name: 'تغيير كلمة المرور' }));
    const alert = await screen.findByRole('alert', {}, { timeout: 3000 });
    expect(alert).toHaveTextContent('كلمة المرور يجب أن تكون 10 أحرف على الأقل');
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['تحتوي رمزاً واحداً على الأقل']);
  });
});
