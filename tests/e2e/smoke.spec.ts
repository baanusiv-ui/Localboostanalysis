import { expect, test } from '@playwright/test';

test('dashboard renders owner-only shell, distinct module views, and no mobile overflow', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Paanagam Intelligence' })).toBeVisible();
  await expect(page.getByText('Owner Only')).toBeVisible();
  await expect(page.getByText('1. Executive Dashboard')).toBeVisible();
  await expect(page.getByText('15. Settings & Connections')).toBeVisible();

  // Verify distinct module content (Finance Intelligence)
  await page.getByRole('button', { name: '3. Finance Intelligence' }).click();
  await expect(page.getByRole('heading', { name: 'Finance Intelligence' })).toBeVisible();
  await expect(page.getByText('Cash & UPI Reconciliation')).toBeVisible();

  // Verify Settings & Connections renders the 10-integration Connection Centre
  await page.getByRole('button', { name: '15. Settings & Connections' }).click();
  await expect(page.getByText('Paanagam AI POS')).toBeVisible();
  await expect(page.getByText('96degree.co.in (read-only)')).toBeVisible();

  // Verify Tamil/English language toggle
  await page.getByRole('button', { name: 'தமிழ்' }).click();
  await expect(page.getByRole('heading', { name: 'பானகம் நுண்ணறிவு' })).toBeVisible();
  await page.getByRole('button', { name: 'EN' }).click();
  await expect(page.getByRole('heading', { name: 'Paanagam Intelligence' })).toBeVisible();

  // Verify mobile viewport has no horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasOverflow).toBe(false);
  expect(pageErrors).toEqual([]);
});
