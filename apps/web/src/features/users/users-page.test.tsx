import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SchoolMember, SchoolMembersPage } from '@school/shared';
import { describe, expect, it } from 'vitest';
import { apiError, jsonResponse, makeMe, sentBody, mockApi, renderWithMe } from '../../test/render';
import { UsersPage } from './users-page';

const ROLES = [
  {
    id: 'r1',
    name: 'المعلم',
    description: 'تسجيل الحضور',
    permissions: [],
    isSystem: true,
    systemKey: 'teacher',
    memberCount: 1,
  },
  {
    id: 'r2',
    name: 'المحاسب',
    description: '',
    permissions: [],
    isSystem: true,
    systemKey: 'accountant',
    memberCount: 0,
  },
];

function member(n: number, over: Partial<SchoolMember> = {}): SchoolMember {
  return {
    userId: `u${String(n)}`,
    membershipId: `m${String(n)}`,
    fullName: `عضو ${String(n)}`,
    email: `user${String(n)}@example.test`,
    status: 'active',
    isOwner: false,
    isLocked: false,
    roles: [],
    ...over,
  };
}

function page(items: SchoolMember[], over: Partial<SchoolMembersPage> = {}): SchoolMembersPage {
  return { items, total: items.length, page: 1, pageSize: 25, ...over };
}

const MANAGER = makeMe({
  user: { id: 'self', email: 'self@example.test', fullName: 'أنا', isPlatformAdmin: false },
  permissions: ['roles.read', 'users.manage', 'users.read', 'users.reset_password'],
});

const LIST = '/api/users?page=1&pageSize=25&sort=name&order=asc';

describe('صفحة المستخدمين', () => {
  it('تعرض الأعضاء بأدوارهم وحالاتهم والقفل، مع تسمية المالك', async () => {
    mockApi({
      [`GET ${LIST}`]: () =>
        jsonResponse(
          page([
            member(1, { isOwner: true, roles: [{ id: 'r1', name: 'المعلم', isSystem: true }] }),
            member(2, { status: 'disabled', isLocked: true }),
          ]),
        ),
    });
    renderWithMe(<UsersPage />, { me: MANAGER });
    expect(await screen.findByText('عضو 1')).toBeInTheDocument();
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(rows[1] as HTMLElement).getByText('مالك')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('المعلم')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('معطّل')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('مقفل')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('بلا دور')).toBeInTheDocument();
  });

  it('الترقيم والبحث والترتيب تُرسل إلى الخادم', async () => {
    const calls = mockApi({
      [`GET ${LIST}`]: () => jsonResponse(page([member(1), member(2)], { total: 60 })),
      'GET /api/users?page=2&pageSize=25&sort=name&order=asc': () =>
        jsonResponse(page([member(3)], { total: 60, page: 2 })),
      'GET /api/users?page=1&pageSize=25&sort=email&order=asc': () =>
        jsonResponse(page([member(4)])),
      'GET /api/users?page=1&pageSize=25&sort=email&order=asc&q=%D8%A3%D8%AD%D9%85%D8%AF': () =>
        jsonResponse(page([member(5, { fullName: 'أحمد' })])),
    });
    const user = userEvent.setup();
    renderWithMe(<UsersPage />, { me: MANAGER });
    await screen.findByText('عضو 1');

    await user.click(screen.getByRole('button', { name: 'التالي' }));
    expect(await screen.findByText('عضو 3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /البريد الإلكتروني/ }));
    expect(await screen.findByText('عضو 4')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox'), 'أحمد');
    expect(await screen.findByText('أحمد')).toBeInTheDocument();
    expect(calls.filter((c) => c.path.includes('q=')).length).toBe(1);
  });

  it('بلا users.manage ولا users.reset_password: لا زر إنشاء ولا إجراءات', async () => {
    mockApi({ [`GET ${LIST}`]: () => jsonResponse(page([member(1)])) });
    renderWithMe(<UsersPage />, { me: makeMe({ permissions: ['users.read'] }) });
    await screen.findByText('عضو 1');
    expect(screen.queryByRole('button', { name: 'مستخدم جديد' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /إجراءات/ })).not.toBeInTheDocument();
  });

  it('فراغ: إرشاد وزر إنشاء. خطأ: رسالة مترجمة مع إعادة المحاولة', async () => {
    mockApi({ [`GET ${LIST}`]: () => jsonResponse(page([])) });
    const first = renderWithMe(<UsersPage />, { me: MANAGER });
    expect(await screen.findByText('لا مستخدمين بعد')).toBeInTheDocument();
    first.unmount();

    mockApi({ [`GET ${LIST}`]: () => apiError(403, 'PERMISSION_DENIED') });
    renderWithMe(<UsersPage />, { me: MANAGER });
    expect(await screen.findByText('لا تملك صلاحية تنفيذ هذا الإجراء.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument();
  });

  describe('إنشاء مستخدم', () => {
    async function openAndFill(user: ReturnType<typeof userEvent.setup>) {
      await screen.findByText('عضو 1');
      await user.click(screen.getByRole('button', { name: 'مستخدم جديد' }));
      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByLabelText('الاسم الكامل'), 'سارة أحمد');
      await user.type(within(dialog).getByLabelText('البريد الإلكتروني'), 'sara@example.test');
      return dialog;
    }

    it('كلمة مؤقتة تظهر مرة واحدة، وتختفي بالإغلاق ولا تبقى في أي cache', async () => {
      let listCalls = 0;
      const calls = mockApi({
        [`GET ${LIST}`]: () => {
          listCalls += 1;
          return jsonResponse(page([member(1)]));
        },
        'GET /api/roles': () => jsonResponse(ROLES),
        'POST /api/users': () =>
          jsonResponse(
            {
              userId: 'u9',
              membershipId: 'm9',
              accountExisted: false,
              tempPassword: 'Tmp#Secret-12345',
              tempPasswordExpiresInHours: 24,
            },
            201,
          ),
      });
      const user = userEvent.setup();
      const { client } = renderWithMe(<UsersPage />, { me: MANAGER });
      const dialog = await openAndFill(user);
      await user.click(within(dialog).getByLabelText(/المعلم/));
      await user.click(within(dialog).getByRole('button', { name: 'إنشاء المستخدم' }));

      expect(await screen.findByText('Tmp#Secret-12345')).toBeInTheDocument();
      expect(sentBody(calls, 'POST')).toEqual({
        email: 'sara@example.test',
        fullName: 'سارة أحمد',
        roleIds: ['r1'],
      });
      await waitFor(() => expect(listCalls).toBeGreaterThan(1)); // القائمة أُعيد تحميلها

      // لا تبقى الكلمة في ذاكرة react-query أثناء العرض (reset + gcTime 0)...
      expect(
        JSON.stringify(
          client
            .getMutationCache()
            .getAll()
            .map((m) => m.state),
        ),
      ).not.toContain('Tmp#Secret-12345');
      expect(
        JSON.stringify(
          client
            .getQueryCache()
            .getAll()
            .map((q) => q.state.data),
        ),
      ).not.toContain('Tmp#Secret-12345');

      // ...وتختفي من الشاشة بالإغلاق.
      await user.click(screen.getByRole('button', { name: 'تم' }));
      await waitFor(() => expect(screen.queryByText('Tmp#Secret-12345')).not.toBeInTheDocument());
      expect(document.body.textContent).not.toContain('Tmp#Secret-12345');
    });

    it('بريد موجود: رسالة العضوية فقط بلا كلمة مرور', async () => {
      mockApi({
        [`GET ${LIST}`]: () => jsonResponse(page([member(1)])),
        'GET /api/roles': () => jsonResponse(ROLES),
        'POST /api/users': () =>
          jsonResponse(
            {
              userId: 'u9',
              membershipId: 'm9',
              accountExisted: true,
              tempPassword: null,
              tempPasswordExpiresInHours: null,
            },
            201,
          ),
      });
      const user = userEvent.setup();
      renderWithMe(<UsersPage />, { me: MANAGER });
      const dialog = await openAndFill(user);
      await user.click(within(dialog).getByRole('button', { name: 'إنشاء المستخدم' }));
      expect(await screen.findByText(/فأُضيفت عضويته في هذه المدرسة فقط/)).toBeInTheDocument();
      expect(screen.queryByLabelText('كلمة المرور المؤقتة')).not.toBeInTheDocument();
    });

    it('التحقق المحلي: حقول مطلوبة وبريد صالح قبل أي طلب', async () => {
      const calls = mockApi({
        [`GET ${LIST}`]: () => jsonResponse(page([member(1)])),
        'GET /api/roles': () => jsonResponse(ROLES),
      });
      const user = userEvent.setup();
      renderWithMe(<UsersPage />, { me: MANAGER });
      await screen.findByText('عضو 1');
      await user.click(screen.getByRole('button', { name: 'مستخدم جديد' }));
      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByLabelText('البريد الإلكتروني'), 'not-an-email');
      await user.click(within(dialog).getByRole('button', { name: 'إنشاء المستخدم' }));
      expect(within(dialog).getByText('هذا الحقل مطلوب.')).toBeInTheDocument();
      expect(within(dialog).getByText('أدخل بريداً إلكترونياً صحيحاً.')).toBeInTheDocument();
      expect(calls.some((c) => c.method === 'POST')).toBe(false);
    });

    it('خطأ التصعيد من الخادم يظهر في النافذة وتبقى مفتوحة', async () => {
      mockApi({
        [`GET ${LIST}`]: () => jsonResponse(page([member(1)])),
        'GET /api/roles': () => jsonResponse(ROLES),
        'POST /api/users': () => apiError(403, 'PERMISSION_ESCALATION'),
      });
      const user = userEvent.setup();
      renderWithMe(<UsersPage />, { me: MANAGER });
      const dialog = await openAndFill(user);
      await user.click(within(dialog).getByRole('button', { name: 'إنشاء المستخدم' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'لا يمكنك منح صلاحيات لا تملكها',
      );
    });
  });

  describe('إجراءات الصف', () => {
    async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
      await user.click(await screen.findByRole('button', { name: `إجراءات ${name}` }));
    }

    it('التعطيل يتطلب سبباً، ويعرض أخطاء الخادم (حماية المالك)', async () => {
      const calls = mockApi({
        [`GET ${LIST}`]: () => jsonResponse(page([member(1)])),
        'POST /api/users/u1/disable': () => apiError(403, 'OWNER_PROTECTED'),
      });
      const user = userEvent.setup();
      renderWithMe(<UsersPage />, { me: MANAGER });
      await openMenu(user, 'عضو 1');
      await user.click(await screen.findByRole('menuitem', { name: 'تعطيل' }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'تعطيل' }));
      expect(within(dialog).getByText('السبب إلزامي.')).toBeInTheDocument();
      expect(calls.some((c) => c.method === 'POST')).toBe(false);

      await user.type(within(dialog).getByLabelText('السبب'), 'ترك العمل');
      await user.click(within(dialog).getByRole('button', { name: 'تعطيل' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('لا يعدّل عضوية مالك');
      expect(sentBody(calls, 'POST')).toEqual({
        reason: 'ترك العمل',
      });
    });

    it('إعادة تعيين كلمة المرور: الكلمة مرة واحدة ثم تختفي', async () => {
      mockApi({
        [`GET ${LIST}`]: () => jsonResponse(page([member(1)])),
        'POST /api/users/u1/reset-password': () =>
          jsonResponse({ userId: 'u1', tempPassword: 'Reset#Pass-9876543', expiresInHours: 24 }),
      });
      const user = userEvent.setup();
      const { client } = renderWithMe(<UsersPage />, { me: MANAGER });
      await openMenu(user, 'عضو 1');
      await user.click(await screen.findByRole('menuitem', { name: 'إعادة تعيين كلمة المرور' }));
      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByLabelText('السبب'), 'نسيها');
      await user.click(within(dialog).getByRole('button', { name: 'إعادة التعيين' }));
      expect(await screen.findByText('Reset#Pass-9876543')).toBeInTheDocument();
      expect(
        JSON.stringify(
          client
            .getMutationCache()
            .getAll()
            .map((m) => m.state),
        ),
      ).not.toContain('Reset#Pass-9876543');
      await user.click(screen.getByRole('button', { name: 'تم' }));
      await waitFor(() => expect(document.body.textContent).not.toContain('Reset#Pass-9876543'));
    });

    it('فك القفل يظهر للمقفل فقط، والتفعيل للمعطّل', async () => {
      mockApi({
        [`GET ${LIST}`]: () =>
          jsonResponse(
            page([member(1), member(2, { isLocked: true }), member(3, { status: 'disabled' })]),
          ),
      });
      const user = userEvent.setup();
      renderWithMe(<UsersPage />, { me: MANAGER });
      await openMenu(user, 'عضو 1');
      expect(screen.queryByRole('menuitem', { name: 'فك القفل' })).not.toBeInTheDocument();
      await user.keyboard('{Escape}');
      await openMenu(user, 'عضو 2');
      expect(await screen.findByRole('menuitem', { name: 'فك القفل' })).toBeInTheDocument();
      await user.keyboard('{Escape}');
      await openMenu(user, 'عضو 3');
      expect(await screen.findByRole('menuitem', { name: 'تفعيل' })).toBeInTheDocument();
    });

    it('لا تعطيل ولا إعادة تعيين على حسابي (الخادم يرفض SELF_ACTION_FORBIDDEN)', async () => {
      mockApi({ [`GET ${LIST}`]: () => jsonResponse(page([member(1, { userId: 'self' })])) });
      const user = userEvent.setup();
      renderWithMe(<UsersPage />, { me: MANAGER });
      await openMenu(user, 'عضو 1');
      expect(await screen.findByRole('menuitem', { name: 'تعديل الأدوار' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'تعطيل' })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'إعادة تعيين كلمة المرور' }),
      ).not.toBeInTheDocument();
    });

    it('تعديل الأدوار يرسل المحدد', async () => {
      const calls = mockApi({
        [`GET ${LIST}`]: () =>
          jsonResponse(
            page([member(1, { roles: [{ id: 'r1', name: 'المعلم', isSystem: true }] })]),
          ),
        'GET /api/roles': () => jsonResponse(ROLES),
        'PUT /api/users/u1/roles': () => jsonResponse({ roleIds: ['r2'] }),
      });
      const user = userEvent.setup();
      renderWithMe(<UsersPage />, { me: MANAGER });
      await openMenu(user, 'عضو 1');
      await user.click(await screen.findByRole('menuitem', { name: 'تعديل الأدوار' }));
      const dialog = await screen.findByRole('dialog');
      const teacher = await within(dialog).findByLabelText(/المعلم/);
      expect(teacher).toBeChecked();
      await user.click(teacher);
      await user.click(within(dialog).getByLabelText(/المحاسب/));
      await user.click(within(dialog).getByRole('button', { name: 'حفظ الأدوار' }));
      expect(await screen.findByText('تم حفظ الأدوار.')).toBeInTheDocument();
      expect(sentBody(calls, 'PUT')).toEqual({
        roleIds: ['r2'],
      });
    });
  });
});
