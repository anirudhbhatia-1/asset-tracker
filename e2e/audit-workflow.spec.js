import { test, expect } from '@playwright/test';

const people = [
  { id: 2, name: 'Aditi Sharma', email: 'aditi@company.test', department: 'Engineering', assetCount: 1, stockCount: 0 },
  { id: 3, name: 'Aditi Sharma', email: 'aditi.s@company.test', department: 'Operations', assetCount: 2, stockCount: 1, openAuditId: 9 },
  { id: 4, name: 'Bhavna Roy', email: 'bhavna@company.test', department: 'Design', assetCount: 0, stockCount: 0 },
  ...Array.from({ length: 135 }, (_, n) => ({
    id: n + 10, name: 'Chirag Kapoor', email: `chirag.${n}@company.test`, department: 'Finance', assetCount: 2, stockCount: 1,
  })),
];

async function setup(page, directory = people) {
  const user = { id: 1, name: 'Auditor', permissions: ['asset_audits:read', 'asset_audits:perform', 'employees:read'] };
  const audit = {
    id: 9, employeeId: 3, employeeName: people[1].name, employeeEmail: people[1].email, employeeDepartment: 'Operations',
    status: 'in_progress', counts: { total: 1, pending: 1 }, startedAt: '2026-12-01T00:00:00Z', startedByName: user.name,
    items: [{ id: 5, assetId: 27, assetTag: 'TV-LAP-0027', kind: 'asset', name: 'Laptop', serialNumber: 'SN-123', stillHeld: true, serialMatchesInventory: true, result: 'pending' }],
  };
  const starts = [];
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  await page.route('/api/**', route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    let data = [];
    if (path === '/api/auth/me') data = user;
    if (path === '/api/employees') data = [people[1]];
    if (path === '/api/asset-audits/candidates') {
      const employeeId = url.searchParams.get('employeeId');
      data = employeeId ? directory.filter(p => String(p.id) === employeeId) : directory;
    }
    if (path === '/api/asset-audits' && request.method() === 'GET') data = [audit];
    if (path === '/api/asset-audits' && request.method() === 'POST') {
      const body = request.postDataJSON();
      starts.push(body);
      Object.assign(audit, { employeeId: body.employeeId, employeeDepartment: 'Engineering', employeeEmail: people[0].email });
      data = audit;
    }
    if (path.startsWith('/api/asset-audits/9')) {
      if (path.endsWith('/items/5')) {
        Object.assign(audit.items[0], request.postDataJSON());
        audit.counts = { total: 1, pending: 0, verified: 1 };
      }
      if (path.endsWith('/complete')) audit.status = 'completed';
      data = audit;
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto('/audits');
  await expect(page.getByRole('list', { name: 'Asset audits' })).toBeVisible();
  await page.getByRole('button', { name: 'Start audit' }).click();
  return starts;
}

test('choose an employee, review the checklist, save a finding and complete the audit', async ({ page }) => {
  const starts = await setup(page);
  const search = page.getByRole('combobox');
  await expect(page.getByText(`${people.length} people`)).toBeVisible();
  await search.fill('chirag.134@');
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await search.fill('unknown');
  await expect(page.getByText('No matching employees')).toBeVisible();
  await search.fill('engineering aditi');
  await search.press('Enter');
  await expect(page.getByText('1 asset', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Opening note', exact: true }).fill('Quarterly review');
  await page.getByRole('button', { name: 'Change' }).click();
  await search.fill('bhavna');
  await page.getByRole('option').click();
  await expect(page.getByText(/Nothing is assigned/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Opening note', exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Change' }).click();
  await search.fill('aditi@');
  await page.getByRole('option').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start audit' }).click();
  await page.getByRole('button', { name: 'Check next (1)' }).click();
  expect(starts).toEqual([{ employeeId: 2, note: 'Quarterly review' }]);
  const draft = page.getByRole('textbox', { name: 'Remark', exact: true });
  await draft.fill('Remove this');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Check next (1)' }).click();
  await expect(draft).toHaveValue('');
  await draft.fill('Seen at desk');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(draft).toHaveValue('Seen at desk');
  await page.getByRole('button', { name: 'Save finding' }).click();
  await page.getByRole('button', { name: 'Complete audit' }).click();
  await expect(page.getByLabel('Overall remark')).toBeInViewport();
  await page.getByLabel('Overall remark').fill('All checked');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Complete audit' }).click();
  await expect(page.getByLabel('Overall remark')).toHaveValue('All checked');
  await page.getByRole('button', { name: 'Confirm & complete' }).click();
  await expect(page.getByRole('dialog').getByText('Completed', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print QR labels (1)' })).toBeVisible();
});

test('keyboard selection resumes the correct audit without creating a duplicate', async ({ page }) => {
  const starts = await setup(page);
  const search = page.getByRole('combobox');
  await search.fill('aditi');
  await search.press('ArrowDown');
  await search.press('Enter');
  await page.getByRole('button', { name: 'Resume audit' }).click();
  await expect(page.getByRole('button', { name: 'Check Laptop' })).toBeVisible();
  expect(starts).toHaveLength(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Check Laptop' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('searchbox', { name: 'Search audits' }).fill('no match');
  await page.getByRole('button', { name: 'Clear search' }).click();
  const list = page.getByRole('list', { name: 'Asset audits' });
  await expect(list).toBeVisible();
  expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('failed directory load retries and a concurrent audit can be resumed', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.route('/api/asset-audits/candidates', route => route.fulfill({ status: 500, json: {} }), { times: 1 });
  await page.getByRole('button', { name: 'Start audit' }).click();
  await page.getByRole('button', { name: 'Retry' }).click();
  await page.getByRole('option').first().click();
  await page.route('/api/asset-audits', route => route.fulfill({ status: 409, json: { details: { auditId: 9 } } }), { times: 1 });
  await page.getByRole('dialog').getByRole('button', { name: 'Start audit' }).click();
  await page.getByRole('button', { name: 'Resume audit' }).click();
  await expect(page.getByRole('button', { name: 'Check Laptop' })).toBeVisible();
});

test('the Employees shortcut keeps the target fixed and resumes their open audit', async ({ page }) => {
  await setup(page);
  await page.goto('/employees');
  await page.getByRole('button', { name: 'More actions for Aditi Sharma' }).click();
  const request = page.waitForRequest(req => req.url().includes('/asset-audits/candidates?employeeId=3'));
  await page.getByRole('menuitem', { name: 'Start an asset audit for Aditi Sharma' }).click();
  await request;
  await expect(page.getByRole('dialog').getByText('aditi.s@company.test')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('combobox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Resume audit' }).click();
  await expect(page).toHaveURL(/audits\?audit=9/);
  await expect(page.getByRole('button', { name: 'Check Laptop' })).toBeVisible();
});

test('long names, short screens and dark mode keep actions accessible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem('assettrack-theme', 'dark'));
  await setup(page, [{ ...people[0], name: 'Aditi Sharma Krishnamurthy', email: 'aditi.sharma.krishnamurthy@acmecompany.test' }]);
  await expect(page.getByRole('option').first()).toBeInViewport();
  await page.getByRole('option').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Start audit' })).toBeInViewport();
  await page.getByRole('textbox', { name: 'Opening note', exact: true }).fill('Draft');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByRole('textbox', { name: 'Opening note', exact: true })).toHaveValue('Draft');
  await dialog.getByRole('button', { name: 'Start audit' }).click();
  await page.getByRole('button', { name: 'Check next (1)' }).click();
  expect(await dialog.evaluate(el => ({
    overflow: el.scrollWidth - el.clientWidth, scroll: el.scrollTop,
    headingVisible: el.querySelector('h2').getBoundingClientRect().top >= el.getBoundingClientRect().top,
  }))).toEqual({ overflow: 0, scroll: 0, headingVisible: true });
});

test('retry a checklist in place and find a device by partial serial', async ({ page }) => {
  await setup(page);
  await page.route('/api/asset-audits/9', route => route.fulfill({ status: 500, json: {} }));
  await page.goto('/audits?audit=9');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Retry' })).toBeVisible();
  await page.unroute('/api/asset-audits/9');
  await dialog.getByRole('button', { name: 'Retry' }).click();
  const search = dialog.getByLabel(/Find an item/);
  await search.fill('unknown');
  await expect(dialog.getByText('No matching items.')).toBeVisible();
  await search.fill('sn-12');
  await dialog.getByRole('button', { name: 'Check Laptop' }).click();
  await expect(dialog.getByRole('button', { name: 'Save finding' })).toBeVisible();
});

test('check next reveals a pending device even from the issues filter', async ({ page }) => {
  await setup(page);
  await page.route('/api/asset-audits/9', route => route.fulfill({ json: { data: {
    id: 9, employeeId: 3, employeeName: people[1].name, status: 'in_progress',
    counts: { total: 2, pending: 1, missing: 1 },
    items: [
      { id: 1, kind: 'asset', name: 'Monitor', assetTag: 'TV-1', result: 'missing' },
      { id: 2, kind: 'asset', name: 'Keyboard', assetTag: 'TV-2', result: 'pending' },
    ],
  } } }));
  await page.goto('/audits?audit=9');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^Issues/ }).click();
  await expect(dialog.getByText('Monitor', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Keyboard', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Check next (1)' }).click();
  await expect(dialog.getByRole('button', { name: 'Save finding' })).toBeVisible();
});

test('a remote cancellation leaves an unsaved finding available to copy', async ({ page }) => {
  await setup(page);
  await page.goto('/audits?audit=9');
  await page.getByRole('button', { name: 'Check next (1)' }).click();
  await page.getByRole('textbox', { name: 'Remark', exact: true }).fill('Draft from the desk');
  await page.route('/api/asset-audits/9/items/5', route => route.fulfill({ status: 409, json: { message: 'Already cancelled' } }));
  await page.route('/api/asset-audits/9', route => route.fulfill({ json: { data: {
    id: 9, employeeId: 3, employeeName: people[1].name, status: 'cancelled',
    counts: { total: 1, pending: 1 }, items: [{ id: 5, kind: 'asset', name: 'Laptop', result: 'pending' }],
  } } }));
  await page.getByRole('button', { name: 'Save finding' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Draft from the desk' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save finding' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Dismiss draft' }).click();
  await expect(page.getByText(/Draft from the desk/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Complete audit' })).toHaveCount(0);
});
