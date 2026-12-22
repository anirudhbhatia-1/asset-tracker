import { test, expect } from '@playwright/test';

const people = [
  { id: 7, name: 'Aditi Sharma', email: 'aditi.sharma@example.test', department: ' Design ', workMode: 'hybrid',
    location: 'Mumbai', address: 'North wing', hasLogin: true, roleId: 4, role: 'employee' },
  { id: 9, name: 'Karan Jain', email: 'karan.jain@example.test', department: 'Engineering', workMode: 'remote' },
  { id: 11, name: 'Priya Patel', email: 'priya.patel@example.test', department: 'Operations', location: 'Delhi', hasLogin: true, role: 'hr' },
];

async function setup(page, user = { id: 1, role: 'director', name: 'Test Director' }) {
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  const data = {
    'auth/me': user, employees: people, locations: [
      { name: 'Mumbai', addresses: '["North wing"]' }, { name: 'Delhi', addresses: 'broken' },
    ], roles: [{id: 4, name: 'Employee'}, {id: 2, name: 'Admin'}],
  };
  await page.route('/api/**', route => route.fulfill({ json: { data: data[new URL(route.request().url()).pathname.slice(5)] || [] } }));
}

test('filter combinations, sorting and read-only profile retry', async ({ page }) => {
  await setup(page, {id: 4, name: 'Reader', role: 'employee', permissions: ['employees:read']});
  let failed = true;
  await page.route('/api/employees/7/assets', route => failed
    ? route.fulfill({status: 400, json: {message:'Unavailable'}})
    : route.fulfill({json: {data: [{id:1, name:'Design laptop'}]}}));
  await page.goto('/employees');
  const filters = page.getByRole('button', {name: 'Filters', exact: true});
  await page.getByLabel('Search employees').waitFor();
  if (await filters.isVisible()) await filters.click();
  await page.getByLabel('Sort employees').selectOption('Name Z–A');
  await expect(page.getByRole('list', {name:'Employees'}).getByRole('listitem').first()).toContainText('Priya');
  await page.getByLabel('Filter by department').selectOption('Design');
  await page.getByLabel('Filter by work mode').selectOption('hybrid');
  await page.getByLabel('Filter by access').selectOption('No access');
  await expect(page.getByText('No matching employees')).toBeVisible();
  await page.getByLabel('Filter by access').selectOption('With access');
  await expect(page.getByText('1 of 3 employees')).toBeVisible();
  await page.getByLabel('View profile for Aditi Sharma').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Retry')).toBeVisible();
  failed = false;
  await dialog.getByText('Retry').click();
  await expect(dialog.getByText('Design laptop')).toBeVisible();
  await expect(dialog.getByRole('link', {name:'Design laptop'})).toHaveCount(0);
  await expect(dialog.getByText('Edit details')).toHaveCount(0);
});

test('profile edits keep custom departments, clear old addresses and retry just the role', async ({page}) => {
  await setup(page);
  const patches = [];
  await page.route('**/api/employees/7*', route => {
    patches.push(route.request().postDataJSON());
    return route.fulfill({json:{data:{}}});
  });
  let attempts = 0;
  await page.route('**/api/employees/7/role', route => route.fulfill({status: ++attempts === 1 ? 400 : 200, json:{data:{}}}));
  await page.goto('/employees?employee=7');
  await page.getByText('Edit details').click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Department').fill('');
  await form.getByLabel('Department').pressSequentially('New team');
  await form.getByLabel('Office location').selectOption('Delhi');
  await expect(form.getByLabel('Office address')).toHaveCount(0);
  await form.getByLabel('Login role').selectOption('2');
  await form.getByText('Save changes').click();
  await page.getByRole('button', {name: 'Apply role change'}).click();
  await expect(form.getByText(/Profile saved/)).toBeVisible();
  await form.getByText('Save changes').click();
  await page.getByRole('button', {name: 'Apply role change'}).click();
  await expect(form).toHaveCount(0);
  expect(patches).toEqual([{department:'New team', location:'Delhi', address:''}]);
  expect(attempts).toBe(2);
});

test('adding a person resets the previous office and requires explicit login opt-in', async ({ page }) => {
  await setup(page);
  await page.goto('/employees');
  await page.getByRole('button', {name: 'Add Employee'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Full Name/i).fill('Test Person');
  await dialog.getByLabel(/Email Address/i).fill('Test@example.test');
  await dialog.getByLabel('Office location').selectOption('Mumbai');
  await dialog.getByLabel('Office address').selectOption('North wing');
  await dialog.getByLabel('Office location').selectOption('Delhi');
  const request = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/employees'));
  await dialog.getByRole('button',{name:'Add employee'}).click();
  expect((await request).postDataJSON()).toMatchObject({location:'Delhi',address:'',grantAccess:false,email:'test@example.test'});
});

test('late equipment responses stay with their original profile', async ({page}) => {
  await setup(page);
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  await page.route('/api/employees/7/assets', async route => {
    await waiting;
    await route.fulfill({json:{data:[{id:1,name:'Old laptop'}]}});
  });
  await page.route('/api/employees/9/assets', route => route.fulfill({json:{data:[{id:2,name:'New laptop'}]}}));
  await page.goto('/employees');
  const first = page.waitForRequest('**/employees/7/assets');
  await page.getByLabel('Assets for Aditi Sharma').click();
  await first;
  await page.keyboard.press('Escape');
  await page.getByLabel('Assets for Karan Jain').click();
  await expect(page.getByText('New laptop')).toBeVisible();
  const completed = page.waitForResponse('**/employees/7/assets');
  release();
  await completed;
  await expect(page.getByText('Old laptop')).toHaveCount(0);
  await expect(page.getByText('New laptop')).toBeVisible();
});
