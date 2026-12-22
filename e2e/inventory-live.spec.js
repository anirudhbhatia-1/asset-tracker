import { test, expect } from '@playwright/test';
import { loginWithPassword } from './helpers';
import { pool } from '../server/db';
import employeeService from '../server/services/employeeService';

test('register a kit, edit from filtered inventory, return and retire it', async ({ page, baseURL }) => {
  const local = url => ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
  test.skip(!process.env.DATABASE_URL || !local(process.env.DATABASE_URL) || !local(baseURL), 'Local fixtures only');
  const serial = `WORKFLOW-${Date.now()}`;
  const accessory = serial + '-CHARGER';
  const person = await employeeService.createEmployee({ name: 'Kit Holder', email: `${serial.toLowerCase()}@company.test` });
  const button = name => page.getByRole('button', { name, exact: true });
  const devices = async () => (await pool.query(
    'SELECT * FROM assets WHERE serial_number = ANY($1) ORDER BY id', [[serial, accessory]])).rows;
  try {
    await loginWithPassword(page, 'admin@company.com', 'password');
    await page.goto('/inventory/new');
    await page.locator('#assetName').fill('Review workstation');
    await page.locator('#categoryId').selectOption('1');
    await page.locator('#location').selectOption('Bangalore');
    await page.locator('#serialNumber').fill(serial);
    await page.getByText('Purchase, warranty & notes', { exact: true }).click();
    await page.locator('#costString').fill('0');
    await page.locator('#purchaseDate').fill('2026-02-01');
    await page.locator('#warrantyExpiryDate').fill('2025-01-01');
    await button('Add accessory').click();
    await page.locator('#accessory-0').fill(accessory);
    await button('Register Asset').click();
    await expect(page.locator('#warrantyExpiryDate')).toBeFocused();
    expect(await devices()).toHaveLength(0);
    await page.locator('#warrantyExpiryDate').fill('2028-02-01');
    await page.locator('label[for=assignImmediately]').click();
    await page.locator('#employeeSearch').fill(person.email);
    await page.locator('#employeeSearch').press('Enter');
    await button('Register Asset').click();
    await expect(button('Return to Stock')).toBeVisible();
    const [asset, child] = await devices();
    expect(asset).toMatchObject({ cost_cents: 0, assigned_to: person.id });
    expect(child).toMatchObject({ cost_cents: null, parent_id: asset.id, assigned_to: person.id });
    await expect(page.getByRole('link').filter({ hasText: accessory })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Inventory' }).click();
    await page.getByRole('searchbox', { name: /Search assets/ }).fill(person.email);
    await expect(page).toHaveURL(/q=workflow-/);
    await page.locator(`a[href="/inventory/${asset.id}"]`).first().click();
    await page.getByRole('link', { name: 'Edit all fields' }).click();
    await page.locator('#assetName').fill('Updated workstation');
    await page.getByText('Technical specifications', { exact: true }).click();
    await page.locator('#model').fill('Review model');
    for (const width of [320, 639, 640, 767, 768, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: String(width) }).toBeLessThanOrEqual(0);
    }
    // Another writer changes both an edited field and an unrelated field.
    await pool.query("UPDATE assets SET model = 'Other model', notes = 'Keep me' WHERE id = $1", [asset.id]);
    await button('Save Changes').click();
    const conflict = page.getByRole('dialog', { name: 'This asset changed' });
    await expect(conflict).toContainText('Other model');
    await expect(conflict).toContainText('Review model');
    await button('Back to draft').click();
    await expect(page.locator('#model')).toHaveValue('Review model');
    await button('Save Changes').click();
    await button('Apply my changes').click();
    await expect(page.getByRole('heading', { name: 'Updated workstation' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Inventory' }).click();
    await expect(page.getByRole('searchbox', { name: /Search assets/ })).toHaveValue(person.email);
    await page.locator(`a[href="/inventory/${asset.id}"]`).first().click();
    await button('Return to Stock').click();
    await button('Confirm Return').click();
    await expect(button('Assign to Employee')).toBeVisible();
    expect((await devices()).every(row => row.status === 'available' && row.return_date && !row.assigned_to)).toBe(true);
    await button('Retire Asset').click();
    await page.locator('#retire-note').fill('End of service');
    await button('Confirm Retirement').click();
    await expect(page.getByText('Retired asset', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit all fields' })).toHaveCount(0);
    const [retired, released] = await devices();
    expect(retired).toMatchObject({ status: 'retired', model: 'Review model', notes: 'Keep me', cost_cents: 0 });
    expect(released.status).toBe('available');
    await page.getByRole('link').filter({ hasText: accessory }).click();
    await expect(button('Assign to Employee')).toBeEnabled();
  } finally {
    await pool.query('DELETE FROM assets WHERE serial_number = ANY($1)', [[serial, accessory]]);
    await pool.query('DELETE FROM employees WHERE id = $1', [person.id]);
  }
});
