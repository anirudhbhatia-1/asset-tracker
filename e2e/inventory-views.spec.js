import { test, expect } from '@playwright/test';

async function openInventory(page, { user = { id: 1, role:'director', name:'Test Director' }, fail = false } = {}) {
  const requests = [];
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  const rows = Array.from({length:58}, (_, index) => {
    const id = index + 1;
    return {id, assetTag:'TV-LAP-' + id, name:'Laptop ' + id, categoryId:1, categoryName:'Laptop', model:'MacBook Pro 14″',
      serialNumber: id === 5 ? 'Z'.repeat(75) : 'SN-2026-' + id, assetType:'company', location:'Bangalore',
      status: id % 3 ? 'available' : 'in-use', assigneeName: id % 3 ? null : 'Alex Morgan', warrantyExpiryDate:'2027-05-01'};
  });
  await page.route('/api/**', route => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(5);
    requests.push(url);
    if (path === 'assets' && fail) {
      fail = false;
      return route.fulfill({status:503,json:{message:'Inventory unavailable'}});
    }
    const params = url.searchParams;
    const data = {
      'auth/me': user,
      stock: [
        { id: 1, name: 'USB cable', inStock: 2, totalQuantity: 10, givenOut: 8, isLowStock: true },
        { id: 2, name: 'Laptop bag', inStock: 0, totalQuantity: 5, givenOut: 5, isLowStock: true },
      ],
      locations: [{id:1, name:'Bangalore'}],
      categories: [{id:1,name:'Laptop'},{id:2,name:'Monitor'}],
      assets: rows.filter(row => (!params.has('status') || row.status === params.get('status'))
        && (!params.has('q') || row.name.includes(params.get('q')))
        && (!params.has('assetType') || row.assetType === params.get('assetType'))),
    };
    return route.fulfill({json:{data:data[path] ?? []}});
  });
  await page.goto('/inventory');
  return requests;
}

test('asset order and selection survive pagination and layout changes', async ({page}) => {
  await openInventory(page);
  await page.getByLabel('Sort assets').selectOption('name:asc');
  await expect(page.getByRole('checkbox').nth(2)).toHaveAccessibleName(/Select Laptop 2 /);
  await page.getByRole('checkbox').nth(1).check();
  await page.getByRole('button',{name:'Next page'}).first().click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByRole("checkbox").nth(1)).toHaveAccessibleName(/Select Laptop 26 /);
  await page.getByRole('checkbox').nth(1).check();
  await page.getByRole('button',{name:'Grid view'}).click();
  await expect(page.getByText('2 selected')).toBeVisible();
  await expect(page.getByText('1 on other pages')).toBeVisible();
  await page.getByRole('button',{name:'QR labels'}).click();
  await expect(page.getByRole('dialog',{name:'Print QR labels (2)'})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'List view'}).click();
  await expect(page.getByRole('checkbox').nth(1)).toBeChecked();
  await page.getByRole('button',{name:'Filters',exact:true}).click();
  await page.locator('#status-filter').selectOption('available');
  await expect(page.getByText('2 selected')).toHaveCount(0);
  await expect(page).not.toHaveURL(/page=2/);
  await expect(page.getByText('1–25 of 39 assets')).toBeVisible();
});

test('literal all search and clear keep the ownership view', async ({page}) => {
  const requests = await openInventory(page);
  await page.getByRole('radio',{name:'All', exact:true}).click();
  await page.getByRole('searchbox').fill('all');
  await expect(page).toHaveURL(/q=all/);
  await expect.poll(() => requests.some(url => url.searchParams.get('q') === 'all')).toBe(true);
  await page.getByRole('button',{name:'Clear all',exact:true}).click();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page).toHaveURL(/ownership=all$/);
});

test('read-only inventory recovers without requesting restricted metadata', async ({page}) => {
  const requests = await openInventory(page, {user:{id:2,role:'employee',permissions:['assets:read']},fail:true});
  await expect(page.getByRole('alert')).toContainText('Inventory unavailable');
  await expect(page.getByText(/No assets/)).toHaveCount(0);
  await page.getByRole('button',{name:'Retry'}).click();
  await expect(page.getByText('1–25 of 58 assets')).toBeVisible();
  await page.getByRole('button',{name:'Filters',exact:true}).click();
  await expect(page.locator('#status-filter')).toBeVisible();
  await expect(page.getByRole('button',{name:'Import Excel'})).toHaveCount(0);
  expect(requests.some(url => /\/(categories|locations)$/.test(url.pathname))).toBe(false);
});

test('stock filters combine with search and reset together', async ({page}) => {
  await openInventory(page);
  await page.getByRole('tab', {name: 'Bulk items'}).click();
  const level = page.getByLabel('Stock availability');
  await level.selectOption('low');
  await expect(page.getByText('1 of 2 bulk item types')).toBeVisible();
  await page.getByRole('searchbox', {name: /Search bulk items/}).fill('bag');
  await page.getByRole('button', {name: 'Clear filters'}).click();
  await expect(page.getByText('2 of 2 bulk item types')).toBeVisible();
  await level.selectOption('out');
  await expect(page.getByText('Laptop bag', {exact:true}).filter({visible:true})).toBeVisible();
  await expect(page.getByRole('button', {name:'Assign', exact:true})).toBeDisabled();
});

const sample = {
  id: 26, assetTag: 'TV-ACC-0199', serialNumber: 'SN'.repeat(42),
  name: 'Lenovo Lenovo 130 Wireless mouse', model: 'Lenovo 130 Wireless mouse',
  assetType: 'company', categoryName: 'Keyboard & Mouse', status: 'available',
  notes: 'Check receiver', processor: 'Sample chip', costCents: null, location: 'Former office',
  history: [{id:1,eventType:'created',eventAt:'2026-12-07T11:10:00Z',note:'Imported via Excel',performedBy:'Director'}],
};

test('asset details preserve filters, protect drafts, and only save changed fields', async ({page}) => {
  const requests = await openInventory(page);
  let patch;
  await page.route('**/api/assets/26', route => {
    if (route.request().method() === 'PATCH') patch = route.request().postDataJSON();
    return route.fulfill({ json: { data: {...sample,...patch} } });
  });
  await page.route('**/api/assets?*parentId=*', route => route.fulfill({json:{data:[]}}));
  await page.getByLabel('Sort assets').selectOption('name:asc');
  await page.getByRole('button',{name:'Next page'}).first().click();
  await page.getByRole('link',{name:/Laptop 26/}).first().click();
  await expect(page.getByRole('heading',{name:sample.model,exact:true})).toBeVisible();
  await expect(page.getByText('₹0.00')).toHaveCount(0);
  await expect(page.getByText('Imported via Excel')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByText('Specifications',{exact:true}).click();
  await expect(page.getByText('Sample chip')).toBeVisible();
  await page.getByRole('button',{name:'QR label'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Edit details'}).click();
  await expect(page.getByLabel('Office location')).toHaveValue('Former office');
  await page.getByLabel('Operational and audit notes').fill('Updated note');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Keep editing'}).click();
  await page.getByRole('button',{name:'Save changes'}).click();
  await expect(page.locator('dd').filter({hasText:'Updated note'})).toBeVisible();
  expect(patch).toEqual({notes:'Updated note'});
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect.poll(() => requests.filter(url => url.pathname.endsWith('/findings')).length).toBeGreaterThanOrEqual(3);
  await page.getByRole('link',{name:'Back to Inventory'}).click();
  await expect(page).toHaveURL(/sort=name.*page=2/);
});

test('asset retry, denied clipboard and linked navigation respect read-only permissions', async ({page}) => {
  await openInventory(page,{user:{id:2,role:'employee',permissions:['assets:read']}});
  await page.route('**/api/assets?*parentId=*', route => route.fulfill({json:{data:[]}}));
  await page.route('**/api/assets/26', route => route.fulfill({json:{data:{...sample,parentId:5,parentAssetName:'Parent laptop'}}}));
  const offline = route => route.fulfill({status:503,json:{message:'Offline'}});
  await page.route('**/api/assets/26', offline);
  await page.route('**/api/assets/5', route => route.fulfill({json:{data:{...sample,id:5,name:'Parent laptop',notes:null}}}));
  await page.goto('/inventory/26');
  await expect(page.getByText('Offline')).toBeVisible();
  await page.unroute('**/api/assets/26', offline);
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.getByRole('button',{name:'Edit details'})).toHaveCount(0);
  await page.evaluate(() => Object.defineProperty(navigator,'clipboard',{value:undefined}));
  await page.getByRole('button',{name:'Copy Asset ID'}).click();
  await expect(page.getByText(/Clipboard unavailable/)).toBeVisible();
  await page.getByRole('link',{name:'Parent laptop'}).click();
  await expect(page.getByRole('heading',{name:'Parent laptop'})).toBeVisible();
  await expect(page.getByText('Check receiver')).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Back to Inventory'})).toHaveAttribute('href','/inventory');
});

test('client assets keep ownership and cannot be reassigned after return', async ({page}) => {
  await openInventory(page);
  const client = {...sample, assetType:'client', clientName:'Example Co', status:'in-use',
    assignedTo:7, assigneeName:'Alex Morgan', assigneeEmail:'long'.repeat(20)+'@example.com'};
  await page.route('**/api/assets?*parentId=*', route => route.fulfill({json:{data:[]}}));
  await page.route('**/api/assets/26', route => route.fulfill({json:{data:client}}));
  await page.route('**/api/assets/26/return', route => route.fulfill({json:{data:{...client,status:'returned',assignedTo:null}}}));
  await page.goto('/inventory/26');
  await page.getByRole('button',{name:'Edit details'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel('Ownership')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Return to Client'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button',{name:'Confirm Return'}).click();
  await expect(page.getByText(/can’t be assigned again/)).toBeVisible();
  await expect(page.getByRole('button',{name:/Assign to Employee|Reassign Asset|Retire Asset|Delete permanently/})).toHaveCount(0);
});

test('quick edits compare conflicting notes and preserve unrelated changes', async ({ page }) => {
  await openInventory(page);
  let record = { ...sample, revision: '1' };
  const writes = [];
  await page.route('**/api/assets/26', route => {
    if (route.request().method() === 'PATCH') {
      const data = route.request().postDataJSON();
      writes.push(data);
      if (data.revision !== record.revision) return route.fulfill({ status: 409, json: { reason: 'ASSET_CHANGED' } });
      record = { ...record, ...data, revision: '3' };
    }
    return route.fulfill({ json: { data: record } });
  });
  await page.goto('/inventory/26');
  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.getByLabel('Operational and audit notes').fill('Reviewed offline');
  record = { ...record, notes: 'Checked by Alex', location: 'Delhi', revision: '2' };
  await page.getByRole('button', { name: 'Save changes' }).click();
  const review = page.getByRole('dialog', { name: 'This asset changed' });
  await expect(review).toContainText('Checked by Alex');
  await expect(review).toContainText('Reviewed offline');
  await review.getByRole('button', { name: 'Apply my changes' }).click();
  await expect(review).toBeHidden();
  await expect(page.locator('dd').filter({ hasText: 'Reviewed offline' })).toBeVisible();
  expect(writes).toEqual(['1', '2'].map(revision => ({ revision, notes: 'Reviewed offline' })));
  expect(record.location).toBe('Delhi');
});
