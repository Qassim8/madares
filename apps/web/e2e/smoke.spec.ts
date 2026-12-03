import { expect, test } from '@playwright/test';

test('الصفحة الرئيسية بالعربية وRTL وتعرض حالة الخادم وقاعدة البيانات', async ({ page }) => {
  await page.goto('/status');

  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'ar');
  await expect(html).toHaveAttribute('dir', 'rtl');

  await expect(page.getByRole('heading', { name: 'منصة إدارة المدارس' })).toBeVisible();
  await expect(page.getByText('يعمل', { exact: true })).toBeVisible();
  await expect(page.getByText('متصلة', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
