import { test, expect } from '@playwright/test';

async function openAudit(page, status = 'in_progress', items) {
  const user = { id: 1, name: 'Auditor', permissions: ['asset_audits:read', 'asset_audits:perform', 'assets:read'] };
  const device = (id, overrides = {}) => ({
    id, kind: 'asset', assetId: id + 100, name: 'Laptop', serialNumber: `SN-${id}`,
    stillHeld: true, serialMatchesInventory: true, result: 'pending', ...overrides,
  });
  const audit = {
    id: 7, status, employeeId: 2, employeeName: 'Test Employee',
    startedAt: '2026-12-01T00:00:00Z', counts: { total: 7, pending: 5 },
    items: items ?? [
      device(1), device(2, { result: 'damaged' }), device(3, { result: 'missing' }),
      device(4, { stillHeld: false }), device(5, { serialMatchesInventory: false }),
      device(6, { serialNumber: ' ' }), device(7, { kind: 'stock', expectedQuantity: 3 }),
    ],
  };
  await page.addInitScript((account) => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
    const open = window.open.bind(window);
    window.open = (...args) => {
      const popup = open(...args);
      if (!popup) return null;
      popup.print = () => { popup.document.body.dataset.printed = 'true'; };
      return popup;
    };
  }, user);
  await page.route('/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith('/auth/me') ? user : path.endsWith('/asset-audits/7') ? audit : [];
    return route.fulfill({ json: { data } });
  });
  await page.goto('/audits?audit=7');
  await expect(page.getByText('Items (' + audit.items.length + ')')).toBeVisible();
  return audit;
}

test('audit labels print only eligible devices and preserve an unfinished finding', async ({ page }) => {
  await openAudit(page);
  await page.getByRole('button', { name: 'Check Laptop' }).first().click();
  await page.getByRole('textbox', { name: 'Remark', exact: true }).fill('Draft finding');
  await page.getByRole('button', { name: 'QR label for Laptop (SN-1)' }).click();
  await expect(page.locator('[data-qr-for] svg')).toHaveCount(1);
  await expect(page.locator('[data-qr-for]')).toContainText('SN-1');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Remark', exact: true })).toHaveValue('Draft finding');
  await page.getByRole('button', { name: 'Print QR labels (2)' }).click();
  const preview = page.getByRole('dialog', { name: 'QR labels (2)' });
  await expect(preview.locator('[data-qr-for]')).toHaveCount(2);
  expect(await preview.evaluate(el => [...el.querySelectorAll('div')].every(d => d.scrollWidth <= d.clientWidth + 1))).toBe(true);
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Print labels', exact: true }).click();
  const sheet = await popup;
  await expect(sheet.locator('body')).toHaveAttribute('data-printed', 'true');
  await expect(sheet.locator('.serial')).toHaveText(['SN-1', 'SN-2']);
  await expect(sheet.locator('.tag svg')).toHaveCount(2);
  await expect(sheet.locator('body')).not.toContainText('Test Employee');
});

test('completed audits can reprint a subset and reset the selection on reopen', async ({ page }) => {
  await openAudit(page, 'completed');
  const batch = page.getByRole('button', { name: 'Print QR labels (2)' });
  await batch.click();
  await page.getByRole('button', { name: 'Clear all' }).click();
  const print = page.getByRole('button', { name: 'Print labels', exact: true });
  await expect(print).toBeDisabled();
  await page.getByLabel('Include Laptop (SN-2)').check();
  const popup = page.waitForEvent('popup');
  await print.click();
  const sheet = await popup;
  await expect(sheet.locator('.serial')).toHaveText(['SN-2']);
  await sheet.close();
  await page.keyboard.press('Escape');
  await batch.click();
  await expect(page.getByText('2 of 2 selected')).toBeVisible();
});

test('a changed serial invalidates an open preview and refreshes the checklist', async ({ page }) => {
  const audit = await openAudit(page);
  const single = page.getByRole('button', { name: 'QR label for Laptop (SN-1)' });
  await single.click();
  audit.items[0].serialMatchesInventory = false;
  await page.getByRole('button', { name: 'Print label', exact: true }).click();
  await expect(page.getByText(/The audit changed/)).toBeVisible();
  await expect(single).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Print QR labels (1)' })).toBeVisible();
  await expect.poll(() => page.context().pages().length).toBe(1);
});

test('cancelled audits have no print controls', async ({ page }) => {
  await openAudit(page, 'cancelled');
  await expect(page.getByRole('button', { name: /QR label/i })).toHaveCount(0);
});

test('blocked popups and a failed serial check leave a retryable preview', async ({ page }) => {
  await openAudit(page);
  await page.getByRole('button', { name: 'QR label for Laptop (SN-1)' }).click();
  await page.evaluate(() => {
    const open = window.open;
    window.open = () => { window.open = open; return null; };
  });
  const print = page.getByRole('button', { name: 'Print label', exact: true });
  await print.click();
  await expect(page.getByText(/Allow pop-ups/)).toBeVisible();
  await page.route('/api/asset-audits/7', route => route.abort(), { times: 1 });
  await print.click();
  await expect(page.getByText(/Could not prepare the labels/)).toBeVisible();
  await expect(print).toBeEnabled();
  const popup = page.waitForEvent('popup');
  await print.click();
  await expect((await popup).locator('.serial')).toHaveText(['SN-1']);
});

test('long labels wrap and stay within their print borders', async ({ page }) => {
  const devices = Array.from({ length: 40 }, (_, id) => ({
    id: id + 1, assetId: id + 100, kind: 'asset', stillHeld: true, serialMatchesInventory: true,
    name: 'Workstation'.repeat(5), serialNumber: String(id).padStart(100, 'A'), result: 'verified',
  }));
  await openAudit(page, 'completed', devices);
  await page.getByRole('button', { name: 'Print QR labels (40)' }).click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Print labels', exact: true }).click();
  const sheet = await popup;
  await expect(sheet.locator('.tag')).toHaveCount(40);
  expect(await sheet.locator('.tag').evaluateAll(tags => tags.every(tag =>
    tag.scrollWidth <= tag.clientWidth && Math.abs(tag.getBoundingClientRect().width - 44 * 96 / 25.4) < 1
  ))).toBe(true);
  const proof = await page.context().newPage();
  await proof.setContent(await sheet.content());
  // Print a copy so afterprint on the real popup doesn't close the PDF stream.
  const pdf = await proof.pdf({ format: 'A4' });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g).length).toBeGreaterThan(1);
});

test('inventory can still print the selected device with its model', async ({ page }) => {
  await openAudit(page);
  await page.route(/\/api\/assets(\?|$)/, route => route.fulfill({ json: {
    data: [{ id: 1, name: 'Test laptop', status: 'available', serialNumber: 'LT-123', model: 'Model A' }], total: 1,
  } }));
  await page.goto('/inventory');
  await page.getByRole('checkbox', { name: /Select Test laptop/ }).check();
  await page.getByRole('button', { name: 'QR labels' }).click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Print label', exact: true }).click();
  const sheet = await popup;
  await expect(sheet.locator('.model')).toHaveText('Model A');
  await expect(sheet.locator('.serial')).toHaveText('LT-123');
});

test('combine two employees, cancel safely and confirm only the printed subset', async ({ page }) => {
  const audit = await openAudit(page);
  const rows = audit.items.slice(0,2).map((item,i) => ({...item, employeeId:i+2, employeeName:['Riya','Sam'][i], printedAt:null}));
  let saved = [];
  await page.route('/api/asset-audits/labels', route => {
    if (route.request().method() === 'POST') {
      saved = route.request().postDataJSON().labels;
      rows[0].printedAt = new Date().toISOString();
    }
    return route.fulfill({json:{data:rows}});
  });
  await page.goto('/audits');
  await page.getByRole('button',{name:'Batch print'}).click();
  await page.getByText('Select visible').click();
  await page.getByText('Preview sheet').click();
  const print = page.getByRole('button',{name:'Print labels',exact:true});
  const popup = page.waitForEvent('popup');
  await print.click();
  const sheet = await popup;
  await expect(sheet.locator('.serial')).toHaveText(['SN-1','SN-2']);
  await expect(sheet.locator('body')).not.toContainText('Riya');
  await sheet.close();
  await page.getByRole('button',{name:'Not printed'}).click();
  expect(saved).toHaveLength(0);
  await print.click();
  await page.getByText('Confirm successful labels (2 of 2)').waitFor();
  await page.getByLabel('Include Laptop (SN-2)').uncheck();
  await page.getByRole('button',{name:'Mark printed'}).click();
  await expect(page.getByText('1 of 1 printed')).toBeVisible();
  expect(saved.map(item => item.id)).toEqual([1]);
  await expect(page.getByRole('checkbox',{name:/Riya/})).toBeDisabled();
  await page.getByLabel('Include printed labels').check();
  await expect(page.getByRole('checkbox',{name:/Riya/})).toBeEnabled();
});
