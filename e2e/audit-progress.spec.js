import { test, expect } from '@playwright/test';

const counts = (total, verified, damaged, missing, pending) => ({ total, verified, damaged, missing, pending });
const overview = {
  counts: counts(6, 2, 1, 1, 2), completion: 66, employeeCount: 3, employeesCompleted: 1,
  employees: [
    { employeeId: 2, name: 'Anirudh Dua', email: 'a@x.test', department: 'IT', status: 'completed', auditId: 7, completedAt: '2026-12-10T10:00:00Z', auditorName: 'Auditor', counts: counts(4, 2, 1, 1, 0), completion: 100 },
    { employeeId: 3, name: 'Rahul Sharma', email: 'r@x.test', department: 'HR', status: 'not_started', auditId: null, counts: counts(1, 0, 0, 0, 1), completion: 0 },
    { employeeId: 1, name: 'Auditor', email: 'me@x.test', department: 'IT', status: 'not_started', auditId: null, counts: counts(1, 0, 0, 0, 1), completion: 0 },
  ],
};
const labels = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1, assetId: i + 1, assetTag: `TV-LAP-${1000 + i}`, name: 'Laptop', serialNumber: `S${i}`, categoryName: 'Laptop', labelSettings: {},
  result: 'verified', printedAt: null, employeeId: i + 1, employeeName: `Person ${i}`, employeeEmail: `p${i}@x.test`, status: 'completed',
}));

async function setup(page) {
  const user = { id: 1, name: 'Auditor', permissions: ['asset_audits:read', 'asset_audits:perform'] };
  const requests = [];
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  await page.route('/api/**', route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname + url.search);
    if (url.searchParams.get('format')) return route.fulfill({ body: 'file', contentType: 'application/octet-stream' });
    const data = url.pathname.endsWith('/auth/me') ? user
      : url.pathname.endsWith('/overview') ? overview
        : url.pathname.endsWith('/labels') ? labels
          : url.pathname.includes('/reports/') ? {
            title: 'Missing asset report', fileName: 'Missing_Asset_Report', total: 1,
            columns: [{ key: 'assetTag', header: 'Asset ID', width: 14 }, { key: 'checkedAt', header: 'Reported on', width: 17, type: 'datetime' }],
            rows: [{ assetTag: 'TV-LAP-0009', checkedAt: '2026-12-10T10:00:00Z', auditId: 7 }],
          } : [];
    return route.fulfill({ json: { data } });
  });
  return requests;
}

test('the dashboard shows totals, filters employees and leads to a report that downloads', async ({ page }) => {
  const requests = await setup(page);
  await page.goto('/audits');
  await page.getByRole('tab', { name: 'Progress', exact: true }).click();
  await expect(page.getByText('Audit completion: 66%')).toBeVisible();
  const list = page.getByRole('list', { name: 'Employee audit status' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  // Nobody can start an audit of their own things.
  await expect(page.getByRole('button', { name: 'Start audit for Rahul Sharma' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start audit for Auditor' })).toHaveCount(0);
  await page.getByLabel('Audit status', { exact: true }).selectOption('completed');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await page.getByLabel('Audit period').selectOption('3');
  await expect.poll(() => requests.some(url => /overview\?since=\d{4}-\d\d-\d\d$/.test(url))).toBe(true);

  await page.getByRole('button', { name: /^Missing/ }).click();
  await expect(page).toHaveURL(/view=reports&report=missing/);
  const since = new URLSearchParams(requests.find(url => url.includes('overview?since=')).split('?')[1]).get('since');
  await expect(page.getByLabel('From', { exact: true })).toHaveValue(since);
  await expect(page.getByRole('cell', { name: 'TV-LAP-0009' })).toBeVisible();
  for (const [name, extension] of [['Excel', 'xlsx'], ['PDF', 'pdf']]) {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(new RegExp(`^AssetTrack_Missing_Asset_Report_.*\\.${extension}$`));
  }
  await page.getByLabel('From', { exact: true }).fill('2026-12-02');
  await page.getByLabel('To', { exact: true }).fill('2026-12-01');
  await expect(page.getByText('The start date is after the end date.')).toBeVisible();
});

test('on a phone the print button stays clear of the navigation bar', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await setup(page);
  for (const view of ['progress', 'reports', 'labels']) {
    await page.goto(`/audits?view=${view}`);
    await expect(page.getByRole('tab', { selected: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  await page.getByRole('button', { name: 'Select visible verified', exact: true }).click();
  const button = page.getByRole('button', { name: 'Print Selected QR Labels' });
  // Reachable where it sits, without scrolling to the end of the list.
  expect(await button.evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
  await button.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Print labels' })).toBeInViewport();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
});
