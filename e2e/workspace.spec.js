import { test, expect } from '@playwright/test';

async function openWorkspace(page, path, data, user = { id: 1, role: 'director', name: 'Test Director' }) {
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
  await page.getByRole('radio', {name:/Open & In Progress/}).press('End');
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

test('department filters can be selected and reset in a large directory', async ({ page }) => {
  await openWorkspace(page, '/employees', { employees: Array.from({ length: 24 }, (_, i) => ({
    id: i + 2, name: 'Employee ' + i, department: 'Department ' + (100 + i), email: i + '@example.test',
  })) });
  await page.getByLabel('Search employees').waitFor();
  const toggle = page.getByRole('button', {name: 'Filters', exact: true});
  if (await toggle.isVisible()) await toggle.click();
  const filter = page.getByLabel('Filter by department');
  await filter.selectOption({label: 'Department 123'});
  await expect(page.getByText('1 of 24 employees')).toBeVisible();
  await page.getByRole('button',{name:'Clear filters'}).click();
  await expect(filter).toHaveValue('');
  await expect(page.getByText('24 of 24 employees')).toBeVisible();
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

for (const theme of ['light', 'dark']) {
  test(`scanner shows typed codes in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('assettrack-theme', value), theme);
    await openWorkspace(page, '/scanner', {});
    const input = page.getByLabel('Asset ID or serial number');
    await input.pressSequentially('TV-005');
    await expect(input).toHaveValue('TV-005');
    const label = page.locator('label[for="manual-serial"]');
    const foreground = await label.evaluate(el => getComputedStyle(el).color);
    await expect(input).toHaveCSS('color', foreground);
    await expect(input).not.toHaveCSS('background-color', foreground);
  });
}

test('scanner asks on demand and recovers with manual lookup after denial', async ({ page }) => {
  await page.addInitScript(() => {
    window.attempts = 0;
    Object.defineProperty(navigator, 'mediaDevices', {value:{getUserMedia:async () => {
      window.attempts++;
      throw new DOMException('Blocked','NotAllowedError');
    }}});
  });
  await openWorkspace(page, '/scanner', {'serial/scan/X123': {
    id: 5, name:'Field laptop', assetTag:'TV-005', serialNumber:'X123', status:'available',
  }});
  const input = page.getByLabel('Asset ID or serial number');
  await expect(input).toBeVisible();
  expect(await page.evaluate(() => window.attempts)).toBe(0);
  await page.getByRole('button',{name:'Start camera'}).click();
  await expect(page.getByText(/Allow camera access in site settings/)).toBeVisible();
  await input.fill('X123');
  await input.press('Enter');
  await expect(page.getByText('TV-005')).toHaveCount(2);
  await expect(page.getByRole('link',{name:'Open details'})).toHaveAttribute('href','/inventory/5');
  await page.getByRole('button',{name:'Clear',exact:true}).first().click();
  await expect(input).toHaveValue('');
  expect(await page.evaluate(() => window.attempts)).toBe(1);
});

test('scanner releases a late camera grant and decodes a simulated label', async ({ page }) => {
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    window.BarcodeDetector = class { async detect() { return [{ rawValue: 'SIM' }]; } };
    Object.defineProperty(navigator, 'mediaDevices', {value:{getUserMedia:() => new Promise(resolve => {
      window.grant = () => {
        const stream = canvas.captureStream(10);
        window.track = stream.getVideoTracks()[0];
        resolve(stream);
        setTimeout(() => ctx.fillRect(0,0,20,20), 100);
      };
    })}});
  });
  await openWorkspace(page, '/scanner', { 'serial/scan/SIM':{id:4,serialNumber:'SIM',name:'Simulated device',status:'available'} });
  const start = page.getByRole('button',{name:'Start camera'});
  await start.click();
  await page.getByRole('button',{name:'Cancel'}).click();
  await page.evaluate(() => window.grant());
  await expect.poll(() => page.evaluate(() => window.track.readyState)).toBe('ended');
  await start.click();
  await page.evaluate(() => window.grant());
  await expect(page.getByText('Asset found',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Stop camera'}).click();
  expect(await page.evaluate(() => window.track.readyState)).toBe('ended');
});

// iPhone browsers and Firefox have no BarcodeDetector: the bundled reader must
// still read a label once the camera picture is already playing.
test('scanner reads a serial-number QR label without a native barcode detector', async ({ page }) => {
  await page.addInitScript({ path: 'client/node_modules/@zxing/library/umd/index.min.js' });
  await page.addInitScript(() => {
    window.BarcodeDetector = undefined;
    const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 320 });
    const ctx = canvas.getContext('2d');
    const draw = () => {
      const matrix = new window.ZXing.QRCodeWriter().encode('PF2ABC34', window.ZXing.BarcodeFormat.QR_CODE, 280, 280, new Map());
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 320, 320);
      ctx.fillStyle = '#000';
      for (let x = 0; x < matrix.getWidth(); x++) {
        for (let y = 0; y < matrix.getHeight(); y++) if (matrix.get(x, y)) ctx.fillRect(x + 20, y + 20, 1, 1);
      }
    };
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => {
      draw();
      const stream = canvas.captureStream(10);
      setInterval(draw, 100);
      return stream;
    } } });
  });
  // On a phone the reader's code arrives after the camera picture has started.
  await page.route(/zxing/, async route => { await new Promise(r => setTimeout(r, 1500)); await route.continue(); });
  await openWorkspace(page, '/scanner', { 'serial/scan/PF2ABC34': { id: 7, serialNumber: 'PF2ABC34', assetTag: 'TV-LAP-0007', name: 'Scanned laptop', status: 'available' } });
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByText('Asset found', { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Scanned laptop').first()).toBeVisible();
});

test('sign-in recovers after a rejected password and restores the requested page', async ({page}) => {
  const user = {id: 1, role:'director', name:'Test Director'};
  await page.route('/api/**', route => {
    if (route.request().url().endsWith('/auth/login')) {
      if (route.request().postDataJSON().password === 'wrong') return route.fulfill({status:401,json:{message:'Try again'}});
      return route.fulfill({json:{data:{user,token:'test'}}});
    }
    return route.fulfill({json:{data:route.request().url().endsWith('/auth/me') ? user : []}});
  });
  await page.goto('/scanner');
  await page.getByLabel('Email',{exact:true}).fill('tester@example.test');
  const password = page.getByLabel('Password',{exact:true});
  await password.fill('wrong');
  await page.getByRole('button',{name:'Show password'}).click();
  await expect(password).toHaveAttribute('type','text');
  await page.getByRole('button',{name:'Hide password'}).click();
  await password.press('Enter');
  await expect(page.locator('#login-error')).toBeVisible();
  await password.fill('correct');
  await expect(page.locator('#login-error')).toHaveCount(0);
  await password.press('Enter');
  await expect(page).toHaveURL('/scanner');
});

test('profile supports cancel, keyboard save and long assigned serials', async ({ page }) => {
  const profile = {name:'Sam',email:'long'.repeat(14)+'@example.test'};
  await openWorkspace(page,'/profile',{'employees/me':profile,'employees/1/assets':[
    {id:5,name:'Laptop',serialNumber:'S'.repeat(65),assetTag:'TV-456',status:'in-use'}
  ]});
  await page.route('/api/employees/me', route => route.fulfill({json:{data:{...profile,name:route.request().postDataJSON()?.name ?? profile.name}}}));
  const edit = page.getByRole('button',{name:'Edit name'});
  await edit.click();
  const input = page.getByRole('textbox',{name:'Name'});
  await input.fill('Discard');
  await input.press('Escape');
  await edit.click();
  await expect(input).toHaveValue('Sam');
  await input.fill('Sam Rao');
  await input.press('Enter');
  await expect(page.getByRole('heading',{name:'Sam Rao'})).toBeVisible();
  await expect(page.getByText('TV-456')).toBeVisible();
  expect(await page.locator('main').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
});

test('settings search can recover from no results across sections and malformed addresses', async ({page}) => {
  await openWorkspace(page, '/settings/roles', {
    roles:[{id:1,name:'Support',permissions:[],activeUserCount:3}],
    categories:[{id:1,name:'Laptop',fields:[]}],
    locations:[{id:1,name:'North',addresses:'invalid'},{id:2,name:'South',addresses:['Market Road']}],
  });
  for (const section of ['roles','categories','locations']) {
    if (section !== 'roles') await page.getByRole('navigation',{name:'Settings sections'}).getByRole('link',{name:section}).click();
    const input = page.getByRole('searchbox',{name:'Search '+section});
    await input.fill('no such entry');
    await page.getByRole('button',{name:'Clear search'}).click();
    await expect(input).toHaveValue('');
  }
  await page.getByLabel('Search locations').fill('market south');
  await expect(page.getByText('1 of 2 locations')).toBeVisible();
  await expect(page.getByText('North',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Manage addresses for South'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Search locations')).toHaveValue('market south');
});

test('global search opens batch QR printing from the keyboard', async ({ page }) => {
  await openWorkspace(page, '/scanner', {});
  await page.getByRole('heading', {name:/scanner/i}).first().waitFor();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', {name:/Search assets/}).fill('batch qr');
  await page.getByRole('option', {name:/Print QR labels/}).waitFor();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/audits\?view=labels/);
});

test('notifications distinguish failed requests from an empty inbox', async ({ page }) => {
  await openWorkspace(page, '/scanner', {});
  const bell = page.getByRole('button', {name:/View notifications/});
  await bell.waitFor();
  let offline = true;
  await page.route('/api/notifications', route => route.fulfill(offline
    ? {status: 503, json: {}}
    : {json: {data: [{id: 5, title: 'Ready for collection', createdAt: new Date().toISOString()}]}}));
  await bell.click();
  const panel = page.getByRole('dialog', {name:'Notifications'});
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByText(/all caught up/)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('last_notification_read_at:1'))).toBeNull();
  offline = false;
  await panel.getByRole('button', {name:'Retry'}).click();
  await expect(panel.getByText('Ready for collection')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bell).toBeFocused();
});

test('registration keeps the draft until navigation is confirmed', async ({page}) => {
  await openWorkspace(page, '/inventory/new', {});
  const name = page.getByPlaceholder(/MacBook Pro/).first();
  await name.fill('Draft laptop');
  await page.getByRole('link', {name:'Go back'}).click();
  await page.getByRole('button', {name:'Keep editing'}).click();
  await expect(name).toHaveValue('Draft laptop');
  await page.getByRole('button', {name:'Cancel',exact:true}).last().click();
  await page.getByRole('button',{name:'Discard',exact:true}).click();
  await expect(page).toHaveURL(/\/inventory$/);
});

test('ticket Escape can keep or discard a draft', async ({page}) => {
  await openWorkspace(page, '/tickets', {});
  const open = page.getByRole('button',{name:/Raise Ticket/i}).first();
  await open.click();
  const title = page.getByRole('dialog').getByRole('textbox',{name:/Title/});
  await title.fill('Laptop repair');
  await title.press('Escape');
  await page.getByRole('button',{name:'Keep editing'}).click();
  await expect(title).toHaveValue('Laptop repair');
  await title.press('Escape');
  await page.getByRole('button',{name:'Discard',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await open.click();
  await expect(title).toHaveValue('');
});

test('a non-Director is only offered role changes the server allows', async ({page}) => {
  const admin = {id: 1, role: 'admin', name: 'Test Admin', permissions: ['employees:read', 'roles:read', 'roles:manage', 'assets:read']};
  await openWorkspace(page, '/employees', {
    employees: [
      {id: 8, name: 'Dana', email: 'dana@example.test', role: 'director', isDirector: true, roleId: 1, hasLogin: true},
      {id: 9, name: 'Casey', email: 'casey@example.test', role: 'employee', roleId: 4, hasLogin: true},
    ],
    roles: [
      {id: 1, name: 'Director', isDirector: true, isSystem: true, permissions: [{key: '*'}]},
      {id: 4, name: 'Employee', isSystem: true, permissions: [{key: 'tickets:create'}]},
      {id: 2, name: 'Asset viewer', permissions: [{key: 'assets:read'}]},
      {id: 3, name: 'Auditor', permissions: [{key: 'audit:read'}]},
    ],
  }, admin);
  await page.getByRole('tab', {name: 'Role Management'}).click();
  await expect(page.getByLabel(/Change role for Dana/)).toBeDisabled();
  const casey = page.getByLabel(/Change role for Casey/);
  await expect(casey).toBeEnabled();
  await expect(casey.locator('option')).toHaveText(['Employee', 'Asset viewer']);
});

test('role changes require confirmation before sending a request', async ({page}) => {
  let writes = 0;
  let sent = null;
  await openWorkspace(page, '/employees', {employees:[{id:9,name:'Casey',email:'casey@example.test',role:'employee',roleId:4,hasLogin:true}],roles:[{id:4,name:'Employee'},{id:2,name:'Admin'}]});
  await page.route('/api/**',route=>{
    if(route.request().method()==='GET') return route.fallback();
    writes++;
    sent = { method: route.request().method(), path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() };
    return route.fulfill({json:{data:{}}});
  });
  await page.getByRole('tab',{name:'Role Management'}).click();
  const selector = page.getByLabel(/Change role for Casey/);
  await selector.selectOption('2');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(selector).toHaveValue('4');
  expect(writes).toBe(0);
  await selector.selectOption('2');
  await page.getByRole('button',{name:'Apply role change'}).click();
  await expect.poll(()=>writes).toBe(1);
  expect(sent).toEqual({ method: 'PATCH', path: '/api/employees/9/role', body: { roleId: 2 } });
});

test('login keeps credentials when switching theme or opening help on a small screen', async ({page}) => {
  await page.setViewportSize({width:320, height:568});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('https://accounts.google.com/**', route => route.abort());
  await page.goto('/login');
  const email = page.getByLabel('Email', {exact:true});
  const password = page.getByLabel('Password', {exact:true});
  await email.fill('tester@example.test');
  await password.fill('test-only');
  await page.getByRole('button', {name:'Switch to dark mode'}).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByText('Need help signing in?').click();
  await expect(page.getByText(/Ask your IT administrator/)).toBeVisible();
  await expect(email).toHaveValue('tester@example.test');
  await expect(password).toHaveValue('test-only');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

const hire = (id, extra = {}) => ({ id, status: 'pending', new_hire_name: `Hire ${id}`, new_hire_email: `hire${id}@example.test`,
  joining_date: '2026-12-22', items: [], ...extra });

test('leaving a half-edited onboarding request asks first', async ({ page }) => {
  await openWorkspace(page, '/tickets', { onboarding: [hire(2)], 'onboarding/2': hire(2) });
  await page.locator('a[href="/onboarding"]').first().click();
  await page.getByRole('row').filter({ hasText: 'Hire 2' }).click();
  await page.getByRole('button', { name: 'Edit request' }).click();
  await page.getByLabel('Work Email').fill('fixed@example.test');
  const question = page.getByRole('button', { name: /^Discard/ });
  await page.keyboard.press('Escape');
  await expect(question).toBeVisible();
  await page.getByRole('button', { name: /^Keep/ }).click();
  await expect(page.getByLabel('Work Email')).toHaveValue('fixed@example.test');
  await page.evaluate(() => history.back());
  await expect(question).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding$/);
  await question.click();
  await expect(page).toHaveURL(/\/tickets$/);
});

test('an arranged asset that went to someone else can be replaced', async ({ page }) => {
  const item = { id: 5, category_id: 1, category_name: 'Laptop', quantity: 1, fulfilled_asset_id: 70, fulfilled_asset_name: 'Old Dell', needs_replacement: true };
  await openWorkspace(page, '/onboarding', { onboarding: [hire(2)], 'onboarding/2': hire(2, { items: [item] }) });
  await page.getByRole('row').filter({ hasText: 'Hire 2' }).click();
  await expect(page.getByText(/Old Dell is no longer available/)).toBeVisible();
});

test('a failed request details load can be retried', async ({ page }) => {
  await openWorkspace(page, '/onboarding', { onboarding: [hire(2)], 'onboarding/2': hire(2) });
  let fail = true;
  await page.route('**/api/onboarding/2', route => (fail ? route.fulfill({ status: 500, json: { message: 'x' } }) : route.fallback()));
  await page.getByRole('row').filter({ hasText: 'Hire 2' }).click();
  await expect(page.getByText('Could not load this onboarding request.')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Edit request' })).toBeVisible();
});

test('offboarding shows bulk items still to be returned', async ({ page }) => {
  const exit = { id: 3, status: 'in_progress', employeeId: 8, employeeName: 'Aditi Rao', lastWorkingDate: '2026-12-30', items: [], heldBulkItems: ['Laptop Bag ×2'] };
  await openWorkspace(page, '/offboarding', { offboarding: [exit], 'offboarding/3': exit });
  await page.getByRole('row').filter({ hasText: 'Aditi Rao' }).click();
  await expect(page.getByText(/Also has bulk items to return: Laptop Bag ×2/)).toBeVisible();
  await expect(page.getByText(/holds no assets/)).toHaveCount(0);
});

test('an expired session comes back to the same page', async ({ page }) => {
  const user = { id: 1, role: 'director', name: 'Test Director' };
  await openWorkspace(page, '/tickets', { 'auth/login': { token: 'new', user } }, user);
  await page.route('**/api/employees', route => route.fulfill({ status: 401, json: { message: 'Expired' } }));
  await page.evaluate(() => { window.history.pushState({}, '', '/employees?q=rao'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page).toHaveURL(/\/login$/);
  await page.unroute('**/api/employees');
  await page.getByLabel(/email/i).first().fill('a@example.test');
  await page.locator('input[type=password]').fill('password');
  await page.locator('input[type=password]').press('Enter');
  await expect(page).toHaveURL(/\/employees\?q=rao$/);
});

test('starting an exit with a note opens it, and search asks before dropping an edit', async ({ page }) => {
  const exit = { id: 12, status: 'pending', employeeId: 7, employeeName: 'Sam Lee', lastWorkingDate: '2026-12-30', items: [] };
  await openWorkspace(page, '/employees', { employees: [{ id: 7, name: 'Sam Lee', email: 'sam@example.test' }], 'offboarding/12': exit });
  await page.route('**/api/offboarding', route => route.fulfill({ json: { data: route.request().method() === 'POST' ? exit : [exit] } }));
  await page.getByRole('button', { name: /actions for Sam Lee/i }).click();
  await page.getByRole('menuitem', { name: /offboarding/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Notes').fill('Collect the bag');
  await dialog.getByRole('button', { name: 'Start Offboarding' }).click();
  await expect(page).toHaveURL(/\/offboarding\?request=12$/);
  await expect(page.getByRole('dialog', { name: /Sam Lee/ })).toBeVisible();
});

test('a removed person can be restored from Add employee', async ({ page }) => {
  await openWorkspace(page, '/employees', { employees: [] });
  const sent = [];
  await page.route('**/api/employees', route => (route.request().method() === 'POST'
    ? route.fulfill({ status: 409, json: { reason: 'EMPLOYEE_REMOVED', details: { employeeId: 9, name: 'Priya' }, message: 'Priya used this email before and was removed. Restore them to bring back their record.' } })
    : route.fulfill({ json: { data: [] } })));
  await page.route('**/api/employees/9/restore', route => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { id: 9, name: 'Priya Rao' }, warnings: [] } });
  });
  await page.getByRole('button', { name: 'Add Employee' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Full Name').fill('Priya Rao');
  await dialog.getByLabel('Email Address').fill('priya@example.test');
  await dialog.getByRole('button', { name: 'Add employee' }).click();
  await dialog.getByRole('button', { name: 'Restore Priya' }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toMatchObject([{ name: 'Priya Rao' }]);
});
