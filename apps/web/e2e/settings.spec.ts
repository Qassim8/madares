import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { seedSchool } from './support/seed';

const NEW_PASSWORD = 'Sup3r-Secret-Pass!';
const SCREENS_DIR = fileURLToPath(
  new URL('../../../docs/design/screens/step-04/', import.meta.url),
);
const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };

/** لقطة بعرض الحاسوب (1280) والهاتف (390) للمراجعة من المستودع. */
async function shoot(page: Page, name: string) {
  mkdirSync(SCREENS_DIR, { recursive: true });
  await page.setViewportSize(DESKTOP);
  await page.screenshot({ path: `${SCREENS_DIR}${name}-desktop.png`, fullPage: true });
  await page.setViewportSize(MOBILE);
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.screenshot({ path: `${SCREENS_DIR}${name}-mobile.png`, fullPage: true });
  await page.setViewportSize(DESKTOP);
}

/** مالك مدرسة جديدة: دخول بالكلمة المؤقتة ثم تغييرها، فيصل إلى الرئيسية. */
async function signInAsOwner(page: Page) {
  const school = seedSchool('مدرسة الأمل');
  await page.goto('/login');
  await page.getByLabel('البريد الإلكتروني').fill(school.ownerEmail);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(school.tempPassword);
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page).toHaveURL(/\/change-password$/);
  await page.getByLabel('كلمة المرور الحالية').fill(school.tempPassword);
  await page.getByLabel('كلمة المرور الجديدة', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('تأكيد كلمة المرور الجديدة').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'تغيير كلمة المرور' }).click();
  await expect(page.getByRole('heading', { name: `مرحباً ${school.ownerName}` })).toBeVisible();
  return school;
}

/** بريد فريد لكل تشغيل: قاعدة الاختبار تحتفظ بالحسابات بين التشغيلات. */
const uniqueEmail = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}@example.test`;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
});

test('المالك ينشئ مستخدماً: كلمة مؤقتة مرة واحدة، يظهر في القائمة، تعطيل وتفعيل', async ({
  page,
}) => {
  const saraEmail = uniqueEmail('sara');
  await signInAsOwner(page);
  const nav = page.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await expect(nav.getByText('الإعدادات')).toBeVisible();
  await nav.getByRole('link', { name: 'المستخدمون' }).click();
  await expect(page).toHaveURL(/\/settings\/users$/);
  await expect(page.getByRole('heading', { name: 'المستخدمون' })).toBeVisible();

  await page.getByRole('button', { name: 'مستخدم جديد' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('الاسم الكامل').fill('سارة أحمد');
  await dialog.getByLabel('البريد الإلكتروني').fill(saraEmail);
  await dialog.getByRole('button', { name: 'إنشاء المستخدم' }).click();

  // الكلمة المؤقتة تظهر مرة واحدة فقط.
  const secret = page.getByRole('dialog').getByLabel('كلمة المرور المؤقتة');
  await expect(secret).toBeVisible();
  const password = (await secret.textContent()) ?? '';
  expect(password.length).toBeGreaterThanOrEqual(12);
  await shoot(page, 'users-temp-password');
  await page.getByRole('button', { name: 'تم' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(password)).toHaveCount(0);

  // يظهر في القائمة، ولا تعود الكلمة بإعادة التحميل.
  await expect(page.getByRole('cell', { name: 'سارة أحمد', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(saraEmail)).toBeVisible();
  await expect(page.getByText(password)).toHaveCount(0);
  await shoot(page, 'users');

  // تعطيل بسبب إلزامي.
  await page.getByRole('button', { name: 'إجراءات سارة أحمد' }).click();
  await page.getByRole('menuitem', { name: 'تعطيل' }).click();
  const disable = page.getByRole('dialog');
  await disable.getByRole('button', { name: 'تعطيل', exact: true }).click();
  await expect(disable.getByText('السبب إلزامي.')).toBeVisible();
  await disable.getByLabel('السبب').fill('إجازة طويلة');
  await disable.getByRole('button', { name: 'تعطيل', exact: true }).click();
  await expect(page.getByText('تم تعطيل المستخدم.')).toBeVisible();
  const row = page.getByRole('row', { name: /سارة أحمد/ });
  await expect(row.getByText('معطّل')).toBeVisible();

  // تفعيل.
  await page.getByRole('button', { name: 'إجراءات سارة أحمد' }).click();
  await page.getByRole('menuitem', { name: 'تفعيل' }).click();
  await page.getByLabel('السبب').fill('عودة من الإجازة');
  await page.getByRole('dialog').getByRole('button', { name: 'تفعيل', exact: true }).click();
  await expect(page.getByText('تم تفعيل المستخدم.')).toBeVisible();
  await expect(row.getByText('نشط')).toBeVisible();
});

test('طلب إعادة تعيين: يظهر العدّاد، والموافقة تعرض كلمة مؤقتة مرة واحدة', async ({ page }) => {
  const khaledEmail = uniqueEmail('khaled');
  await signInAsOwner(page);
  await page.goto('/settings/users');
  await page.getByRole('button', { name: 'مستخدم جديد' }).click();
  await page.getByRole('dialog').getByLabel('الاسم الكامل').fill('خالد علي');
  await page.getByRole('dialog').getByLabel('البريد الإلكتروني').fill(khaledEmail);
  await page.getByRole('dialog').getByRole('button', { name: 'إنشاء المستخدم' }).click();
  await page.getByRole('button', { name: 'تم' }).click();

  // المستخدم (بلا جلسة) يطلب إعادة التعيين من شاشة "نسيت كلمة المرور".
  const visitor = await page.context().browser()!.newContext({ baseURL: 'http://localhost:4173' });
  const visitorPage = await visitor.newPage();
  await visitorPage.goto('/forgot-password');
  await visitorPage.getByLabel('البريد الإلكتروني').fill(khaledEmail);
  await visitorPage.getByRole('button', { name: 'إرسال الطلب' }).click();
  await expect(visitorPage.getByText(/وصل طلبك إلى المسؤول/)).toBeVisible();
  await visitor.close();

  await page.goto('/settings/reset-requests');
  await expect(page.getByRole('cell', { name: 'خالد علي', exact: true })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'القائمة الرئيسية' }).getByRole('link', {
      name: /طلبات إعادة التعيين/,
    }),
  ).toContainText('1');
  await shoot(page, 'reset-requests');

  await page.getByRole('button', { name: 'موافقة خالد علي' }).click();
  await expect(page.getByText(/تحقق من هوية صاحب الطلب أولاً/)).toBeVisible();
  await page.getByRole('button', { name: 'موافقة وإصدار كلمة مؤقتة' }).click();

  const secret = page.getByRole('dialog').getByLabel('كلمة المرور المؤقتة');
  await expect(secret).toBeVisible();
  const password = (await secret.textContent()) ?? '';
  expect(password.length).toBeGreaterThanOrEqual(12);
  await page.getByRole('button', { name: 'تم' }).click();
  await expect(page.getByText(password)).toHaveCount(0);
  await expect(page.getByText('لا طلبات مفتوحة')).toBeVisible();
});

test('إعدادات المدرسة: تعديل أيام الدوام وإضافة عطلة', async ({ page }) => {
  await signInAsOwner(page);
  await page
    .getByRole('navigation', { name: 'القائمة الرئيسية' })
    .getByRole('link', {
      name: 'المدرسة',
    })
    .click();
  await expect(page).toHaveURL(/\/settings\/school$/);
  await expect(page.getByText('مدرسة الأمل').first()).toBeVisible();
  await expect(page.getByLabel('الأحد')).toBeChecked();
  await expect(page.getByLabel('الجمعة')).not.toBeChecked();

  // إضافة السبت وحذف الأحد.
  await page.getByLabel('السبت').check();
  await page.getByLabel('الأحد').uncheck();
  await page.getByRole('button', { name: 'حفظ أيام الدوام' }).click();
  await expect(page.getByText('تم حفظ أيام الدوام.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('السبت')).toBeChecked();
  await expect(page.getByLabel('الأحد')).not.toBeChecked();

  // لا يمكن حفظ بلا أي يوم.
  for (const day of ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'السبت']) {
    await page.getByLabel(day).uncheck();
  }
  await expect(page.getByText('اختر يوماً واحداً على الأقل.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'حفظ أيام الدوام' })).toBeDisabled();
  await page.reload();

  await page.getByRole('button', { name: 'إضافة عطلة' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('اسم العطلة').fill('عيد الفطر');
  await dialog.getByLabel('تاريخ البداية').fill('2027-03-30');
  await dialog.getByLabel('تاريخ النهاية').fill('2027-04-02');
  await dialog.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('تم حفظ العطلة.')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'عيد الفطر', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('cell', { name: 'عيد الفطر', exact: true })).toBeVisible();
  await shoot(page, 'school');
});

test('الأدوار: عرض الافتراضية ومصفوفة الصلاحيات، بلا ذكر للفروع', async ({ page }) => {
  await signInAsOwner(page);
  await page.goto('/settings/roles');
  await expect(page.getByRole('heading', { name: 'الأدوار' })).toBeVisible();
  await expect(page.getByText('افتراضي').first()).toBeVisible();
  await shoot(page, 'roles');
  // الصفحة كلها بلا ذكر للفروع: الدور الافتراضي "مدير الفرع" مخفي في الإصدار 1 (OQ-1).
  await expect(page.locator('body')).not.toContainText(/فرع|الفروع/);
  await expect(page.getByRole('row', { name: /المحاسب/ })).toBeVisible();

  // وكذلك في خيارات الإسناد عند إنشاء مستخدم.
  await page.goto('/settings/users');
  await page.getByRole('button', { name: 'مستخدم جديد' }).click();
  await expect(page.getByRole('dialog').getByLabel(/المحاسب/)).toBeVisible();
  await expect(page.getByRole('dialog')).not.toContainText(/فرع|الفروع/);
});
