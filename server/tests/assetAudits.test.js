import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import app from '../index';
import { pool } from '../db';
import * as assetService from '../services/assetService';
import employeeService from '../services/employeeService';

const created = { assets: [], employees: [], stock: [] };
const director = { id: null, role: 'director', isDirector: true, permissions: ['*'] };
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

const login = async (email) => {
  const res = await request(app).post('/api/auth/login').send({ email, password: 'password' });
  return { Authorization: `Bearer ${res.body.data.token}` };
};

beforeAll(async () => {
  director.id = (await pool.query("SELECT id FROM employees WHERE email = 'admin@company.com'")).rows[0].id;
});
afterAll(async () => {
  await pool.query('DELETE FROM asset_audits WHERE employee_id = ANY($1)', [created.employees]);
  await pool.query('DELETE FROM stock_holdings WHERE employee_id = ANY($1)', [created.employees]);
  await pool.query('DELETE FROM stock_items WHERE id = ANY($1)', [created.stock]);
  await pool.query('DELETE FROM asset_history WHERE asset_id = ANY($1)', [created.assets]);
  await pool.query('DELETE FROM assets WHERE id = ANY($1)', [created.assets]);
  await pool.query('DELETE FROM employees WHERE id = ANY($1)', [created.employees]);
});

const newAsset = async (name) => {
  const asset = await assetService.createAsset({
    name, serialNumber: `AUD-${unique()}`, categoryId: 1, status: 'available',
  });
  created.assets.push(asset.id);
  return asset;
};
const newPerson = async () => {
  const employee = await employeeService.createEmployee({ name: 'Audit Test Person', email: `audit.${unique()}@company.com` });
  created.employees.push(employee.id);
  return employee;
};
const giveStock = async (employeeId, quantity) => {
  const { rows: [item] } = await pool.query(
    "INSERT INTO stock_items (name, total_quantity) VALUES ($1, 10) RETURNING id", [`Audit Cable ${unique()}`]
  );
  created.stock.push(item.id);
  await pool.query(`
    INSERT INTO stock_holdings (stock_item_id, employee_id, quantity, first_assigned_at, last_assigned_at)
    VALUES ($1, $2, $3, CURRENT_DATE, CURRENT_DATE)`, [item.id, employeeId, quantity]);
  return item.id;
};

describe('asset audits', () => {
  it('snapshots what the employee holds, records findings and keeps a timeline', async () => {
    const person = await newPerson();
    const laptop = await newAsset('Audit Laptop');
    const phone = await newAsset('Audit Phone');
    await assetService.assignAsset(laptop.id, person.id, null, null);
    await assetService.assignAsset(phone.id, person.id, null, null);
    const stockId = await giveStock(person.id, 3);

    const it = await login('itadmin@company.com');
    const start = await request(app).post('/api/asset-audits').set(it)
      .send({ employeeId: person.id, note: 'Quarterly check' });
    expect(start.status).toBe(201);
    const audit = start.body.data;
    expect(audit.status).toBe('in_progress');
    expect(audit.startedByName).toBe('Test IT Admin');
    expect(audit.counts).toMatchObject({ total: 3, pending: 3 });
    expect(audit.timeline[0]).toMatchObject({ type: 'started', actorName: 'Test IT Admin' });
    expect(audit.timeline[0].note).toContain('Quarterly check');

    const candidates = await request(app).get('/api/asset-audits/candidates').set(it).expect(200);
    const candidate = candidates.body.data.find(row => row.id === person.id);
    expect(candidate).toEqual({
      id: person.id, name: person.name, email: person.email, department: null,
      assetCount: 2, stockCount: 1, openAuditId: audit.id,
    });
    expect(candidates.body.data.some(row => row.email === 'itadmin@company.com')).toBe(false);
    const shortcut = await request(app).get(`/api/asset-audits/candidates?employeeId=${person.id}`).set(it).expect(200);
    expect(shortcut.body.data).toEqual([candidate]);
    await request(app).get('/api/asset-audits/candidates?employeeId=invalid').set(it).expect(400);

    // One open audit per person.
    const again = await request(app).post('/api/asset-audits').set(it).send({ employeeId: person.id });
    expect(again.status).toBe(409);
    expect(again.body.details?.auditId).toBe(audit.id);

    // Cannot complete while items are unchecked.
    expect((await request(app).post(`/api/asset-audits/${audit.id}/complete`).set(it).send({})).status).toBe(409);

    const item = (assetId) => audit.items.find((i) => i.assetId === assetId);
    const stockItem = audit.items.find((i) => i.stockItemId === stockId);
    expect(stockItem).toMatchObject({ kind: 'stock', expectedQuantity: 3, serialMatchesInventory: false });
    expect(item(laptop.id)).toMatchObject({ serialNumber: laptop.serialNumber, serialMatchesInventory: true });

    const scan = await request(app).get(`/api/serial/scan/${encodeURIComponent(item(laptop.id).serialNumber)}`).set(it).expect(200);
    expect(scan.body.data.id).toBe(laptop.id);

    // Missing / damaged need a remark.
    const noRemark = await request(app).patch(`/api/asset-audits/${audit.id}/items/${item(phone.id).id}`).set(it)
      .send({ result: 'missing' });
    expect(noRemark.status).toBe(400);

    await request(app).patch(`/api/asset-audits/${audit.id}/items/${item(laptop.id).id}`).set(it)
      .send({ result: 'verified' }).expect(200);
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${item(phone.id).id}`).set(it)
      .send({ result: 'missing', remarks: 'Left at home, will bring tomorrow' }).expect(200);

    // A short bulk count cannot be "verified".
    const shortVerified = await request(app).patch(`/api/asset-audits/${audit.id}/items/${stockItem.id}`).set(it)
      .send({ result: 'verified', foundQuantity: 2 });
    expect(shortVerified.status).toBe(400);
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${stockItem.id}`).set(it)
      .send({ result: 'missing', foundQuantity: 2, remarks: 'One cable lost' }).expect(200);

    // Changing a finding shows as a re-check.
    const recheck = await request(app).patch(`/api/asset-audits/${audit.id}/items/${item(laptop.id).id}`).set(it)
      .send({ result: 'damaged', remarks: 'Cracked screen corner' });
    expect(recheck.status).toBe(200);

    await request(app).post(`/api/asset-audits/${audit.id}/remarks`).set(it)
      .send({ note: 'Employee was cooperative' }).expect(201);

    const done = await request(app).post(`/api/asset-audits/${audit.id}/complete`).set(it)
      .send({ remarks: 'Follow up on phone and cable' });
    expect(done.status).toBe(200);
    const final = done.body.data;
    expect(final).toMatchObject({ status: 'completed', remarks: 'Follow up on phone and cable', completedByName: 'Test IT Admin' });
    expect(final.counts).toMatchObject({ total: 3, pending: 0, verified: 0, damaged: 1, missing: 2 });
    expect(final.timeline.map((e) => e.type)).toEqual([
      'started', 'item_checked', 'item_checked', 'item_checked', 'item_rechecked', 'remark', 'completed',
    ]);
    expect(final.items.find((i) => i.stockItemId === stockId)).toMatchObject({ foundQuantity: 2, result: 'missing' });

    // The audit records findings only: assets are untouched.
    const { rows } = await pool.query('SELECT status, assigned_to FROM assets WHERE id = ANY($1)', [[laptop.id, phone.id]]);
    rows.forEach((row) => expect(row).toMatchObject({ status: 'in-use', assigned_to: person.id }));

    // Closed: no more findings, but follow-up remarks are allowed.
    expect((await request(app).patch(`/api/asset-audits/${audit.id}/items/${item(phone.id).id}`).set(it)
      .send({ result: 'verified' })).status).toBe(409);
    await request(app).post(`/api/asset-audits/${audit.id}/remarks`).set(it)
      .send({ note: 'Phone returned to office next day' }).expect(201);

    const after = await request(app).get(`/api/asset-audits/candidates?employeeId=${person.id}`).set(it).expect(200);
    expect(after.body.data[0].openAuditId).toBeNull();

    // Serial corrections must invalidate old labels without rewriting the audit.
    await pool.query('UPDATE assets SET serial_number = $1 WHERE id = $2', [`FIX-${unique()}`, laptop.id]);
    const history = await request(app).get(`/api/asset-audits/${audit.id}`).set(it).expect(200);
    expect(history.body.data.items.find((i) => i.assetId === laptop.id)).toMatchObject({
      serialNumber: laptop.serialNumber, currentSerial: expect.stringMatching(/^FIX-/), serialMatchesInventory: false, stillHeld: true,
    });

    // History per employee.
    const list = await request(app).get(`/api/asset-audits?employeeId=${person.id}`).set(it);
    expect(list.status).toBe(200);
    expect(list.body.data.map((a) => a.id)).toEqual([audit.id]);
  });

  it('can be cancelled, and a new audit started afterwards', async () => {
    const person = await newPerson();
    const it = await login('itadmin@company.com');
    const { body: { data: audit } } = await request(app).post('/api/asset-audits').set(it).send({ employeeId: person.id }).expect(201);
    expect(audit.counts.total).toBe(0);
    const cancelled = await request(app).post(`/api/asset-audits/${audit.id}/cancel`).set(it).send({ reason: 'Wrong person' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('cancelled');
    expect(cancelled.body.data.timeline.at(-1)).toMatchObject({ type: 'cancelled', note: 'Wrong person' });
    await request(app).post('/api/asset-audits').set(it).send({ employeeId: person.id }).expect(201);
  });

  it('adds items assigned mid-audit, flags items that left, and keeps counts consistent', async () => {
    const person = await newPerson();
    const laptop = await newAsset('Audit Drift Laptop');
    await assetService.assignAsset(laptop.id, person.id, null, null);
    const stockId = await giveStock(person.id, 2);
    const it = await login('itadmin@company.com');
    const { body: { data: audit } } = await request(app).post('/api/asset-audits').set(it)
      .send({ employeeId: person.id }).expect(201);
    expect(audit.counts.total).toBe(2);
    const laptopItem = audit.items.find((i) => i.assetId === laptop.id);
    const stockItem = audit.items.find((i) => i.stockItemId === stockId);
    expect(laptopItem.stillHeld).toBe(true);

    // Bulk count and result must agree.
    expect((await request(app).patch(`/api/asset-audits/${audit.id}/items/${stockItem.id}`).set(it)
      .send({ result: 'missing', foundQuantity: 2, remarks: 'x' })).status).toBe(400);
    expect((await request(app).patch(`/api/asset-audits/${audit.id}/items/${stockItem.id}`).set(it)
      .send({ result: 'damaged', foundQuantity: 0, remarks: 'x' })).status).toBe(400);
    expect((await request(app).patch(`/api/asset-audits/${audit.id}/items/${stockItem.id}`).set(it)
      .send({ result: 'verified', foundQuantity: 3 })).status).toBe(400);

    // Verify both, then a phone is handed over mid-audit and the laptop returned.
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${laptopItem.id}`).set(it).send({ result: 'verified' }).expect(200);
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${stockItem.id}`).set(it).send({ result: 'verified' }).expect(200);
    const phone = await newAsset('Audit Drift Phone');
    await assetService.assignAsset(phone.id, person.id, null, null);
    await assetService.returnAsset(laptop.id, 'test', null);

    // A stale editor must acknowledge a return before changing the finding.
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${laptopItem.id}`).set(it)
      .send({ result: 'missing', remarks: 'Not here', stillHeld: true }).expect(409);

    // Completing now is refused: the phone has to be checked too.
    expect((await request(app).post(`/api/asset-audits/${audit.id}/complete`).set(it).send({})).status).toBe(409);
    const { body: { data: synced } } = await request(app).get(`/api/asset-audits/${audit.id}`).set(it).expect(200);
    expect(synced.counts).toMatchObject({ total: 3, pending: 1 });
    expect(synced.items.find((i) => i.assetId === laptop.id).stillHeld).toBe(false);
    const phoneItem = synced.items.find((i) => i.assetId === phone.id);
    expect(phoneItem.result).toBe('pending');
    expect(synced.timeline.filter((e) => e.type === 'item_added')).toHaveLength(1);

    // Reading again adds nothing twice.
    const { body: { data: again } } = await request(app).get(`/api/asset-audits/${audit.id}`).set(it).expect(200);
    expect(again.timeline.filter((e) => e.type === 'item_added')).toHaveLength(1);

    // Saving the same finding twice logs it once.
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${phoneItem.id}`).set(it).send({ result: 'verified' }).expect(200);
    const { body: { data: same } } = await request(app).patch(`/api/asset-audits/${audit.id}/items/${phoneItem.id}`).set(it)
      .send({ result: 'verified' }).expect(200);
    expect(same.timeline.filter((e) => e.itemId === phoneItem.id && e.type !== 'item_added')).toHaveLength(1);

    await request(app).post(`/api/asset-audits/${audit.id}/complete`).set(it).send({}).expect(200);

    // Cancelled audits take no more remarks.
    const { body: { data: second } } = await request(app).post('/api/asset-audits').set(it).send({ employeeId: person.id }).expect(201);
    await request(app).post(`/api/asset-audits/${second.id}/cancel`).set(it).send({}).expect(200);
    expect((await request(app).post(`/api/asset-audits/${second.id}/remarks`).set(it).send({ note: 'late' })).status).toBe(409);
  });

  it('reopens a checked bulk item when the employee is given more of it', async () => {
    const person = await newPerson();
    const stockId = await giveStock(person.id, 2);
    const it = await login('itadmin@company.com');
    const { body: { data: audit } } = await request(app).post('/api/asset-audits').set(it).send({ employeeId: person.id }).expect(201);
    const [item] = audit.items;
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${item.id}`).set(it).send({ result: 'verified' }).expect(200);

    // Fewer is left alone; more reopens it.
    await pool.query('UPDATE stock_holdings SET quantity = 1 WHERE stock_item_id = $1 AND employee_id = $2', [stockId, person.id]);
    const { body: { data: fewer } } = await request(app).get(`/api/asset-audits/${audit.id}`).set(it).expect(200);
    expect(fewer.items[0]).toMatchObject({ result: 'verified', expectedQuantity: 2, heldQuantity: 1 });

    // Checked again, what counts is what they hold now.
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${item.id}`).set(it).send({ result: 'verified', foundQuantity: 2 }).expect(400);
    const { body: { data: rechecked } } = await request(app).patch(`/api/asset-audits/${audit.id}/items/${item.id}`).set(it)
      .send({ result: 'verified', foundQuantity: 1 }).expect(200);
    expect(rechecked.items[0]).toMatchObject({ result: 'verified', expectedQuantity: 1, foundQuantity: 1 });

    await pool.query('UPDATE stock_holdings SET quantity = 3 WHERE stock_item_id = $1 AND employee_id = $2', [stockId, person.id]);
    const { body: { data: more } } = await request(app).get(`/api/asset-audits/${audit.id}`).set(it).expect(200);
    expect(more.items[0]).toMatchObject({ result: 'pending', expectedQuantity: 3, foundQuantity: null });
    expect(more.timeline.at(-1)).toMatchObject({ type: 'item_reopened' });
    expect(more.timeline.at(-1).note).toContain('from 1 to 3');
    expect((await request(app).post(`/api/asset-audits/${audit.id}/complete`).set(it).send({})).status).toBe(409);
  });

  it('asks again after a new handover, and forgets old findings of a deleted asset', async () => {
    const person = await newPerson();
    const laptop = await newAsset('Audit Boomerang');
    const it = await login('itadmin@company.com');
    const check = async (data) => {
      const { body: { data: audit } } = await request(app).post('/api/asset-audits').set(it).send({ employeeId: person.id }).expect(201);
      await request(app).patch(`/api/asset-audits/${audit.id}/items/${audit.items[0].id}`).set(it).send(data).expect(200);
      await request(app).post(`/api/asset-audits/${audit.id}/complete`).set(it).send({}).expect(200);
    };
    const status = async () => (await request(app).get('/api/asset-audits/overview').set(it).expect(200))
      .body.data.employees.find((row) => row.employeeId === person.id);
    const missing = async () => (await request(app).get(`/api/asset-audits/reports/missing?q=${encodeURIComponent('Audit Boomerang')}`).set(it).expect(200))
      .body.data.rows.filter((row) => row.serial === laptop.serialNumber);

    await assetService.assignAsset(laptop.id, person.id, null, null);
    await check({ result: 'missing', remarks: 'Not at desk' });
    expect((await status()).counts).toMatchObject({ missing: 1, pending: 0 });
    expect(await missing()).toHaveLength(1);
    await assetService.returnAsset(laptop.id, null);
    await assetService.assignAsset(laptop.id, person.id, null, null);
    expect(await status()).toMatchObject({ status: 'recheck', counts: { missing: 0, pending: 1 } });

    await check({ result: 'verified' });
    expect(await missing()).toEqual([]);
    await assetService.returnAsset(laptop.id, null);
    await assetService.deleteAsset(laptop.id, true);
    expect(await missing()).toEqual([]);
  });

  it('is limited by permission and to other people', async () => {
    const person = await newPerson();
    const employee = await login('employee@company.com');
    expect((await request(app).get('/api/asset-audits').set(employee)).status).toBe(403);
    await request(app).get('/api/asset-audits/candidates').set(employee).expect(403);
    expect((await request(app).post('/api/asset-audits').set(employee).send({ employeeId: person.id })).status).toBe(403);

    const hr = await login('hr@company.com');
    expect((await request(app).post('/api/asset-audits').set(hr).send({ employeeId: person.id })).status).toBe(403);

    const it = await login('itadmin@company.com');
    const itId = (await pool.query("SELECT id FROM employees WHERE email = 'itadmin@company.com'")).rows[0].id;
    const own = await request(app).post('/api/asset-audits').set(it).send({ employeeId: itId });
    expect(own.status).toBe(403);
  });
});

it('confirms only selected audit labels and rejects stale batches atomically', async () => {
  const auth = await login('itadmin@company.com');
  const people = [await newPerson(), await newPerson()];
  for (const person of people) {
    const asset = await newAsset('Label laptop');
    await assetService.assignAsset(asset.id, person.id, null, null);
    await request(app).post('/api/asset-audits').set(auth).send({ employeeId: person.id }).expect(201);
  }
  const url = '/api/asset-audits/labels';
  const list = async () => (await request(app).get(url).set(auth).expect(200)).body.data
    .filter(row => people.some(person => row.employeeId === person.id));
  const labels = await list();
  expect(labels).toHaveLength(2);
  await request(app).post(url).set(auth).send({ labels: [labels[0], { ...labels[1], result: 'verified' }] }).expect(409);
  expect((await list()).every(row => !row.printedAt)).toBe(true);
  await request(app).post(url).set(auth).send({ labels: [labels[0], {...labels[1], serialNumber:'stale'}] }).expect(409);
  expect((await list()).every(row => !row.printedAt)).toBe(true);
  await request(app).post(url).set(auth).send({ labels: [labels[0]] }).expect(200);
  expect((await list()).filter(row => row.printedAt).map(row => row.id)).toEqual([labels[0].id]);
  // A QR encodes the original case even though scanner lookup ignores it.
  await pool.query('UPDATE assets SET serial_number = $1 WHERE id = $2', [labels[0].serialNumber.toLowerCase(), labels[0].assetId]);
  expect((await list()).every(row => !row.printedAt)).toBe(true);
  // The code holds the serial, so a corrected serial needs a new label.
  await pool.query('UPDATE assets SET serial_number = $1 WHERE id = $2', [`FIX-${unique()}`, labels[0].assetId]);
  expect((await list()).every(row => !row.printedAt)).toBe(true);
  await request(app).post(url).set(auth).send({ labels: [labels[0]] }).expect(409);
});

it('guards concurrent findings and closure, keeps historical counts and blocks labels after a missing finding', async () => {
  const person = await newPerson();
  const laptop = await newAsset('Revision laptop');
  await assetService.assignAsset(laptop.id, person.id, null, null);
  const auth = await login('itadmin@company.com');
  const root = '/api/asset-audits';
  const start = async () => (await request(app).post(root).set(auth).send({ employeeId: person.id }).expect(201)).body.data;
  const audit = await start();
  const url = root + '/' + audit.id;
  const [item] = audit.items;
  const save = data => request(app).patch(url + '/items/' + item.id).set(auth).send({ revision: item.revision, ...data });
  const results = await Promise.all([save({ result: 'verified' }), save({ result: 'damaged', remarks: 'Dent' })]);
  expect(results.map(res => res.status).sort()).toEqual([200, 409]);
  const saved = results.find(res => res.status === 200).body.data;
  expect(saved.timeline).toHaveLength(2);
  expect(saved.items[0].revision).toBeGreaterThan(item.revision);
  for (const action of ['complete', 'cancel']) {
    await request(app).post(url + '/' + action).set(auth).send({ revision: audit.revision }).expect(409);
  }
  await request(app).post(url + '/complete').set(auth).send({ revision: saved.revision }).expect(200);
  const label = (await request(app).get(root + '/labels').set(auth)).body.data.find(row => row.id === item.id);
  expect(label).toBeDefined();
  await giveStock(person.id, 2);
  const newer = await start();
  const device = newer.items.find(row => row.assetId === laptop.id);
  await request(app).patch(root + '/' + newer.id + '/items/' + device.id).set(auth)
    .send({ result: 'missing', remarks: 'Not at desk', revision: device.revision }).expect(200);
  expect((await request(app).get(url).set(auth)).body.data.items[0].missingInLatestAudit).toBe(true);
  await request(app).post(root + '/labels').set(auth).send({ labels: [label] }).expect(409);
  const stock = newer.items.find(row => row.kind === 'stock');
  await pool.query('UPDATE stock_holdings SET quantity = 3 WHERE employee_id = $1', [person.id]);
  await request(app).patch(root + '/' + newer.id + '/items/' + stock.id).set(auth)
    .send({ result: 'missing', remarks: 'One short', expectedQuantity: 2, foundQuantity: 1, revision: stock.revision }).expect(409);
  const report = await request(app).get(root + '/reports/employees').query({ from: '2020-01-01', to: '2099-01-01', q: person.email }).set(auth).expect(200);
  expect(report.body.data.rows).toMatchObject([{ auditId: audit.id, total: 1, pending: 0, status: 'Completed' }]);
  await request(app).post(root + '/' + newer.id + '/cancel').set(auth).send({}).expect(200);
  await request(app).post(root + '/labels').set(auth).send({ labels: [label] }).expect(200);
  await request(app).get(root + '/9999999999').set(auth).expect(400);
});
