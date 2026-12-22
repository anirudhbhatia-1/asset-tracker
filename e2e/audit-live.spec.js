import { test, expect } from '@playwright/test';
import { loginWithPassword } from './helpers';
import { pool } from '../server/db';
import employeeService from '../server/services/employeeService';
import assetService from '../server/services/assetService';

// Unlike the directory/preview fixtures, exercise the real UI, API and database.
test.beforeEach(async ({ baseURL }) => {
  const local = url => ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
  test.skip(!process.env.DATABASE_URL || !local(process.env.DATABASE_URL) || !local(baseURL), 'Local fixtures only');
});

async function startChecklist(page, person) {
  await loginWithPassword(page, 'itadmin@company.com', 'password');
  await page.goto('/audits');
  await page.getByRole('button', { name: 'Start audit' }).click();
  await page.getByRole('combobox').fill(person.email);
  await page.getByRole('option').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start audit' }).click();
  await page.getByRole('button', { name: 'Check next (1)' }).click();
}

test('two tabs resolve a conflicting finding and complete the saved checklist', async ({ page }) => {
  const stamp = Date.now();
  const person = await employeeService.createEmployee({ name: 'Checklist Review', email: `review.${stamp}@company.test` });
  let asset;
  try {
    asset = await assetService.createAsset({
      name: 'Review Laptop', serialNumber: `REVIEW-${stamp}`, categoryId: 1, status: 'available',
    });
    await assetService.assignAsset(asset.id, person.id);
    await startChecklist(page, person);
    const draft = page.getByRole('textbox', { name: 'Remark', exact: true });
    await draft.fill('Seen at reception');
    const other = await page.context().newPage();
    await loginWithPassword(other, 'admin@company.com', 'password');
    await other.goto(page.url());
    await other.getByRole('button', { name: 'Check next (1)' }).click();
    await other.getByText('Missing', { exact: true }).click();
    await other.getByRole('textbox', { name: 'Remark', exact: true }).fill('Absent from desk');
    await other.getByRole('button', { name: 'Save finding' }).click();
    await expect(other.getByRole('button', { name: 'Complete audit' })).toBeVisible();
    await other.close();
    await page.getByRole('button', { name: 'Save finding' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Absent from desk' })).toBeVisible();
    await expect(draft).toHaveValue('Seen at reception');
    await expect(page.getByRole('button', { name: 'Save finding' })).toBeDisabled();
    await page.getByRole('button', { name: 'Continue with my draft' }).click();
    await page.getByText('Damaged', { exact: true }).click();
    await draft.fill('Seen at reception with cracked screen');
    await page.getByRole('button', { name: 'Save finding' }).click();
    await page.getByRole('button', { name: 'Complete audit' }).click();
    const review = page.getByRole('region', { name: 'Findings to follow up' });
    await expect(review).toContainText('cracked screen');
    for (const width of [320, 639, 640, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      expect(await review.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(page.getByRole('button', { name: 'Confirm & complete' })).toBeInViewport();
    }
    await page.getByRole('button', { name: 'Confirm & complete' }).click();
    await expect(page.getByRole('dialog').getByText('Completed', { exact: true }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(/changed the finding for Review Laptop/)).toBeVisible();
    const { rows } = await pool.query(`
      SELECT au.status, i.result, a.assigned_to FROM asset_audits au
      JOIN asset_audit_items i ON i.audit_id = au.id JOIN assets a ON a.id = i.asset_id
      WHERE au.employee_id = $1`, [person.id]);
    expect(rows).toEqual([{ status: 'completed', result: 'damaged', assigned_to: person.id }]);
  } finally {
    await pool.query('DELETE FROM asset_audits WHERE employee_id = $1', [person.id]);
    if (asset) {
      await pool.query('DELETE FROM asset_history WHERE asset_id = $1', [asset.id]);
      await pool.query('DELETE FROM assets WHERE id = $1', [asset.id]);
    }
    await pool.query('DELETE FROM employees WHERE id = $1', [person.id]);
  }
});

test('a new bulk assignment forces a recount and the shortage reaches the missing report', async ({ page }) => {
  const stamp = Date.now();
  const person = await employeeService.createEmployee({ name: 'Bulk Review', email: `bulk.${stamp}@company.test` });
  const name = `Audit cable ${stamp}`;
  let stock;
  try {
    const { rows } = await pool.query('INSERT INTO stock_items (name, total_quantity) VALUES ($1, 5) RETURNING id', [name]);
    stock = rows[0];
    await pool.query(`INSERT INTO stock_holdings (stock_item_id, employee_id, quantity, first_assigned_at, last_assigned_at)
      VALUES ($1, $2, 2, CURRENT_DATE, CURRENT_DATE)`, [stock.id, person.id]);
    await startChecklist(page, person);
    const quantity = page.getByRole('spinbutton', { name: /Quantity found/ });
    await expect(quantity).toHaveValue('2');
    await pool.query('UPDATE stock_holdings SET quantity = 3 WHERE stock_item_id = $1', [stock.id]);
    const save = page.getByRole('button', { name: 'Save finding' });
    await save.click();
    await expect(page.getByText('Currently held · 3')).toBeVisible();
    await page.getByRole('button', { name: 'Continue with my draft' }).click();
    await expect(save).toBeDisabled();
    await page.getByText('Missing', { exact: true }).click();
    await expect(save).toBeDisabled();
    await page.getByRole('textbox', { name: 'Remark', exact: true }).fill('One cable absent');
    await save.click();
    await page.getByRole('button', { name: 'Complete audit' }).click();
    await expect(page.getByRole('region', { name: 'Findings to follow up' })).toContainText('2 of 3 found');
    await page.getByRole('button', { name: 'Confirm & complete' }).click();
    await expect(page.getByRole('dialog').getByText('Completed', { exact: true }).first()).toBeVisible();
    await page.goto('/audits?view=reports&report=missing');
    await page.getByRole('searchbox', { name: 'Search', exact: true }).fill(name);
    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toContainText('2 of 3 found');
    await expect(row).toContainText('One cable absent');
    await row.getByRole('button', { name: /Open audit/ }).click();
    await expect(page.getByRole('dialog')).toContainText('One cable absent');
  } finally {
    await pool.query('DELETE FROM asset_audits WHERE employee_id = $1', [person.id]);
    await pool.query('DELETE FROM stock_holdings WHERE employee_id = $1', [person.id]);
    if (stock) await pool.query('DELETE FROM stock_items WHERE id = $1', [stock.id]);
    await pool.query('DELETE FROM employees WHERE id = $1', [person.id]);
  }
});
