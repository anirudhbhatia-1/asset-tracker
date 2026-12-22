import { test, expect } from '@playwright/test';

const MM = 96 / 25.4;
const row = (id, overrides = {}) => ({
  id, assetId: id + 100, assetTag: `TV-LAP-${String(id).padStart(4, '0')}`, name: `Laptop ${id}`, serialNumber: `SN-${id}`,
  categoryName: 'Laptop', labelSettings: {}, result: 'verified', printedAt: null,
  employeeId: 1, employeeName: 'Anirudh Dua', employeeEmail: 'anirudh@company.test', department: 'IT', status: 'completed', ...overrides,
});
const rahul = { employeeId: 2, employeeName: 'Rahul Sharma', employeeEmail: 'rahul@company.test' };

async function start(page, { audit, labels = [], permissions = ['asset_audits:read', 'asset_audits:perform', 'assets:read'] } = {}) {
  const user = { id: 9, name: 'Auditor', permissions };
  const state = { labels, saved: [], audit };
  await page.addInitScript((account) => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
    const open = window.open.bind(window);
    window.open = (...args) => {
      const popup = open(...args);
      if (popup) popup.print = () => { popup.document.body.dataset.printed = 'true'; };
      return popup;
    };
  }, user);
  await page.route('/api/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/asset-audits/labels') && request.method() === 'POST') {
      state.saved = request.postDataJSON().labels;
      const ids = new Set(state.saved.map(item => item.id));
      state.labels = state.labels.map(item => (ids.has(item.id) ? { ...item, printedAt: '2026-12-10T10:00:00Z' } : item));
      return route.fulfill({ json: { data: ids.size } });
    }
    const data = path.endsWith('/overview') ? { counts: {total:0,verified:0,damaged:0,missing:0,pending:0}, employees: [], employeeCount:0, employeesCompleted:0, completion:0 }
      : path.endsWith('/auth/me') ? user : path.endsWith('/asset-audits/labels') ? state.labels
      : path.endsWith('/asset-audits/7') ? state.audit : [];
    return route.fulfill({ json: { data } });
  });
  return state;
}

const printSheet = async (page, name = 'Print labels') => {
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name, exact: true }).click();
  const sheet = await popup;
  await expect(sheet.locator('body')).toHaveAttribute('data-printed', 'true');
  return sheet;
};

test.describe('printing for several employees', () => {
  test('selects verified assets by default, groups them by employee and records what printed', async ({ page }) => {
    const state = await start(page, { labels: [
      row(1), row(2, { categoryName: 'Adaptor', assetTag: 'TV-ACC-0001', name: 'Adaptor' }), row(3, { result: 'damaged' }),
      row(4, rahul), row(5, { ...rahul, result: 'pending' }), row(6, { ...rahul, printedAt: '2026-12-01T10:00:00Z' }),
    ] });
    await page.goto('/audits');
    await page.getByRole('tab', { name: 'Print labels' }).click();
    const print = page.getByRole('button', { name: 'Print Selected QR Labels' });
    await expect(print).toBeDisabled();
    await page.getByRole('button', { name: 'Select visible verified', exact: true }).click();
    await expect(page.getByText('2 employees · 3 QR labels')).toBeVisible();

    // A damaged asset is off by default and can be added by hand.
    await page.getByText('Choose assets (3)').first().click();
    await expect(page.getByLabel('Select Laptop 3 (TV-LAP-0003)')).not.toBeChecked();
    await page.getByLabel('Select Laptop 3 (TV-LAP-0003)').check();
    await expect(page.getByText('2 employees · 4 QR labels')).toBeVisible();
    await page.getByLabel('Select Laptop 3 (TV-LAP-0003)').uncheck();

    await print.click();
    const preview = page.getByRole('dialog', { name: 'Print QR labels (3)' });
    await expect(preview.getByText('3 labels · 2 employees · 1 A4 page')).toBeVisible();
    const sheet = await printSheet(page);
    await expect(sheet.locator('.ls-page')).toHaveCount(1);
    await expect(sheet.locator('.ls-heading')).toHaveText(['Anirudh Dua', 'Rahul Sharma']);
    await expect(sheet.locator('.ls-tag')).toHaveText(['TV-LAP-0001', 'TV-ACC-0001', 'TV-LAP-0004']);
    // Both people share one row of the page.
    const tops = await sheet.locator('.ls-heading').evaluateAll(all => all.map(h => h.getBoundingClientRect().top));
    expect(tops[0]).toBe(tops[1]);
    // The name heads the group; it is never on a label.
    await expect(sheet.locator('.ls-label').filter({ hasText: /Anirudh|Rahul/ })).toHaveCount(0);
    await sheet.close();

    // Cancelled first, then one label failed.
    await page.getByRole('button', { name: 'Not printed' }).click();
    expect(state.saved).toHaveLength(0);
    await printSheet(page);
    await page.getByLabel('Include Laptop 4 (TV-LAP-0004)').uncheck();
    await page.getByRole('button', { name: 'Mark printed' }).click();
    await expect(page.getByText('2 verified · 2 printed')).toBeVisible();
    expect(state.saved).toEqual([{ id: 1, assetId: 101, serialNumber: 'SN-1', result: 'verified' }, { id: 2, assetId: 102, serialNumber: 'SN-2', result: 'verified' }]);
    // The failed label stays selected for retry and the two successes are excluded.
    await expect(page.getByRole('button', { name: 'Select visible verified' })).toBeDisabled();
    await expect(page.getByText('1 employee · 1 QR label', { exact: true })).toBeVisible();
    await page.getByLabel('Include already printed').check();
    await page.getByRole('button', { name: 'Select visible verified', exact: true }).click();
    await expect(page.getByText('2 employees · 4 QR labels')).toBeVisible();
    await page.getByLabel('Include already printed').uncheck();
    await expect(page.getByText('1 employee · 1 QR label', { exact: true })).toBeVisible();
  });

  test('clicking a name selects that person, even with nothing verified yet', async ({ page }) => {
    await start(page, { labels: [
      row(1), row(2, { result: 'damaged' }),
      row(3, { ...rahul, status: 'in_progress', result: 'pending' }), row(4, { ...rahul, status: 'in_progress', result: 'damaged' }),
    ] });
    await page.goto('/audits?view=labels');
    await page.getByRole('button', { name: 'Select visible verified', exact: true }).click();
    await expect(page.getByText('1 employee · 1 QR label', { exact: true })).toBeVisible();
    await page.getByText('Rahul Sharma', { exact: true }).click();
    const box = page.getByLabel(/Select Rahul Sharma/);
    await expect(box).toBeChecked();
    await expect(page.getByText('Includes 2 assets not marked verified')).toBeVisible();
    await expect(page.getByText('2 employees · 3 QR labels')).toBeVisible();

    // One taken out by hand: partly ticked. Clicking again completes it, then clears it.
    await page.getByText('Choose assets (2)').last().click();
    await page.getByLabel('Select Laptop 4 (TV-LAP-0004)').uncheck();
    expect(await box.evaluate(el => [el.checked, el.indeterminate])).toEqual([false, true]);
    await box.click();
    await expect(page.getByLabel('Select Laptop 4 (TV-LAP-0004)')).toBeChecked();
    await box.click();
    await expect(page.getByText('1 employee · 1 QR label', { exact: true })).toBeVisible();
  });

  test('deselects all, searches, and refuses a batch that changed meanwhile', async ({ page }) => {
    const state = await start(page, { labels: [row(1), row(4, rahul)] });
    await page.goto('/audits?view=labels');
    await page.getByRole('button', { name: 'Select visible verified', exact: true }).click();
    await page.getByRole('button', { name: 'Clear entire batch' }).click();
    await expect(page.getByText('0 employees · 0 QR labels')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Find employees for labels' }).fill('rahul');
    await page.getByLabel(/Select Rahul Sharma/).check();
    await page.getByRole('searchbox', { name: 'Find employees for labels' }).fill('anirudh');
    await expect(page.getByText('(1 not shown by this search)')).toBeVisible();
    await page.getByRole('button', { name: 'Print Selected QR Labels' }).click();
    state.labels = [row(1)];
    await page.getByRole('button', { name: 'Print label', exact: true }).click();
    await expect(page.getByText(/changed. Review the updated list/)).toBeVisible();
    await expect.poll(() => page.context().pages().length).toBe(1);
  });
});

test('a big batch prints on exact A4 pages with no blanks, in either orientation', async ({ page }) => {
  const kinds = ['Laptop', 'Monitor', 'Adaptor', 'Mouse', 'Headphone'];
  const labels = Array.from({ length: 120 }, (_, i) => row(i + 1, {
    employeeId: Math.floor(i / 5), employeeName: `Person ${Math.floor(i / 5)}`, employeeEmail: `p${Math.floor(i / 5)}@x.test`,
    categoryName: kinds[i % 5], name: i % 7 ? `Asset ${i}` : 'Workstation'.repeat(8),
  }));
  await start(page, { labels });
  await page.goto('/audits?view=labels');
  await page.getByRole('button', { name: 'Select visible verified', exact: true }).click();
  await page.getByRole('button', { name: 'Print Selected QR Labels' }).click();

  for (const [orientation, width, height] of [['Portrait', 210, 297], ['Landscape', 297, 210]]) {
    await page.getByRole('radio', { name: orientation }).click();
    const sheet = await printSheet(page);
    const pages = await sheet.locator('.ls-page').count();
    expect(pages).toBeGreaterThan(1);
    await expect(sheet.locator('.ls-label')).toHaveCount(120);
    // Every label and its text stay inside the label, and labels inside the page.
    expect(await sheet.locator('.ls-page').evaluateAll(all => all.every(p => {
      const bounds = p.getBoundingClientRect();
      return [...p.querySelectorAll('.ls-label')].every(l => {
        const b = l.getBoundingClientRect();
        return b.left >= bounds.left && b.right <= bounds.right && b.bottom <= bounds.bottom
          && l.scrollWidth <= l.clientWidth + 1 && l.scrollHeight <= l.clientHeight + 1;
      });
    }))).toBe(true);
    // A headless copy, so afterprint on the popup doesn't close the PDF stream.
    const proof = await page.context().newPage();
    await proof.setContent(await sheet.content());
    const pdf = (await proof.pdf({ preferCSSPageSize: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(pages);
    const box = pdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/);
    expect(Math.abs(Number(box[1]) - width * 72 / 25.4)).toBeLessThan(1.5);
    expect(Math.abs(Number(box[2]) - height * 72 / 25.4)).toBeLessThan(1.5);
    await proof.close();
    await sheet.close();
    await page.getByRole('button', { name: 'Not printed' }).click();
  }
});

test('labels print at their category size and the codes decode to the serial number', async ({ page }) => {
  await start(page, { labels: [
    row(1, { serialNumber: 'MP2J3DJ2' }), row(2, { categoryName: 'Mouse', assetTag: 'TV-ACC-0002', serialNumber: '1SGY51C12380Z13N8EAC 1A' }),
    row(3, { categoryName: 'Adaptor', assetTag: 'TV-ACC-12345', serialNumber: '868618076361401 (IMEI) Slot 1', labelSettings: { qrMm: 10 } }),
  ] });
  await page.goto('/audits?view=labels');
  await page.getByRole('button', { name: 'Select visible verified', exact: true }).click();
  await page.getByRole('button', { name: 'Print Selected QR Labels' }).click();
  const sheet = await printSheet(page);
  const sizes = await sheet.locator('.ls-label svg').evaluateAll(all => all.map(s => s.getBoundingClientRect().width));
  // The smallest code is 21/29 of the drawing; the rest is its blank border.
  expect(sizes.map(px => Math.round((px / MM) * 21 / 29))).toEqual([25, 12, 10]);

  // Drawn at about 200 dpi, like an ordinary office printer, then read back.
  await page.addScriptTag({ path: 'client/node_modules/@zxing/library/umd/index.min.js' });
  const svgs = await sheet.locator('.ls-label svg').evaluateAll(all => all.map(s => s.outerHTML));
  const decoded = await page.evaluate(async ({ markup, widths }) => {
    const read = async (svg, size) => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = Math.round(size);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const { HTMLCanvasElementLuminanceSource, BinaryBitmap, HybridBinarizer, QRCodeReader } = window.ZXing;
      return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)))).getText();
    };
    return Promise.all(markup.map((svg, i) => read(svg, widths[i] * 200 / 96)));
  }, { markup: svgs, widths: sizes });
  expect(decoded).toEqual(['MP2J3DJ2', '1SGY51C12380Z13N8EAC 1A', '868618076361401 (IMEI) Slot 1']);
});

test.describe('from one audit', () => {
  const item = (id, overrides = {}) => ({
    ...row(id), currentSerial: `SN-${id}`, kind: 'asset', stillHeld: true, serialMatchesInventory: true, ...overrides,
  });
  const audit = (status = 'in_progress', items) => {
    const list = items || [
      item(1, { result: 'pending' }), item(2), item(3, { result: 'missing' }), item(4, { stillHeld: false }),
      item(5, { result: 'damaged', serialMatchesInventory: false }), { id: 6, kind: 'stock', name: 'Cable', expectedQuantity: 3, result: 'pending' },
    ];
    return { id: 7, status, employeeId: 2, employeeName: 'Test Employee', startedAt: '2026-12-01T00:00:00Z', counts: { total: list.length, pending: 2 }, items: list };
  };
  const open = async (page, data) => {
    const state = await start(page, { audit: data });
    await page.goto('/audits?audit=7');
    await expect(page.getByText(`Items (${data.items.length})`)).toBeVisible();
    return state;
  };

  test('starts with verified assets, never offers missing ones, and keeps an unfinished finding', async ({ page }) => {
    await open(page, audit());
    await page.getByLabel('Find an item by Asset ID or serial number').fill('tv-lap-0001');
    await page.keyboard.press('Enter');
    await page.getByRole('textbox', { name: 'Remark', exact: true }).fill('Draft finding');
    await expect(page.getByRole('button', { name: 'QR label for Laptop 3 (TV-LAP-0003)' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'QR label for Laptop 4 (TV-LAP-0004)' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Print QR labels (1)' }).click();
    await expect(page.getByText('1 of 3 selected')).toBeVisible();
    const sheet = await printSheet(page);
    await expect(sheet.locator('.ls-tag')).toHaveText(['TV-LAP-0002']);
    await sheet.close();
    await page.getByRole('button', { name: 'Not printed' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('textbox', { name: 'Remark', exact: true })).toHaveValue('Draft finding');
  });

  test('a corrected serial is what the label holds, and correcting it meanwhile stops the print', async ({ page }) => {
    const state = await open(page, audit('completed', [item(2, { currentSerial: 'FIXED-1', serialMatchesInventory: false })]));
    await page.getByRole('button', { name: 'QR label for Laptop 2 (TV-LAP-0002)' }).click();
    await expect(page.locator('.ls-label svg title')).toHaveText('FIXED-1');
    state.audit = audit('completed', [item(2, { currentSerial: 'FIXED-2', serialMatchesInventory: false })]);
    await page.getByRole('button', { name: 'Print label', exact: true }).click();
    await expect(page.getByText(/The audit changed/)).toBeVisible();
  });

  test('an asset marked missing meanwhile stops the print', async ({ page }) => {
    const state = await open(page, audit('completed'));
    await page.getByRole('button', { name: 'QR label for Laptop 2 (TV-LAP-0002)' }).click();
    state.audit = audit('completed', [item(2, { result: 'missing' })]);
    await page.getByRole('button', { name: 'Print label', exact: true }).click();
    await expect(page.getByText(/The audit changed/)).toBeVisible();
    await expect(page.getByRole('button', { name: /QR label/ })).toHaveCount(0);
    await expect.poll(() => page.context().pages().length).toBe(1);
  });

  test('cancelled audits have no print controls', async ({ page }) => {
    await open(page, audit('cancelled'));
    await expect(page.getByRole('button', { name: /QR label/i })).toHaveCount(0);
  });

  test('a blocked pop-up or failed check leaves a preview that can be retried', async ({ page }) => {
    await open(page, audit());
    await page.getByRole('button', { name: 'QR label for Laptop 2 (TV-LAP-0002)' }).click();
    await page.evaluate(() => {
      const original = window.open;
      window.open = () => { window.open = original; return null; };
    });
    const print = page.getByRole('button', { name: 'Print label', exact: true });
    await print.click();
    await expect(page.getByText(/Allow pop-ups/)).toBeVisible();
    await page.route('/api/asset-audits/7', route => route.abort(), { times: 1 });
    await print.click();
    await expect(page.getByText(/Could not prepare the labels/)).toBeVisible();
    await expect((await printSheet(page, 'Print label')).locator('.ls-tag')).toHaveText(['TV-LAP-0002']);
  });
});

test('inventory prints a selection, with the employee heading optional', async ({ page }) => {
  await start(page);
  await page.route(/\/api\/assets(\?|$)/, route => route.fulfill({ json: {
    data: [{ ...row(1), status: 'in-use', assignedTo: 2, assigneeName: 'Riya', employeeName: undefined, employeeId: undefined }], total: 1,
  } }));
  await page.goto('/inventory');
  await page.getByRole('checkbox', { name: /Select Laptop 1/ }).check();
  await page.getByRole('button', { name: 'QR labels' }).click();
  await expect(page.locator('.ls-heading')).toHaveText('Riya');
  await page.getByLabel('Group by employee').uncheck();
  await page.getByLabel('Cutting lines').uncheck();
  const sheet = await printSheet(page, 'Print label');
  await expect(sheet.locator('.ls-heading')).toHaveCount(0);
  await expect(sheet.locator('.ls-cut')).toHaveCount(0);
  await expect(sheet.locator('.ls-name')).toHaveText('Laptop 1');
});

test('a batch survives section changes and drops only stale devices', async ({ page }) => {
  const state = await start(page, { labels: [row(1), row(2, rahul)] });
  await page.goto('/audits?view=labels');
  await page.getByRole('button', { name: 'Select visible verified' }).click();
  await page.getByRole('tab', { name: 'Progress' }).click();
  state.labels[1].serialNumber = 'UPDATED';
  await page.getByRole('tab', { name: 'Print labels' }).click();
  await expect(page.getByText('1 employee · 1 QR label', { exact: true })).toBeVisible();
  await expect(page.getByLabel(/Select Anirudh/)).toBeChecked();
  await expect(page.getByLabel(/Select Rahul/)).not.toBeChecked();
});

test('print history filters preserve the batch across employees', async ({ page }) => {
  const printedAt = '2026-12-01T10:00:00Z';
  await start(page, { labels: [row(1), row(2, { printedAt }), row(3, { ...rahul, printedAt })] });
  await page.goto('/audits?view=labels');
  const status = page.getByLabel('Label status');
  await status.selectOption('partial');
  await expect(page.getByText('Rahul Sharma')).toHaveCount(0);
  await page.getByRole('button', { name: 'Select visible verified' }).click();
  await status.selectOption('printed');
  await expect(page.getByText('Rahul Sharma')).toBeVisible();
  await status.selectOption('selected');
  await expect(page.getByText('Anirudh Dua')).toBeVisible();
  await expect(page.getByText('1 employee · 1 QR label', { exact: true })).toBeVisible();
});

test('a missing serial cannot turn into an empty QR code', async ({page}) => {
  await start(page, { labels: [row(1, { serialNumber: '  ' }), row(2)] });
  await page.goto('/audits?view=labels');
  await page.getByRole('button', { name: 'Select visible verified', exact: true }).click();
  await page.getByRole('button', { name: 'Print Selected QR Labels' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('TV-LAP-0001');
  await expect(page.locator('.ls-tag')).toHaveText(['TV-LAP-0002']);
});
