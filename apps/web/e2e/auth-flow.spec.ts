import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { addExistingUserToSchool, seedSchool } from './support/seed';

const NEW_PASSWORD = 'Sup3r-Secret-Pass!';
const SCREENS_DIR = fileURLToPath(
  new URL('../../../docs/design/screens/step-03/', import.meta.url),
);

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };

/** لقطة بعرض الحاسوب (1280) والهاتف (390) للمراجعة من المستودع. */
async function shoot(page: Page, name: string, prepareMobile?: () => Promise<void>) {
  mkdirSync(SCREENS_DIR, { recursive: true });
  await page.setViewportSize(DESKTOP);
  await page.screenshot({ path: `${SCREENS_DIR}${name}-desktop.png` });
  await page.setViewportSize(MOBILE);
  if (prepareMobile) await prepareMobile();
  // لا لقطة أثناء حركة الدرج.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.screenshot({ path: `${SCREENS_DIR}${name}-mobile.png` });
  await page.setViewportSize(DESKTOP);
}

async function login(page: Page, email: string, password: string) {
  await page.getByLabel('البريد الإلكتروني').fill(email);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'دخول' }).click();
}

async function changePassword(page: Page, current: string) {
  await expect(page.getByRole('heading', { name: 'تغيير كلمة المرور' })).toBeVisible();
  await page.getByLabel('كلمة المرور الحالية').fill(current);
  await page.getByLabel('كلمة المرور الجديدة', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('تأكيد كلمة المرور الجديدة').fill(NEW_PASSWORD);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
});

test('كلمة مؤقتة ← تغيير إجباري ← اختيار المدرسة تلقائياً ← الرئيسية ← خروج ← لا وصول', async ({
  page,
}) => {
  const school = seedSchool('مدرسة الأمل');

  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await shoot(page, 'login');

  // خطأ واحد لكل حالات الفشل.
  await login(page, school.ownerEmail, 'wrong-Password-1!');
  await expect(page.getByRole('alert')).toHaveText('البريد الإلكتروني أو كلمة المرور غير صحيحة.');

  await login(page, school.ownerEmail, school.tempPassword);

  // إجباري: حتى الرئيسية تعيد إلى تغيير كلمة المرور.
  await expect(page).toHaveURL(/\/change-password$/);
  await expect(page.getByText('يجب تغيير كلمة المرور المؤقتة قبل المتابعة.')).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/change-password$/);

  await changePassword(page, school.tempPassword);
  await expect(page.locator('[data-rule="too_short"]')).toHaveAttribute('data-ok', 'true');
  await shoot(page, 'change-password');
  await page.getByRole('button', { name: 'تغيير كلمة المرور' }).click();

  // مدرسة واحدة: تُختار تلقائياً، فلا شاشة اختيار.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: `مرحباً ${school.ownerName}` })).toBeVisible();
  await expect(page.getByText('أنت في مدرسة مدرسة الأمل')).toBeVisible();
  await expect(page.getByRole('banner').getByText('مدرسة الأمل')).toBeVisible();
  await shoot(page, 'home', async () => {
    await page.getByRole('button', { name: 'فتح القائمة' }).click();
    await expect(page.getByRole('link', { name: 'الرئيسية' }).last()).toBeVisible();
  });
  // أُغلق الدرج عند تكبير العرض؟ نغلقه صراحة قبل المتابعة.
  await page.keyboard.press('Escape');

  // التنقل بلوحة المفاتيح: قائمة المستخدم.
  await page.getByRole('button', { name: 'قائمة المستخدم' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'تغيير كلمة المرور' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'تسجيل الخروج' }).click();

  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: /مرحباً/ })).toHaveCount(0);

  // الدخول من جديد بكلمة المرور الجديدة يصل مباشرة.
  await login(page, school.ownerEmail, NEW_PASSWORD);
  await expect(page.getByRole('heading', { name: `مرحباً ${school.ownerName}` })).toBeVisible();
});

test('مستخدم بمدرستين يرى شاشة الاختيار (عضوية بمسار "البريد موجود")', async ({ page }) => {
  const first = seedSchool('مدرسة الأمل');
  const second = seedSchool('مدرسة النور', 'مالك المدرسة الثانية');
  const added = addExistingUserToSchool(second, first.ownerEmail, 'اسم لا يتغير');
  expect(added).toMatchObject({ accountExisted: true, userId: first.ownerUserId });

  await page.goto('/login');
  await login(page, first.ownerEmail, first.tempPassword);
  await changePassword(page, first.tempPassword);
  await page.getByRole('button', { name: 'تغيير كلمة المرور' }).click();

  await expect(page).toHaveURL(/\/select-school/);
  await expect(page.getByRole('heading', { name: 'اختر المدرسة' })).toBeVisible();
  await expect(page.getByRole('button', { name: /مدرسة الأمل/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /مدرسة النور/ })).toBeVisible();

  await page.getByRole('button', { name: /مدرسة النور/ }).click();
  await expect(page.getByText('أنت في مدرسة مدرسة النور')).toBeVisible();

  // التبديل من الترويسة يغيّر المدرسة.
  await page.getByRole('button', { name: 'تبديل المدرسة' }).click();
  await page.getByRole('menuitem', { name: 'مدرسة الأمل' }).click();
  await expect(page.getByText('أنت في مدرسة مدرسة الأمل')).toBeVisible();
});

test('نسيت كلمة المرور: الرسالة نفسها لأي بريد', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'نسيت كلمة المرور؟' }).click();
  await page.getByLabel('البريد الإلكتروني').fill('nobody-here@example.test');
  await page.getByRole('button', { name: 'إرسال الطلب' }).click();
  await expect(
    page.getByText('إن كان البريد مسجلاً، وصل طلبك إلى المسؤول، وسيتواصل معك.'),
  ).toBeVisible();
});

test('مسار مجهول: صفحة 404', async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page.getByText('الصفحة غير موجودة')).toBeVisible();
});

test('الواجهة تعمل على عرض 360px بلا تمرير أفقي', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByRole('button', { name: 'دخول' })).toBeVisible();
});
