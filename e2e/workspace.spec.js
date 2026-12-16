import { test, expect } from '@playwright/test';

async function openWorkspace(page, path, data) {
  const user = { id: 1, role: 'director', name: 'Test Director' };
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  await page.route('/api/**', route => {
    const endpoint = new URL(route.request().url()).pathname.slice(5);
    return route.fulfill({json: {data: endpoint === 'auth/me' ? user : data[endpoint] || []}});
  });
  await page.goto(path);
}

test('ticket counts follow the priority filter and keyboard navigation', async ({ page }) => {
  await openWorkspace(page, '/tickets', {tickets:[
    {id: 1, title: 'Notebook repair', priority:'high', status:'open'},
    {id: 2, title: 'Display cable', priority:'low', status:'resolved'},
  ]});
  await expect(page.getByText('1 ticket shown')).toBeVisible();
  await page.getByRole('tab', {name:/Open & In Progress/}).press('End');
  await expect(page.getByText('2 tickets shown')).toBeVisible();
  await page.getByLabel('Priority', {exact:true}).selectOption('high');
  await expect(page.getByText('1 ticket shown')).toBeVisible();
  await page.getByRole('button', {name:'Clear Filters'}).click();
  await expect(page.getByText('2 tickets shown')).toBeVisible();
});

test('directory search combines name and department, then resets', async ({ page }) => {
  await openWorkspace(page, '/employees', { employees: [
    { id: 2, name: 'Aditi Rao', department: 'Finance', email:'a@example.test' },
    { id: 3, name: 'Aditi Kumar', department: 'Design', email:'b@example.test' },
  ] });
  const input = page.getByLabel('Search employees');
  await input.fill('  DESIGN aditi ');
  await expect(page.getByRole('status').filter({hasText: '1 of 2 employees'})).toBeVisible();
  await page.getByRole('button', {name:'Clear filters'}).click();
  await expect(input).toHaveValue('');
  await expect(page.getByRole('status').filter({hasText: '2 of 2 employees'})).toBeVisible();
});

for (const section of ['onboarding', 'offboarding']) {
  test(`${section} requests fit the page and recover from no matches`, async ({ page }) => {
    const person = { id: 3, name: 'Aditi Rao', department: 'Finance', email: 'averylongemailaddressforatest@example.test' };
    await openWorkspace(page, '/' + section, {
      employees: [person, {id: 1, name: 'Self'}, {id: 4, name: 'Pending exit', offboarding: true}],
      [section]: [{id: 2, status: 'pending', new_hire_name: person.name, new_hire_email: person.email,
        employeeName: person.name, employeeEmail: person.email, joining_date: '2026-12-22',
        lastWorkingDate: '2026-12-22', department: person.department, employeeDepartment: person.department}],
    });
    const row = page.getByRole('row').filter({hasText: person.name});
    await expect(row).toBeVisible();
    expect(await row.evaluate(tr => tr.closest('table').parentElement.scrollWidth - tr.closest('table').parentElement.clientWidth)).toBeLessThan(2);
    const search = page.getByLabel('Search ' + section + ' requests');
    await search.fill('nobody');
    await page.getByText('No matches in this view').waitFor();
    await page.getByRole('button', { name:'Clear search' }).last().click();
    await expect(row).toBeVisible();
    if (section === 'offboarding') {
      await page.getByRole('button', {name:'Start Offboarding'}).first().click();
      const picker = page.getByRole('combobox', {name: 'Choose an employee'});
      await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
      await picker.fill('Finance Rao');
      await picker.press('Enter');
      await page.getByLabel('Notes').fill('Confidential draft');
      await page.getByRole('button',{name:'Change',exact:true}).click();
      await page.getByRole('option',{name:/Aditi/}).click();
      await expect(page.getByLabel('Notes')).toHaveValue('');
    }
  });
}

test('an invalid replacement workbook removes the previous import confirmation', async ({ page }) => {
  await openWorkspace(page, '/inventory', { 'assets/import': { dryRun: true, imported: 1 } });
  const upload = page.locator('input[accept=".xlsx"]');
  const confirm = page.getByRole('button', { name: 'Import 1 asset', exact: true });
  await upload.setInputFiles({ name: 'first.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('mock') });
  await expect(confirm).toBeVisible();
  await upload.setInputFiles({ name: 'second.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0) });
  await expect(page.getByText(/non-empty .xlsx/)).toBeVisible();
  await expect(confirm).toHaveCount(0);
});

test('clearing a long department strip reveals the selected filter', async ({ page }) => {
  await openWorkspace(page, '/employees', { employees: Array.from({ length: 24 }, (_, i) => ({
    id: i + 2, name: 'Employee ' + i, department: 'Department ' + (100 + i), email: i + '@example.test',
  })) });
  const strip = page.getByRole('group', {name: 'Filter by department'});
  await strip.getByRole('button', {name: 'Department 123'}).click();
  await page.getByRole('button',{name:'Clear filters'}).click();
  await expect(strip.getByRole('button', {pressed: true})).toBeInViewport({ ratio: 0.99 });
});

test('clearing ticket filters cancels a pending search', async ({ page }) => {
  await openWorkspace(page, '/tickets', {tickets:[{id:1, title:'Notebook', status:'open'}]});
  const search = page.getByLabel('Search tickets');
  await search.fill('pending');
  await page.getByRole('button', { name:'Clear Filters' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByText('1 ticket shown')).toBeVisible();
});

test('offboarding retries the directory, blocks duplicate submissions and forgets closed drafts', async ({ page }) => {
  await openWorkspace(page, '/offboarding', {});
  let unavailable = true;
  await page.route('/api/employees', route => unavailable
    ? route.fulfill({status: 503, json: {message: 'Directory offline'}})
    : route.fulfill({json: {data: [{id: 7, name: 'Sam', hasLogin: false}]}}));
  const submitted = [];
  await page.route('/api/offboarding', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    submitted.push(route.request().postDataJSON());
    return route.fulfill({status: 409, json: {details: {requestId: 12}}});
  });
  const start = page.getByRole('button', {name: 'Start Offboarding'}).first();
  await start.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toBeVisible();
  unavailable = false;
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await dialog.getByRole('option', {name:'Sam'}).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByLabel('Notes').fill('Device collection');
  const submit = dialog.getByRole('button', {name:'Start Offboarding'});
  await submit.click();
  await expect(dialog.getByRole('button', {name:'Open existing'})).toBeVisible();
  await expect(submit).toBeDisabled();
  expect(submitted).toMatchObject([{employeeId:7, notes:'Device collection'}]);
  await dialog.getByRole('button', {name:'Cancel'}).click();
  await start.click();
  await dialog.getByRole('option', {name:'Sam'}).click();
  await expect(dialog.getByLabel('Notes')).toHaveValue('');
  await expect(submit).toBeEnabled();
});
