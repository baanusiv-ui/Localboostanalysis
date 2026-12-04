import { expect, test } from '@playwright/test';

test('dashboard renders owner-only shell, 15 modules, and language/date controls', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Paanagam Intelligence' })).toBeVisible();
  await expect(page.getByText('Owner Only')).toBeVisible();
  await expect(page.getByText('1. Executive Dashboard')).toBeVisible();
  await expect(page.getByText('15. Settings & Connections')).toBeVisible();

  // Verify Tamil/English language toggle
  await page.getByRole('button', { name: 'தமிழ்' }).click();
  await expect(page.getByRole('heading', { name: 'பானகம் நுண்ணறிவு' })).toBeVisible();
  await page.getByRole('button', { name: 'EN' }).click();
  await expect(page.getByRole('heading', { name: 'Paanagam Intelligence' })).toBeVisible();

  // Verify global date-range selector
  const dateSelect = page.getByLabel('Date range');
  await expect(dateSelect).toBeVisible();
  await dateSelect.selectOption('7d');
  await expect(dateSelect).toHaveValue('7d');
});
