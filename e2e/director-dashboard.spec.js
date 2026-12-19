import { test, expect } from '@playwright/test';

test.describe('Director Dashboard flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@company.com');
    await page.fill('input[type="password"]', 'password');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');
  });

  test('should display Dashboard for System Director with view mode tabs', async ({ page }) => {
    // Verify Dashboard title
    await expect(page.getByRole('heading', {level:1, name:'Dashboard'})).toBeVisible();

    // Verify view mode tabs
    await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'IT admin' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'HR' })).toBeVisible();

    // Click HR tab
    await page.getByRole('tab', { name: 'HR' }).click();
    await expect(page.getByText('Pending Onboardings')).toBeVisible();

    // Click Manage roles link
    await page.getByRole('link', { name: 'Manage roles' }).click();
    await expect(page).toHaveURL(/\/settings\/roles/);
  });
});
