import { test, expect } from '@playwright/test';

const director = { id: 1, role: 'director', name: 'Test Director' };
async function workspace(page, user = director, failures = new Set()) {
  const calls = [];
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  await page.route('/api/**', route => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(5);
    calls.push(path);
    if (failures.has(path)) return route.fulfill({ status: 500, json: { message: 'Unavailable' } });
    const data = {
      'auth/me': user,
      'dashboard/attention': { items: [{key: 'queue', title: 'Overdue tickets', severity: 'high', count: 3, link: '/tickets'}] },
      assets: url.searchParams.get('assetType') === 'client' ? [{id: 8, status:'in-use'}, {id: 9, status:'returned'}] : [
        { id: 1, status:'in-use', categoryId: 7, categoryName: 'Notebooks' },
        { id: 2, status:'available', categoryId: 7, categoryName: 'Notebooks' },
        { id: 3, status:'retired', categoryId: 7, categoryName: 'Notebooks' },
      ],
      'employees/1/assets': [{ id: 1, name: 'Notebook', serialNumber: 'ABC'.repeat(26), status: 'in-use' }],
      tickets: [{ id: 3, title: 'Keyboard replacement', status:'open', priority:'urgent', current_admin_type:'it', created_at:'2026-01-05' },
        { id: 4, title: 'Cable needed', status:'in_progress', priority:'low', created_at:'2026-01-06' },
        { id: 5, title: 'Printer fixed', status:'resolved', resolution_notes:'Replaced cartridge', created_at:'2026-01-07' }],
      'onboarding/hr-metrics': {pending_onboardings: 4, arranged_this_month: 2, assets_allocated: 6},
      onboarding: [{id: 9, requested_by: '1', status:'pending', new_hire_name:'Sam Lee', joining_date:'2026-12-10'},
        {id: 10, requested_by: 2, status:'arranged', new_hire_name:'Dana Chen', joining_date:'2026-12-12'}],
    };
    return route.fulfill({ json: { data: data[path] ?? [] } });
  });
  await page.goto('/');
  return calls;
}

test('director can compare ownership, refresh, and open each dashboard', async ({ page }) => {
  const calls = await workspace(page);
  await expect(page.locator('a[href="/inventory?ownership=client&status=returned"]')).toContainText('Returned');
  await expect(page.getByText('33% in use')).toBeVisible();
  await expect(page.locator('a[href="/inventory?ownership=client&status=in-use"]')).toContainText('1');
  await expect(page.locator('a[href="/inventory?ownership=client&status=available"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name:'Overdue tickets' })).toBeVisible();
  await page.getByRole('button', {name:'Refresh dashboard'}).click();
  await expect.poll(() => calls.filter(call => call === 'assets').length).toBe(4);
  await expect.poll(() => calls.filter(call => call === 'dashboard/attention').length).toBeGreaterThan(1);
  await page.getByRole('tab', {name:'IT admin'}).click();
  await expect(page.locator('a[href="/inventory?categoryId=7"]').first()).toContainText('Notebooks');
  expect(calls).not.toContain('employees');
  await expect(page.getByText('Inventory breakdown')).toHaveCount(0);
  await expect(page.getByRole('radiogroup', {name:'Group inventory by'})).toHaveCount(0);
  await page.getByRole('tab', {name:'HR'}).click();
  await expect(page.getByText('Sam Lee')).toBeVisible();
  await page.getByRole('radio', {name:'Completed'}).click();
  await expect(page.getByText('No completed onboarding requests')).toBeVisible();
  await page.getByRole('tab', {name:'My workspace'}).click();
  await expect(page.getByRole('button', {name:/Open ticket .*Keyboard replacement/})).toBeVisible();
  await page.getByRole('button', {name:'View details of Notebook'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('IT errors never look like healthy stock or empty queues', async ({ page }) => {
  const failures = new Set(['assets','tickets']);
  await workspace(page, {id:1,role:'admin',permissions:['assets:read','tickets:read']}, failures);
  await expect(page.getByText('Couldn’t load company assets.')).toBeVisible();
  await expect(page.getByText('Couldn’t load tickets.')).toBeVisible();
  await expect(page.getByText(/Stock levels healthy|All Clear/)).toHaveCount(0);
  failures.clear();
  await page.getByRole('button', {name:'Refresh dashboard'}).click();
  await expect(page.getByText('1 of 3 available')).toBeVisible();
  await expect(page.getByText('Keyboard replacement')).toBeVisible();
});

test('HR totals recover independently of personal requests', async ({ page }) => {
  const failures = new Set(['onboarding/hr-metrics']);
  await workspace(page,{id:1,role:'hr',permissions:['onboarding:read']},failures);
  await expect(page.getByText('Sam Lee')).toBeVisible();
  await expect(page.getByText('Couldn’t load company totals.')).toBeVisible();
  await expect(page.getByText('New Hire')).toHaveCount(0);
  failures.clear();
  await page.getByRole('button',{name:'Retry'}).click();
  await expect(page.getByText('Pending Onboardings')).toBeVisible();
});

test('employees without ticket access see personal devices only', async ({ page }) => {
  const calls = await workspace(page,{id:1,role:'employee',permissions:[]});
  await expect(page.getByRole('button', {name:'View details of Notebook'})).toBeVisible();
  await expect(page.getByText(/Report Issue|Raise Ticket|My Tickets/)).toHaveCount(0);
  expect(calls).not.toContain('tickets');
  expect(calls).not.toContain('assets');
});

test('IT priorities and inventory links open matching lists', async ({ page }) => {
  await workspace(page, {id:1,role:'admin',permissions:['assets:read','tickets:read','tickets:resolve']});
  await expect(page.getByText('Cable needed')).toBeVisible();
  await page.getByRole('button', {name:'Urgent & high'}).click();
  await expect(page.getByText('Cable needed')).toHaveCount(0);
  await expect(page.getByText('Keyboard replacement')).toBeVisible();
  await expect(page.getByRole('link', {name:'View all',exact:true})).toHaveAttribute('href', /priority=urgent_high/);
  await page.getByRole('link',{name:/Available 1/}).click();
  await expect(page).toHaveURL(/inventory\?status=available/);
});

test('HR can switch between team and personal work without gaining edit access', async ({ page }) => {
  await workspace(page, {id:1,role:'hr',permissions:['onboarding:read']});
  await expect(page.getByText('Dana Chen')).toBeVisible();
  await page.getByRole('checkbox', {name:'My requests only'}).check();
  await expect(page.getByText('Dana Chen')).toHaveCount(0);
  await expect(page.getByText('Sam Lee')).toBeVisible();
  await expect(page.getByRole('button', {name:/Edit request/})).toHaveCount(0);
  await page.getByRole('checkbox', {name:'My requests only'}).uncheck();
  await expect(page.getByText('Dana Chen')).toBeVisible();
});

test('employee review queue, serial copy and device reporting', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async value => { window.lastCopy = value; } },
  }));
  await workspace(page, {id:1, role:'employee', permissions:['tickets:read','tickets:create']});
  await page.getByRole('button', {name:'To review'}).click();
  await expect(page.getByText('Printer fixed')).toBeVisible();
  await expect(page.getByText('Keyboard replacement')).toHaveCount(0);
  await page.getByRole('button', {name:'Active',exact:true}).click();
  await expect(page.getByText('Printer fixed')).toHaveCount(0);
  await expect(page.getByText('Keyboard replacement')).toBeVisible();
  await page.getByRole('button', {name:'Copy serial number for Notebook'}).click();
  expect(await page.evaluate(() => window.lastCopy)).toBe('ABC'.repeat(26));
  await page.getByRole('button', {name:'Report Issue'}).click();
  await expect(page.getByLabel(/Which device/)).toHaveValue('1');
});
