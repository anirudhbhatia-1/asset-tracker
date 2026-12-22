import { test, expect } from '@playwright/test';

const director = { id:1, name:'Aditi Rao', role:'director' };
const permissionsCatalog = [
  {key:'tickets:read', module:'tickets', description:'View tickets'},
  {key:'tickets:resolve', module:'tickets', description:'Resolve tickets'},
  {key:'assets:read', module:'assets', description:'View inventory'},
];
async function setup(page, user = director) {
  const records = {
    'auth/me': user,
    roles:[
      {id:1,name:'Director',description:'Full workspace access',isDirector:true,isSystem:true,activeUserCount:2},
      {id:2,name:'Support',description:'Handles incoming service requests',activeUserCount:6,permissions:[permissionsCatalog[0]],adminType:'it'},
      {id:3,name:'Auditor',activeUserCount:0,permissions:[permissionsCatalog[2]]},
    ],
    categories:[{id:1,name:'Laptop',description:'Employee laptops',assetCount:22,tagPrefix:'LAP',badgeChar:'L',color:'#6366f1'},
      {id:2,name:'USB hub',assetCount:0,tagPrefix:'HUB',badgeChar:'U',color:'#10b981'}],
    locations:[{id:1,name:'Bengaluru',addresses:['12 Market Road','24 Park Lane']},{id:2,name:'Delhi',addresses:'[null,42]'}],
    audit:[{id:1,eventType:'employee.created',targetName:'Amit Jain',actorName:'Aditi Rao',createdAt:'2026-10-15T12:00:00Z'}],
  };
  await page.addInitScript(account => {
    sessionStorage.setItem('token','test');
    sessionStorage.setItem('user', JSON.stringify(account));
  },user);
  await page.route('/api/**', route => {
    const path = new URL(route.request().url()).pathname.slice(5);
    return route.fulfill({json:{data:records[path] || [],permissionsCatalog}});
  });
  return records;
}

test('role search limits bulk selection and protects unsupported permissions', async ({page}) => {
  await setup(page,{id:4,role:'admin',roleId:2,permissions:['roles:read','roles:manage','tickets:read','tickets:resolve']});
  await page.goto('/settings/roles');
  await expect(page.getByLabel('View role permissions for Support')).toBeVisible();
  await page.getByLabel('View role permissions for Director').click();
  await expect(page.getByRole('checkbox').first()).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Create role'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(/View inventory/)).toBeDisabled();
  await dialog.getByLabel('Role name').fill('Help desk');
  await dialog.getByLabel('Find permissions').fill('Resolve');
  await dialog.getByText('Select matches').click();
  await dialog.getByRole('button',{name:'Create role'}).click();
  await expect(dialog.getByRole('alert')).toContainText('Choose a support queue');
  await dialog.getByLabel('Default support queue').selectOption('it');
  const post = page.waitForRequest(req=>req.method()==='POST' && req.url().endsWith('/roles'));
  await dialog.getByRole('button',{name:'Create role'}).click();
  expect((await post).postDataJSON()).toMatchObject({name:'Help desk',permissionKeys:['tickets:resolve'],adminType:'it'});
});

test('addresses support duplicate checks, draft recovery and save', async ({page}) => {
  await setup(page);
  await page.goto('/settings/locations');
  await page.getByLabel('Manage addresses for Bengaluru').click();
  await page.getByLabel('Address 2',{exact:true}).fill('12 MARKET road');
  await expect(page.getByRole('alert')).toContainText('duplicate');
  await page.keyboard.press('Escape');
  await page.getByText('Keep editing').click();
  await page.getByLabel('Address 2',{exact:true}).fill(' New street ');
  const update = page.waitForRequest(req=>req.method()==='PUT');
  await page.getByText('Save changes').click();
  expect((await update).postDataJSON()).toEqual({addresses:['12 Market Road','New street']});
});

test('category save refreshes the list and deletion failures are recoverable', async ({page}) => {
  const data = await setup(page);
  await page.route('**/api/categories/2', route => {
    if (route.request().method()==='DELETE') return route.fulfill({status:409,json:{message:'Category in use'}});
    data.categories[1].name = route.request().postDataJSON().name;
    return route.fulfill({json:{data:data.categories[1]}});
  });
  await page.goto('/settings/categories');
  await expect(page.getByLabel('Delete category Laptop')).toHaveCount(0);
  await page.getByLabel('Edit category USB hub').click();
  await page.getByLabel('Category Name').fill('Dock');
  await page.getByText('Save Category').click();
  await expect(page.getByRole('heading',{name:'Dock'})).toBeVisible();
  await page.getByLabel('Delete category Dock').click();
  await page.getByRole('dialog').getByRole('button',{name:'Delete category'}).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Category in use');
  await page.getByText('Cancel').click();
  await expect(page.getByRole('heading',{name:'Dock'})).toBeVisible();
});

test('access history hides stale results and supports reset and details', async ({page}) => {
  await setup(page,{id:3,role:'admin',permissions:['audit:read']});
  await page.goto('/settings');
  await expect(page.getByText('People',{exact:true}).last()).toBeVisible();
  await page.getByRole('button',{name:/Show details/}).click();
  await expect(page.getByText('employee.created')).toBeVisible();
  await page.getByLabel('From',{exact:true}).fill('2026-10-16');
  await page.getByLabel('To',{exact:true}).fill('2026-10-12');
  await expect(page.getByRole('alert')).toContainText('after');
  await expect(page.getByText('employee.created')).toHaveCount(0);
  await page.getByRole('button',{name:'Clear filters'}).click();
  await expect(page.getByRole('button',{name:/Show details/})).toBeVisible();
});

test('editing only a role description preserves permission assignments', async ({page}) => {
  await setup(page);
  await page.goto('/settings/roles');
  await page.getByLabel('Edit role permissions for Support').click();
  await page.getByLabel('Description').fill('Internal help desk');
  const update = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith('/roles/2'));
  await page.getByText('Save changes').click();
  expect((await update).postDataJSON()).toEqual({description:'Internal help desk'});
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('narrow settings stay usable with long names and limited access', async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  const data = await setup(page,{id:7,role:'admin',permissions:['roles:read','locations:read','categories:read']});
  data.categories[0].name = 'Long'.repeat(25);
  data.roles[0].name = 'Director'.repeat(12);
  for (const section of ['roles','categories','locations']) {
    await page.goto('/settings/'+section);
    await expect(page.locator('main section li').first()).toBeVisible();
    await expect(page.getByRole('link',{name:'Access history'})).toHaveCount(0);
    await expect(page.locator('main section').getByRole('button',{name:/^(Add|Create|Delete|Edit|Manage)/})).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
});
