import { test, expect } from '@playwright/test';

async function openEntry(page, permissions) {
  const user = permissions ? { id: 2, role: 'employee', permissions } : { id: 1, role: 'director' };
  const requests = [];
  const asset = { id: 77, name: 'Design laptop', serialNumber: 'SN-1', status: 'available' };
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  await page.route('/api/**', route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.slice(5);
    requests.push(req);
    const data = {
      'auth/me': user,
      categories: [{ id: 1, name: 'Laptop' }],
      locations: [{ id: 1, name: 'Bangalore', addresses: ['Office A'] }],
      employees: [{ id: 9, name: 'Alex Morgan', email: 'alex@example.com' }],
      assets: req.method() === 'POST' ? asset : [],
      'assets/77': asset,
      'assets/77/assign': asset,
    };
    return route.fulfill({ json: { data: data[path] ?? [] } });
  });
  await page.goto('/inventory/new');
  await expect(page.locator('#assetName')).toBeVisible();
  return requests;
}

async function fillDetails(page) {
  await page.locator('#assetName').fill('Design laptop');
  await page.locator('#categoryId').selectOption('1');
  await page.locator('#location').selectOption('Bangalore');
  await page.locator('#serialNumber').fill('SN-1');
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const register = page => button(page, 'Register Asset').click();
const bulk = page => page.getByRole('tab', { name: 'Bulk upload' }).click();
const upload = (page, name, content = 'category,name\nLaptop,Design') =>
  page.locator('input[accept*="csv"]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) });

test('required fields, duplicate accessories and keyboard assignment', async ({ page }) => {
  const requests = await openEntry(page);
  await register(page);
  await expect(page.locator('#assetName')).toBeFocused();
  await expect(page.getByText('Serial number is required.')).toBeVisible();
  await fillDetails(page);
  await button(page, 'Add accessory').click();
  await register(page);
  await expect(page.getByText('Enter a serial or remove this accessory.')).toBeVisible();
  const serial = page.locator('#accessory-0');
  await serial.fill(' sn-1 ');
  await register(page);
  await expect(page.getByText('Each device needs a different serial number.')).toBeVisible();
  await serial.fill(' SN-2 ');
  await page.locator('label[for=assignImmediately]').click();
  await page.locator('#employeeSearch').fill('alex');
  await page.locator('#employeeSearch').press('Enter');
  await expect(button(page, 'Change')).toBeVisible();
  expect(requests.filter(r => r.method() === 'POST')).toHaveLength(0);
  await register(page);
  await expect(page).toHaveURL(/inventory\/77$/);
  const posts = requests.filter(r => r.method() === 'POST');
  expect(posts).toHaveLength(2);
  expect(posts[0].postDataJSON().subAssets[0].serialNumber).toBe('SN-2');
  expect(posts[1].postDataJSON().employeeId).toBe(9);
});

test('registration respects permissions and recovers after a serial conflict', async ({ page }) => {
  const requests = await openEntry(page, ['assets:read','assets:create','locations:read','categories:read']);
  await expect(page.getByRole('tab', {name: 'Bulk upload'})).toHaveCount(0);
  await expect(page.locator('#assignImmediately')).toHaveCount(0);
  expect(requests.some(req => req.url().endsWith('/employees'))).toBe(false);
  await fillDetails(page);
  await page.route('**/api/assets', route => route.fulfill({status:409,json:{message:'Serial already registered'}}), {times:1});
  await register(page);
  await expect(page.getByText('Serial already registered')).toBeVisible();
  await page.locator('#serialNumber').fill('SN-3');
  await register(page);
  await expect(page).toHaveURL(/inventory\/77$/);
});

for (const excel of [false, true]) {
  const type = excel ? 'Excel' : 'CSV';
  test(type + ' checks before writing, replaces stale previews and preserves drafts', async ({page}) => {
    await openEntry(page);
    const checks = [];
    await page.route('**/api/assets/import' + (excel ? '' : '-csv') + '*', route => {
      const dryRun = new URL(route.request().url()).searchParams.get('dryRun') === 'true';
      checks.push(dryRun);
      return route.fulfill({json:{data:{dryRun, imported:1,
        skipped: excel ? ['Duplicate A'] : [{row:3,serial:'A',reason:'Duplicate A'}],
        errors:[{row:4,messages:['Unknown location']}],
        updated:excel ? ['SN-3 changed'] : [], importedAssets: excel ? [] : [{row:2,name:'Design',serial:'A55'}],
      }}});
    });
    const name = excel ? 'assets.xlsx' : 'assets.csv';
    await page.locator('#assetName').fill('Draft');
    await bulk(page);
    await upload(page, name);
    await expect(page.getByText(/Nothing has been saved yet/)).toBeVisible();
    await expect(page.getByText(/Unknown location/)).toBeVisible();
    await upload(page, 'empty.csv', '');
    await expect(page.getByText(/non-empty .csv/)).toBeVisible();
    await expect(page.getByText(/Nothing has been saved yet/)).toHaveCount(0);
    await upload(page, name);
    const confirm = page.getByRole('button',{name:/Import 1 asset/});
    await expect(confirm).toBeVisible();
    expect(checks).toEqual([true,true]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await confirm.click();
    await expect(page.getByText(/import finished/)).toBeVisible();
    expect(checks).toEqual([true,true,false]);
    await page.getByRole('tab',{name:'Single asset'}).click();
    await expect(page.locator('#assetName')).toHaveValue('Draft');
  });
}

test('manual serial capture after camera denial never submits the registration', async ({page}) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: async () => { throw new DOMException('Denied', 'NotAllowedError'); } },
  }));
  const requests = await openEntry(page);
  await fillDetails(page);
  await page.route('**/api/serial/scan/*', route => route.fulfill({status:404,json:{message:'Not found'}}));
  await button(page,'Scan').click();
  await expect(page.getByText('Camera unavailable')).toBeVisible();
  await page.getByLabel('Enter serial number').fill('USB-55');
  await page.getByLabel('Enter serial number').press('Enter');
  await expect(page.locator('#serialNumber')).toHaveValue('USB-55');
  await button(page,'Scan').click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(requests.some(r => r.method() === 'POST')).toBe(false);
});

test('a failed import requires a fresh check before another write', async ({page}) => {
  await openEntry(page);
  await bulk(page);
  const checks = [];
  await page.route('**/api/assets/import-csv*', route => {
    const dryRun = route.request().url().includes('dryRun=true');
    checks.push(dryRun);
    if (!dryRun) return route.fulfill({status:503,json:{message:'Connection lost'}});
    return route.fulfill({json:{data:{dryRun, imported:1, errors:[], skipped:[]}}});
  });
  await upload(page, 'items.csv');
  await button(page,'Import 1 asset').click();
  await expect(page.getByText(/Import could not be confirmed/)).toBeVisible();
  await expect(button(page,'Import 1 asset')).toHaveCount(0);
  await button(page,'Check again').click();
  await expect(button(page,'Import 1 asset')).toBeVisible();
  expect(checks).toEqual([true,false,true]);
});

test('pending import keeps its confirmation and blocks a second write', async ({page}) => {
  await openEntry(page);
  await bulk(page);
  let resume;
  const waitForResponse = new Promise(resolve => { resume = resolve; });
  let writes = 0;
  await page.route('**/api/assets/import-csv*', async route => {
    const dryRun = route.request().url().includes('dryRun=true');
    if (!dryRun) {
      writes++;
      await waitForResponse;
    }
    await route.fulfill({json:{data:{dryRun, imported:1, errors:[], skipped:[]}}});
  });
  await upload(page,'items.csv');
  await button(page,'Import 1 asset').click();
  try {
    await expect(page.getByText('Importing…')).toBeVisible();
    await page.getByRole('link',{name:'Go back'}).click();
    await button(page,'Stay here').click();
    await expect(page).toHaveURL(/inventory\/new$/);
  } finally {
    resume();
  }
  await expect(page.getByText(/import finished/)).toBeVisible();
  expect(writes).toBe(1);
});

test('registration survives a failed handover without creating a duplicate', async ({page}) => {
  const requests = await openEntry(page);
  await page.route('**/api/assets/77/assign', route => route.fulfill({status:409,json:{message:'Employee unavailable'}}));
  await fillDetails(page);
  await page.locator('label[for=assignImmediately]').click();
  await page.getByRole('option',{name:/Alex Morgan/}).click();
  await register(page);
  await expect(page).toHaveURL(/inventory\/77$/);
  await expect(page.getByText(/Asset created, but assigning it failed/)).toBeVisible();
  expect(requests.filter(req => req.method() === 'POST' && req.url().endsWith('/assets'))).toHaveLength(1);
});

test('a client asset is registered with its holder, never into stock', async ({page}) => {
  const requests = await openEntry(page);
  await fillDetails(page);
  await button(page, 'Client').click();
  await expect(page.locator('#employeeSearch')).toBeVisible();
  // The picker further down must not pull the page away from the details.
  await expect(page.locator('#employeeSearch')).not.toBeFocused();
  await expect(page.locator('#assignImmediately')).toHaveCount(0);
  await register(page);
  await expect(page.getByText('Select the employee receiving this client asset.')).toBeVisible();
  expect(requests.filter(r => r.method() === 'POST')).toHaveLength(0);
  await page.getByRole('option', {name: /Alex Morgan/}).click();
  await register(page);
  await expect(page).toHaveURL(/inventory\/77$/);
  const posts = requests.filter(r => r.method() === 'POST');
  expect(posts).toHaveLength(1);
  expect(posts[0].postDataJSON()).toMatchObject({ assetType: 'client', status: 'in-use', assignedTo: 9 });
});

test('a client accessory needs its device assigned', async ({page}) => {
  const requests = await openEntry(page);
  await fillDetails(page);
  await button(page, 'Add accessory').click();
  await page.locator('#accessory-0').fill('SN-2');
  await page.getByLabel('Accessory 1 ownership').selectOption('client');
  await register(page);
  await expect(page.getByText(/A client-owned accessory is not kept in stock/)).toBeVisible();
  expect(requests.filter(r => r.method() === 'POST')).toHaveLength(0);
});

test('a company device with a client accessory is created with its holder in one step', async ({page}) => {
  const requests = await openEntry(page);
  await fillDetails(page);
  await button(page, 'Add accessory').click();
  await page.locator('#accessory-0').fill('SN-2');
  await page.getByLabel('Accessory 1 ownership').selectOption('client');
  await register(page);
  const problem = page.getByText(/A client-owned accessory is not kept in stock/);
  await expect(problem).toBeVisible();
  await page.locator('label[for=assignImmediately]').click();
  await expect(problem).toHaveCount(0);
  await page.getByRole('option', {name: /Alex Morgan/}).click();
  await register(page);
  await expect(page).toHaveURL(/inventory\/77$/);
  const posts = requests.filter(r => r.method() === 'POST');
  expect(posts).toHaveLength(1);
  expect(posts[0].postDataJSON()).toMatchObject({ assetType: 'company', status: 'in-use', assignedTo: 9 });
});

test('client ownership is unavailable without permission to assign', async ({page}) => {
  await openEntry(page, ['assets:read','assets:create','locations:read','categories:read']);
  await expect(button(page, 'Client')).toBeDisabled();
});

test('new client assets inherit ownership and cancel restores the filtered inventory', async ({page}) => {
  await openEntry(page);
  await page.goto('/inventory?ownership=client&q=Lenovo');
  await page.getByRole('link',{name:'Add Asset',exact:true}).first().click();
  await expect(button(page,'Client')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#clientName')).toBeVisible();
  await button(page,'Cancel').click();
  await expect(page).toHaveURL(/inventory\?ownership=client&q=Lenovo$/);
});
