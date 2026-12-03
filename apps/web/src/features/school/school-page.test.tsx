import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SchoolHoliday, SchoolSettings } from '@school/shared';
import { describe, expect, it } from 'vitest';
import { apiError, jsonResponse, makeMe, sentBody, mockApi, renderWithMe } from '../../test/render';
import { SchoolSettingsPage } from './school-page';

const SETTINGS: SchoolSettings = {
  name: 'مدرسة الأمل',
  defaultTimezone: 'Asia/Riyadh',
  workDays: [1, 2, 3, 4, 7],
};
const HOLIDAY: SchoolHoliday = {
  id: 'h1',
  name: 'عيد الفطر',
  startsOn: '2027-03-30',
  endsOn: '2027-04-02',
};
const MANAGER = makeMe({ permissions: ['settings.manage', 'settings.read'] });

describe('صفحة المدرسة', () => {
  it('الاسم والمنطقة قراءة فقط مع ملاحظة إدارة المنصة، وأيام الدوام الافتراضية، ولا ذكر للفروع', async () => {
    mockApi({
      'GET /api/school': () => jsonResponse(SETTINGS),
      'GET /api/school/holidays': () => jsonResponse([]),
    });
    renderWithMe(<SchoolSettingsPage />, { me: MANAGER });
    expect(await screen.findByText('مدرسة الأمل')).toBeInTheDocument();
    expect(screen.getByText('Asia/Riyadh')).toBeInTheDocument();
    expect(screen.getByText(/عبر إدارة المنصة/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /اسم المدرسة/ })).not.toBeInTheDocument();
    for (const day of ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس']) {
      expect(screen.getByLabelText(day)).toBeChecked();
    }
    expect(screen.getByLabelText('الجمعة')).not.toBeChecked();
    expect(screen.getByLabelText('السبت')).not.toBeChecked();
    expect(await screen.findByText('لا عطلات مسجلة')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/فرع|الفروع/);
  });

  it('حفظ أيام الدوام يرسل الأيام مرتبة (ISO)، ويمنع حفظ بلا أي يوم', async () => {
    const calls = mockApi({
      'GET /api/school': () => jsonResponse(SETTINGS),
      'GET /api/school/holidays': () => jsonResponse([]),
      'PUT /api/school/work-days': () => jsonResponse({ ...SETTINGS, workDays: [1, 2, 3, 4, 6] }),
    });
    const user = userEvent.setup();
    renderWithMe(<SchoolSettingsPage />, { me: MANAGER });
    await screen.findByText('مدرسة الأمل');
    await user.click(screen.getByLabelText('الأحد'));
    await user.click(screen.getByLabelText('السبت'));
    await user.click(screen.getByRole('button', { name: 'حفظ أيام الدوام' }));
    expect(await screen.findByText('تم حفظ أيام الدوام.')).toBeInTheDocument();
    expect(sentBody(calls, 'PUT')).toEqual({
      workDays: [1, 2, 3, 4, 6],
    });

    for (const day of ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'السبت']) {
      await user.click(screen.getByLabelText(day));
    }
    expect(screen.getByText('اختر يوماً واحداً على الأقل.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'حفظ أيام الدوام' })).toBeDisabled();
  });

  it('بلا settings.manage: عرض فقط (لا حفظ ولا إضافة ولا تعديل)', async () => {
    mockApi({
      'GET /api/school': () => jsonResponse(SETTINGS),
      'GET /api/school/holidays': () => jsonResponse([HOLIDAY]),
    });
    renderWithMe(<SchoolSettingsPage />, { me: makeMe({ permissions: ['settings.read'] }) });
    await screen.findByText('عيد الفطر');
    expect(screen.queryByRole('button', { name: 'حفظ أيام الدوام' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'إضافة عطلة' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /تعديل عيد الفطر/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('الأحد')).toBeDisabled();
  });

  it('إضافة عطلة: تحقق من الترتيب محلياً ثم إرسال', async () => {
    let holidays: SchoolHoliday[] = [];
    const calls = mockApi({
      'GET /api/school': () => jsonResponse(SETTINGS),
      'GET /api/school/holidays': () => jsonResponse(holidays),
      'POST /api/school/holidays': () => {
        holidays = [HOLIDAY];
        return jsonResponse(HOLIDAY, 201);
      },
    });
    const user = userEvent.setup();
    renderWithMe(<SchoolSettingsPage />, { me: MANAGER });
    await user.click(await screen.findByRole('button', { name: 'إضافة عطلة' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('اسم العطلة'), 'عيد الفطر');
    await user.type(within(dialog).getByLabelText('تاريخ البداية'), '2027-04-02');
    await user.type(within(dialog).getByLabelText('تاريخ النهاية'), '2027-03-30');
    await user.click(within(dialog).getByRole('button', { name: 'حفظ' }));
    expect(within(dialog).getByText('تاريخ النهاية قبل تاريخ البداية.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.clear(within(dialog).getByLabelText('تاريخ البداية'));
    await user.type(within(dialog).getByLabelText('تاريخ البداية'), '2027-03-30');
    await user.clear(within(dialog).getByLabelText('تاريخ النهاية'));
    await user.type(within(dialog).getByLabelText('تاريخ النهاية'), '2027-04-02');
    await user.click(within(dialog).getByRole('button', { name: 'حفظ' }));
    expect(await screen.findByText('تم حفظ العطلة.')).toBeInTheDocument();
    expect(sentBody(calls, 'POST')).toEqual({
      name: 'عيد الفطر',
      startsOn: '2027-03-30',
      endsOn: '2027-04-02',
    });
    expect(await screen.findAllByText('عيد الفطر')).not.toHaveLength(0);
  });

  it('تعديل عطلة وحذفها (مع خطأ HOLIDAY_NOT_FOUND مترجم)', async () => {
    mockApi({
      'GET /api/school': () => jsonResponse(SETTINGS),
      'GET /api/school/holidays': () => jsonResponse([HOLIDAY]),
      'PUT /api/school/holidays/h1': () => apiError(404, 'HOLIDAY_NOT_FOUND'),
      'DELETE /api/school/holidays/h1': () => new Response(null, { status: 204 }),
    });
    const user = userEvent.setup();
    renderWithMe(<SchoolSettingsPage />, { me: MANAGER });
    await user.click(await screen.findByRole('button', { name: 'تعديل عيد الفطر' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('اسم العطلة')).toHaveValue('عيد الفطر');
    await user.click(within(dialog).getByRole('button', { name: 'حفظ' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('العطلة غير موجودة.');
    await user.click(within(dialog).getByRole('button', { name: 'إلغاء' }));

    await user.click(screen.getByRole('button', { name: 'حذف عيد الفطر' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'حذف' }));
    expect(await screen.findByText('تم حذف العطلة.')).toBeInTheDocument();
  });

  it('خطأ تحميل الإعدادات: رسالة وإعادة محاولة', async () => {
    mockApi({
      'GET /api/school': () => apiError(500, 'INTERNAL_ERROR'),
      'GET /api/school/holidays': () => jsonResponse([]),
    });
    renderWithMe(<SchoolSettingsPage />, { me: MANAGER });
    expect(await screen.findByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument();
  });
});
