import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RoleView } from '@school/shared';
import { describe, expect, it } from 'vitest';
import { apiError, jsonResponse, makeMe, sentBody, mockApi, renderWithMe } from '../../test/render';
import { RolesPage } from './roles-page';

const SYSTEM: RoleView = {
  id: 'r1',
  name: 'المعلم',
  description: 'تسجيل الحضور',
  permissions: ['users.read'],
  isSystem: true,
  systemKey: 'teacher',
  memberCount: 2,
};
const CUSTOM: RoleView = {
  id: 'r2',
  name: 'منسق',
  description: '',
  permissions: [],
  isSystem: false,
  systemKey: null,
  memberCount: 1,
};
const CATALOG = [
  { key: 'roles.read', description: 'عرض الأدوار' },
  { key: 'settings.read', description: 'عرض إعدادات المدرسة' },
  { key: 'users.read', description: 'عرض أعضاء المدرسة' },
];
const MANAGER = makeMe({ permissions: ['roles.manage', 'roles.read'] });

describe('صفحة الأدوار', () => {
  it('تعرض الأدوار بعدد أعضائها وصلاحياتها، والافتراضي للعرض فقط', async () => {
    mockApi({ 'GET /api/roles': () => jsonResponse([SYSTEM, CUSTOM]) });
    renderWithMe(<RolesPage />, { me: MANAGER });
    expect(await screen.findByText('المعلم')).toBeInTheDocument();
    expect(screen.getByText('افتراضي')).toBeInTheDocument();
    expect(screen.getByText('2 عضو')).toBeInTheDocument();
    expect(screen.getByText('بلا صلاحيات')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'عرض المعلم' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'حذف المعلم' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تعديل منسق' })).toBeInTheDocument();
  });

  it('بلا roles.manage: لا إنشاء ولا تعديل ولا حذف، عرض فقط', async () => {
    mockApi({ 'GET /api/roles': () => jsonResponse([SYSTEM, CUSTOM]) });
    renderWithMe(<RolesPage />, { me: makeMe({ permissions: ['roles.read'] }) });
    await screen.findByText('منسق');
    expect(screen.queryByRole('button', { name: 'دور جديد' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'تعديل منسق' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'عرض منسق' })).toBeInTheDocument();
  });

  it('إنشاء دور: مصفوفة الصلاحيات من الكتالوج بأوصافها، وتُرسل المحددة', async () => {
    let roles = [SYSTEM];
    const calls = mockApi({
      'GET /api/roles': () => jsonResponse(roles),
      'GET /api/permissions': () => jsonResponse(CATALOG),
      'POST /api/roles': () => {
        roles = [SYSTEM, CUSTOM];
        return jsonResponse(CUSTOM, 201);
      },
    });
    const user = userEvent.setup();
    renderWithMe(<RolesPage />, { me: MANAGER });
    await screen.findByText('المعلم');
    await user.click(screen.getByRole('button', { name: 'دور جديد' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('عرض إعدادات المدرسة')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'حفظ' }));
    expect(within(dialog).getByText('هذا الحقل مطلوب.')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('اسم الدور'), 'منسق');
    await user.click(within(dialog).getByLabelText(/settings\.read/));
    await user.click(within(dialog).getByLabelText(/users\.read/));
    expect(within(dialog).getByText('المحدد: 2')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'حفظ' }));

    expect(await screen.findByText('تم حفظ الدور.')).toBeInTheDocument();
    expect(sentBody(calls, 'POST')).toEqual({
      name: 'منسق',
      description: '',
      permissions: ['settings.read', 'users.read'],
    });
    expect(await screen.findByText('منسق')).toBeInTheDocument();
  });

  it('عرض صلاحيات الدور الافتراضي: حقول معطلة وبلا زر حفظ', async () => {
    mockApi({
      'GET /api/roles': () => jsonResponse([SYSTEM]),
      'GET /api/permissions': () => jsonResponse(CATALOG),
    });
    const user = userEvent.setup();
    renderWithMe(<RolesPage />, { me: MANAGER });
    await user.click(await screen.findByRole('button', { name: 'عرض المعلم' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByLabelText(/users\.read/)).toBeChecked();
    expect(within(dialog).getByLabelText(/users\.read/)).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'حفظ' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('الأدوار الافتراضية للعرض فقط ولا تُعدَّل.')).toBeInTheDocument();
  });

  it('حذف دور مسند: ROLE_IN_USE برسالة واضحة والنافذة مفتوحة', async () => {
    mockApi({
      'GET /api/roles': () => jsonResponse([CUSTOM]),
      'DELETE /api/roles/r2': () => apiError(409, 'ROLE_IN_USE'),
    });
    const user = userEvent.setup();
    renderWithMe(<RolesPage />, { me: MANAGER });
    await user.click(await screen.findByRole('button', { name: 'حذف منسق' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'حذف' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('لا يمكن حذف دور مسند');
  });

  it('حذف ناجح يعيد تحميل القائمة', async () => {
    let roles = [CUSTOM];
    mockApi({
      'GET /api/roles': () => jsonResponse(roles),
      'DELETE /api/roles/r2': () => {
        roles = [];
        return new Response(null, { status: 204 });
      },
    });
    const user = userEvent.setup();
    renderWithMe(<RolesPage />, { me: MANAGER });
    await user.click(await screen.findByRole('button', { name: 'حذف منسق' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'حذف' }),
    );
    expect(await screen.findByText('تم حذف الدور.')).toBeInTheDocument();
    expect(await screen.findByText('لا أدوار')).toBeInTheDocument();
  });
});
