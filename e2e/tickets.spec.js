import { test, expect } from '@playwright/test';

const employee = { id: 7, name: 'Aditi Sharma', role: 'employee', permissions: ['tickets:read', 'tickets:create'] };
const admin = { id: 1, name: 'Sam Shah', role: 'admin', adminType: 'it',
  permissions: ['tickets:read', 'tickets:create', 'tickets:update', 'tickets:resolve', 'assets:read'] };
const base = {
  id: 41, type: 'request', title: 'Second monitor for design reviews', description: 'A 24 inch display for the studio',
  employee_id: 7, employee_name: employee.name, employee_department: 'Design', employee_email: 'aditi@example.test',
  status: 'open', priority: 'high', current_admin_type: 'it', created_at: new Date().toISOString(),
};
const rows = [
  base,
  { ...base, id: 42, type: 'issue', title: 'VPN disconnects on calls', description: 'The connection drops after five minutes', priority: 'urgent', status: 'in_progress' },
  { ...base, id: 43, title: 'Access to payroll', employee_name:'Maya Rao', employee_id: 12, current_admin_type: 'hr', priority: 'medium' },
  { ...base, id: 44, title: 'Replacement keyboard', priority: 'low', status: 'resolved', resolution_notes: 'Ready at reception.' },
];

async function setup(page, user = admin) {
  const calls = [];
  let tickets = rows.map(t => ({ ...t }));
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  await page.route('/api/**', route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.slice(5);
    const scope = url.searchParams.get('scope');
    const id = Number(path.split('/')[1]);
    const ticket = tickets.find(t => t.id === id);
    let data = [];
    if (path === 'auth/me') data = user;
    if (path === 'categories') data = [{ id: 16, name: 'Monitor' }];
    if (path === 'assets/available') data = [{ id: 52, name: 'Display', assetTag: 'TV-MON-0052' }];
    if (path === 'tickets') {
      data = tickets.filter(t => user.role === 'employee' || scope === 'my_tickets' ? t.employee_id === user.id
        : scope === 'all' || user.role === 'director' || t.current_admin_type === user.adminType);
    }
    if (path === 'tickets/' + id) data = ticket;
    if (req.method() === 'POST' && path === 'tickets') {
      data = { ...base, ...req.postDataJSON(), id: 45, current_admin_type: req.postDataJSON().targetAdminType };
      tickets = [data, ...tickets];
      calls.push(req.postDataJSON());
    }
    if (req.method() === 'PATCH' && ticket) {
      const body = req.postDataJSON() || {};
      calls.push({ path, ...body });
      if (path.endsWith('/transfer')) ticket.current_admin_type = body.targetAdminType;
      else ticket.status = body.status || (path.endsWith('/reopen') ? 'open' : 'closed');
      data = ticket;
    }
    return route.fulfill({ json: { data } });
  });
  return calls;
}

test('queue scope, team and multi-word filters work together', async ({ page }) => {
  await setup(page);
  await page.goto('/tickets');
  await expect(page.getByText('2 tickets shown')).toBeVisible();
  await page.getByLabel('Ticket queue', { exact: true }).selectOption('all');
  await expect(page.getByText('3 tickets shown')).toBeVisible();
  await page.getByLabel('Filter by team').selectOption('hr');
  await page.getByLabel('Search tickets').fill('payroll maya');
  await expect(page).toHaveURL(/q=payroll/);
  await page.getByRole('button', { name: /Open ticket TK-0043/ }).click();
  await expect(page.getByRole('dialog').getByText('Update ticket')).toHaveCount(0);
  await expect(page).toHaveURL(/ticket=43/);
  await page.keyboard.press('Escape');
  await expect(page.getByText('1 ticket shown')).toBeVisible();
});

test('a failed device lookup leaves the form usable and a new request opens its receipt', async ({ page }) => {
  const calls = await setup(page, employee);
  await page.route('/api/employees/7/assets', r => r.fulfill({ status: 500, json: {} }));
  await page.goto('/tickets?new=1');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/Couldn’t load devices/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Submit Ticket' }).click();
  await expect(dialog.getByText('Enter a short title for the ticket.')).toBeVisible();
  await dialog.getByLabel('Title').fill('  Need an extra display ');
  await dialog.getByText('Make a request').click();
  await expect(dialog.getByLabel('Goes to')).toHaveValue('hardware');
  await dialog.getByLabel('What do you need? (optional)').fill('Monitor');
  await expect(page.locator('#ticket-new-category-options option')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Submit Ticket' }).click();
  await expect(page.getByRole('dialog', { name: 'TK-0045' })).toBeVisible();
  expect(calls).toEqual([{ title: 'Need an extra display', priority: 'medium', type: 'request', categoryId: 16, targetAdminType: 'hardware' }]);
});

test('history retries, notes survive Escape and assignment is explicit', async ({ page }) => {
  const calls = await setup(page);
  await page.route('/api/tickets/41/history', r => r.fulfill({ status: 500, json: {} }));
  await page.goto('/tickets?ticket=41');
  const dialog = page.getByRole('dialog', { name: 'TK-0041' });
  await expect(dialog.getByText(/Couldn’t load the timeline/)).toBeVisible();
  await page.unroute('/api/tickets/41/history');
  await dialog.getByText('Retry').click();
  await expect(dialog.getByText('No activity recorded yet.')).toBeVisible();
  await dialog.getByLabel('Status', { exact: true }).selectOption('resolved');
  await expect(dialog.getByLabel(/Hand out an asset/)).toBeEnabled();
  await dialog.getByLabel(/Hand out an asset/).selectOption('52');
  await dialog.getByLabel(/Notes for/).fill('Delivered');
  await page.keyboard.press('Escape');
  await page.getByText('Keep editing').click();
  await expect(dialog.getByLabel(/Notes for/)).toHaveValue('Delivered');
  await dialog.getByText('Assign & resolve').click();
  await expect(dialog).toHaveCount(0);
  expect(calls).toEqual([{ path: 'tickets/41', expectedStatus: 'open', status: 'resolved', resolvedAssetId: 52, resolutionNotes: 'Delivered' }]);
});

test('transfer removes a ticket from the team and is unavailable after resolution', async ({ page }) => {
  const calls = await setup(page);
  await page.goto('/tickets?ticket=41');
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Transfer', { exact: true }).click();
  await dialog.getByLabel('Transfer to').selectOption('hardware');
  await dialog.getByLabel('Reason').fill('   ');
  await dialog.getByText('Confirm Transfer').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('Reason').fill('Equipment needed');
  await dialog.getByText('Confirm Transfer').click();
  await expect(page.getByText('1 ticket shown')).toBeVisible();
  expect(calls).toEqual([{ path: 'tickets/41/transfer', targetAdminType: 'hardware', note: 'Equipment needed' }]);
  await page.goto('/tickets?ticket=44');
  await expect(dialog.getByText('Update ticket')).toBeVisible();
  await expect(dialog.getByText('Transfer', { exact: true })).toHaveCount(0);
});

for (const action of ['confirm-close', 'reopen']) {
  test('owner can ' + action, async ({ page }) => {
    const calls = await setup(page, employee);
    await page.goto('/tickets?ticket=44');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Ready at reception.')).toBeVisible();
    if (action === 'reopen') {
      await dialog.getByText('Reopen Ticket').click();
      await page.getByLabel(/Reason for reopening/).fill('Still unavailable');
      await page.keyboard.press('Escape');
      await page.getByText('Keep editing').click();
      await page.getByRole('button', { name: 'Reopen', exact: true }).click();
    } else await dialog.getByText('Confirm Resolution').click();
    await expect(dialog).toHaveCount(0);
    expect(calls[0].path).toBe('tickets/44/' + action);
  });
}

test('director can return from personal tickets and read long text on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem('assettrack-theme', 'dark'));
  await setup(page, { ...admin, role: 'director' });
  const long = 'Example'.repeat(50);
  await page.route('/api/tickets?scope=my_tickets', route => route.fulfill({ json: { data: [
    { ...base, employee_id: 1, employee_name: long, description: long, title: long },
  ] } }));
  await page.goto('/tickets?view=my_tickets');
  await page.getByRole('button', { name: /Open ticket TK-0041/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Save Changes')).toBeInViewport();
  expect(await dialog.locator('.dialog-content').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.keyboard.press('Escape');
  await page.getByLabel('Ticket queue', { exact: true }).selectOption('all');
  await expect(page.getByText('3 tickets shown')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('HR can retry a failed update without losing the entered notes', async ({ page }) => {
  const calls = await setup(page, { ...admin, role: 'hr', adminType: 'hr' });
  await page.route('/api/tickets/43', route => route.fulfill({ status: 409, json: { message: 'Please retry this change.' } }), { times: 1 });
  await page.goto('/tickets?ticket=43');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Notes for/).fill('Follow up on Monday');
  await dialog.getByText('Save Changes').click();
  await expect(dialog.getByRole('alert')).toContainText('Please retry');
  await expect(dialog.getByLabel(/Notes for/)).toHaveValue('Follow up on Monday');
  await dialog.getByText('Save Changes').click();
  await expect(dialog).toHaveCount(0);
  expect(calls).toEqual([{ path: 'tickets/43', expectedStatus: 'open', resolutionNotes: 'Follow up on Monday' }]);
});

test('ticket filters stay together at phone, tablet and desktop widths', async ({ page }) => {
  await setup(page, { ...admin, role: 'director' });
  await page.goto('/tickets?status=all');
  const filters = page.getByRole('group', { name: 'Ticket filters' });
  await expect(page.getByText('4 tickets shown')).toBeAttached();
  for (const width of [320, 390, 768, 960, 1023, 1024, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    // The sidebar slides in and out when the viewport crosses its breakpoint.
    await expect.poll(() => filters.locator('label').evaluateAll(labels =>
      new Set(labels.map(el => el.getBoundingClientRect().top)).size), { message: 'Filter row at ' + width }).toBe(1);
    const bounds = await filters.locator('label').evaluateAll(elements => elements.map(el => {
      return el.getBoundingClientRect().width;
    }));
    expect(bounds).toHaveLength(3);
    expect(Math.max(...bounds)).toBeLessThan(180);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});
