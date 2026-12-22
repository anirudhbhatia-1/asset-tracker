import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import app from '../index';
import { pool } from '../db';
import * as assetService from '../services/assetService';
import employeeService from '../services/employeeService';
import offboardingService from '../services/offboardingService';
import onboardingService from '../services/onboardingService';
import stockService from '../services/stockService';
import { getNotifications } from '../services/notificationService';

// Fixes from the December 2026 check of the whole codebase.
const created = { assets: [], employees: [], requests: [], stock: [] };
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
let auth;
let director;

beforeAll(async () => {
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@company.com', password: 'password' });
  auth = { Authorization: `Bearer ${res.body.data.token}` };
  director = (await request(app).get('/api/auth/me').set(auth)).body.data;
});
afterAll(async () => {
  await pool.query('DELETE FROM onboarding_request_items WHERE onboarding_request_id = ANY($1)', [created.requests]);
  await pool.query('DELETE FROM onboarding_requests WHERE id = ANY($1)', [created.requests]);
  await pool.query('DELETE FROM offboarding_requests WHERE employee_id = ANY($1)', [created.employees]);
  await pool.query('DELETE FROM stock_holdings WHERE stock_item_id = ANY($1)', [created.stock]);
  await pool.query('DELETE FROM stock_history WHERE stock_item_id = ANY($1)', [created.stock]);
  await pool.query('DELETE FROM stock_items WHERE id = ANY($1)', [created.stock]);
  await pool.query('DELETE FROM assets WHERE id = ANY($1)', [created.assets]);
  await pool.query('DELETE FROM employees WHERE id = ANY($1)', [created.employees]);
});

const newAsset = async () => {
  const asset = await assetService.createAsset({ name: 'Check Laptop', serialNumber: `CHK-${unique()}`, categoryId: 1 });
  created.assets.push(asset.id);
  return asset;
};
const newPerson = async (email = `check.${unique()}@company.com`) => {
  const person = await employeeService.createEmployee({ name: 'Check Person', email });
  created.employees.push(person.id);
  return person;
};
const newRequest = async (email, items = [{ categoryId: 1, quantity: 1 }]) => {
  const made = await onboardingService.createRequest(director, { newHireName: 'New Hire', newHireEmail: email, joiningDate: '2027-01-04', items });
  created.requests.push(made.id);
  return made;
};
const edit = (id, newHireEmail, extra = {}) => onboardingService.updateRequestDetails(id, {
  newHireName: 'New Hire', newHireEmail, joiningDate: '2027-01-04', ...extra,
}, director);
const holderOf = async (id) => (await assetService.getAssetById(id)).assignedTo;

describe('onboarding', () => {
  it('hands arranged assets over when the email is corrected, and not to two people', async () => {
    const [right, other] = [await newPerson(), await newPerson()];
    const made = await newRequest(`typo.${unique()}@company.com`);
    const asset = await newAsset();
    await onboardingService.fulfillItem(made.id, made.items[0].id, asset.id, director);

    // Nobody has that email, so completing would strand the laptop.
    await onboardingService.updateRequestStatus(made.id, 'arranged', director);
    await expect(onboardingService.updateRequestStatus(made.id, 'completed', director)).rejects.toMatchObject({ statusCode: 409 });

    await onboardingService.updateRequestStatus(made.id, 'in_progress', director);
    await edit(made.id, right.email);
    expect(await holderOf(asset.id)).toBe(right.id);
    await expect(edit(made.id, other.email)).rejects.toMatchObject({ statusCode: 409 });
    expect(await holderOf(asset.id)).toBe(right.id);
  });

  it('lets an asset that went to somebody else be replaced', async () => {
    const made = await newRequest(`later.${unique()}@company.com`);
    const [taken, spare] = [await newAsset(), await newAsset()];
    await onboardingService.fulfillItem(made.id, made.items[0].id, taken.id, director);
    await assetService.assignAsset(taken.id, (await newPerson()).id, null, null);
    expect((await onboardingService.getRequestById(made.id)).items[0].needs_replacement).toBe(true);
    await onboardingService.fulfillItem(made.id, made.items[0].id, spare.id, director);
    expect((await onboardingService.getRequestById(made.id)).items[0])
      .toMatchObject({ fulfilled_asset_id: spare.id, needs_replacement: false });
  });

  it('keeps the arranged line when the other line of the same category is removed', async () => {
    const email = `twin.${unique()}@company.com`;
    const made = await newRequest(email, [{ categoryId: 1, quantity: 1 }, { categoryId: 1, quantity: 1 }]);
    const asset = await newAsset();
    const second = made.items[1];
    await onboardingService.fulfillItem(made.id, second.id, asset.id, director);
    await edit(made.id, email, { items: [{ id: second.id, categoryId: 1, quantity: 1 }] });
    const { items } = await onboardingService.getRequestById(made.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: second.id, fulfilled_asset_id: asset.id });
  });
});

describe('offboarding and bulk items', () => {
  it('names the bulk items a leaver still holds', async () => {
    const leaver = await newPerson();
    const item = await stockService.createItem({ name: `Check Bag ${unique()}`, categoryId: 1, quantity: 5 }, director);
    created.stock.push(item.id);
    await stockService.assign(item.id, leaver.id, 2, null, director);
    const exit = await offboardingService.createRequest(director, { employeeId: leaver.id, lastWorkingDate: '2026-12-30' });
    expect((await offboardingService.getRequestById(exit.id)).heldBulkItems).toEqual([expect.stringContaining(item.name)]);
    await stockService.takeBack(item.id, leaver.id, 2, null, director);
    expect((await offboardingService.getRequestById(exit.id)).heldBulkItems).toEqual([]);
  });
});

describe('notifications follow permissions', () => {
  it('shows onboarding requests only to people who arrange them', async () => {
    const made = await newRequest(`notify.${unique()}@company.com`);
    const about = async (permissions) => (await getNotifications({ id: director.id, role: 'custom', permissions }))
      .filter((n) => JSON.stringify(n).includes(`request=${made.id}`));
    expect(await about(['tickets:read', 'tickets:resolve'])).toEqual([]);
    expect((await about(['onboarding:read', 'onboarding:fulfill'])).length).toBeGreaterThan(0);
  });
});

describe('requests', () => {
  it('registers a company device with a client accessory for its holder in one step', async () => {
    const holder = await newPerson();
    const kit = (extra) => request(app).post('/api/assets').set(auth).send({
      name: 'Check Kit', serialNumber: `CHK-${unique()}`, categoryId: 1, assetType: 'company',
      subAssets: [{ name: 'Check Adaptor', serialNumber: `CHK-A-${unique()}`, categoryId: 1, assetType: 'client' }], ...extra,
    });
    expect((await kit({ status: 'available' })).status).toBeGreaterThanOrEqual(400);
    const res = await kit({ status: 'in-use', assignedTo: holder.id });
    expect(res.status).toBe(201);
    const { rows } = await pool.query('SELECT id, status, assigned_to FROM assets WHERE id = $1 OR parent_id = $1', [res.body.data.id]);
    created.assets.push(...rows.map((row) => row.id));
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.status === 'in-use' && row.assigned_to === holder.id)).toBe(true);
  });

  it('refuses resetting your own password and keeps you signed in', async () => {
    const res = await request(app).post(`/api/employees/${director.id}/reset-password`).set(auth).send({});
    expect(res.status).toBe(400);
    expect(res.body.temporaryPassword).toBeUndefined();
    expect((await request(app).get('/api/auth/me').set(auth)).status).toBe(200);
  });

  it('answers a missing body and a NUL character as mistakes in the request', async () => {
    expect((await request(app).post('/api/auth/login')).status).toBe(400);
    expect((await request(app).get('/api/assets?q=a%00b').set(auth)).status).toBe(400);
  });

  it('explains a stray quote in a CSV and refuses accessories of accessories', async () => {
    const upload = (csv) => request(app).post('/api/assets/import-csv?dryRun=true').set(auth).attach('file', Buffer.from(csv), 'a.csv');
    const quote = await upload('name,serial_number,category\n"15.6"in laptop,Q-1,Laptop\n');
    expect(quote.status).toBe(400);
    expect(quote.body.message).toMatch(/quotation mark/);
    const [a, b, c] = ['A', 'B', 'C'].map((letter) => `CHK-${letter}-${unique()}`);
    const nested = await upload(`name,serial_number,category,parent_serial\nMain,${a},Laptop,\nDock,${b},Laptop,${a}\nCable,${c},Laptop,${b}\n`);
    expect(nested.status).toBe(200);
    expect(JSON.stringify(nested.body)).toMatch(/accessory cannot have accessories/);
  });
});
