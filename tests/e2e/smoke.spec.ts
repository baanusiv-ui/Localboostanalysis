import { expect, test } from '@playwright/test';

test('foundation preview renders title and 15 module boundaries', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Paanagam Intelligence' })).toBeVisible();
  await expect(page.getByText('Phase 01 Foundation Preview')).toBeVisible();
  await expect(page.getByText('1. Executive Dashboard')).toBeVisible();
  await expect(page.getByText('15. Settings & Connections')).toBeVisible();
});
