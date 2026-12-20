import { expect, test } from '@playwright/test';

test('navigation adapts to phones, rail and desktop with keyboard access', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify({id: 1, role: 'director', name: 'Test Director'}));
  });
  await page.route('/api/**', route => route.fulfill({json: {data: route.request().url().endsWith('/auth/me') ? {id: 1, role: 'director', name:'Test Director'} : []}}));
  await page.setViewportSize({width:320, height:568});
  await page.goto('/audits');
  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('link',{name:'Scanner'})).toBeVisible();
  const more = nav.getByRole('button',{name:'More'});
  await more.click();
  await nav.getByRole('link',{name:'Employees'}).focus();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await more.click();
  await page.setViewportSize({width:850,height:630});
  const toggle = page.getByRole('button',{name:/^(Open|Close) sidebar$/});
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(page.getByRole('link', { name: 'Thinkvibes' })).toBeVisible();
  await expect(toggle).toHaveAccessibleName('Close sidebar');
  await page.getByRole('button', {name: /Search everything/}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('link', {name:'Thinkvibes'}).click();
  await expect(page).toHaveURL('/');
  await page.goto('/audits');
  await page.getByRole('button', {name: /Account menu/}).click();
  await expect(page.locator('#user-menu')).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('#user-menu')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await toggle.click();
  await expect(toggle).toHaveAccessibleName('Open sidebar');
  await nav.getByRole('link', {name:'Audits'}).focus();
  await expect(page.getByRole('tooltip', {includeHidden:true})).toHaveText('Audits');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip', {includeHidden:true})).toHaveCount(0);
  await page.setViewportSize({width:1320,height:690});
  await expect(toggle).toHaveAccessibleName('Close sidebar');
  await expect(nav.getByRole('group', {name: 'Assets'}).getByRole('link')).toHaveText(['Inventory', 'Audits', 'Scanner']);
  await expect(nav.getByRole('group', {name: 'People'}).getByRole('link')).toHaveText(['Employees', 'Onboarding', 'Offboarding']);
  const assets = nav.getByRole('button', {name:'Assets', exact:true});
  await assets.press('Space');
  await expect(assets).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('group', {name:'Assets'}).getByRole('link')).toHaveText(['Audits']);
  await page.reload();
  await expect(assets).toHaveAttribute('aria-expanded', 'false');
  await toggle.press('Enter');
  await expect(nav.getByRole('link', {name:'Scanner'})).toBeVisible();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAccessibleName('Open sidebar');
  await page.reload();
  await expect(toggle).toHaveAccessibleName('Open sidebar');
  await expect(page.getByRole('link', {name:'Thinkvibes'})).toBeVisible();
  await page.goto('/assets/42');
  await expect(nav.getByRole('link', {name:'Inventory'})).toHaveAttribute('aria-current', 'page');
  await page.setViewportSize({width:375,height:812});
  await expect(nav.getByRole('link', {name:'Inventory'})).toHaveAttribute('aria-current', 'page');
  await expect(more).toHaveAttribute('aria-expanded','false');
  await more.click();
  await nav.getByRole('link',{name:'Employees'}).click();
  await expect(page).toHaveURL(/employees/);
  await page.getByRole('link', {name:'Thinkvibes'}).click();
  await expect(page).toHaveURL('/');
  await expect(more).toHaveAttribute('aria-expanded','false');
});

test('the phone bar, rail and expanded sidebar respect restricted permissions', async ({ page }) => {
  const user = { id: 12, role: 'employee', permissions: ['tickets:read', 'categories:read', 'locations:read'] };
  await page.addInitScript(account => {
    sessionStorage.setItem('token', 'test');
    sessionStorage.setItem('user', JSON.stringify(account));
  }, user);
  await page.route('/api/**', route => route.fulfill({
    json: { data: route.request().url().endsWith('/auth/me') ? user : [] },
  }));
  await page.goto('/tickets');
  const nav = page.getByRole('navigation', {name: 'Main'});
  for (const width of [360, 850, 1366]) {
    await page.setViewportSize({ width, height: 640 });
    await expect(nav.getByRole('link')).toHaveCount(2);
    await expect(page.getByRole('link', {name:'Add Asset'})).toHaveCount(0);
    await expect(nav.getByRole('group', {name:/Assets|People/})).toHaveCount(0);
    await expect(nav.getByRole('link', {name: 'Dashboard'})).toBeVisible();
    await expect(nav.getByRole('link', {name: 'Tickets'})).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('button', {name: 'More'})).toHaveCount(0);
  }
});
