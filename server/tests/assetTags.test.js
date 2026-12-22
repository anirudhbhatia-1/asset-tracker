import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import app from '../index';
import { pool } from '../db';
import * as assetService from '../services/assetService';
import employeeService from '../services/employeeService';

const created = { assets: [], employees: [], categories: [] };
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const numberOf = (tag) => Number(tag.split('-')[2]);
let admin;

const login = async (email) => {
  const res = await request(app).post('/api/auth/login').send({ email, password: 'password' });
  return { Authorization: `Bearer ${res.body.data.token}` };
};
const newAsset = async (overrides = {}) => {
  const asset = await assetService.createAsset({ name: 'Tag Test', serialNumber: `TAG-${unique()}`, categoryId: 1, ...overrides });
  created.assets.push(asset.id);
  return asset;
};
const newPerson = async (name = 'Tag Test Person') => {
  const person = await employeeService.createEmployee({ name, email: `tag.${unique()}@company.com`, department: 'Tag Dept' });
  created.employees.push(person.id);
  return person;
};
// Audits everything a person holds: findings is { [assetId]: result }.
const auditPerson = async (person, findings, { complete = true } = {}) => {
  const { body: { data: audit } } = await request(app).post('/api/asset-audits').set(admin).send({ employeeId: person.id }).expect(201);
  for (const item of audit.items) {
    const result = findings[item.assetId];
    if (!result) continue;
    await request(app).patch(`/api/asset-audits/${audit.id}/items/${item.id}`).set(admin)
      .send({ result, remarks: result === 'verified' ? undefined : `Found ${result}` }).expect(200);
  }
  if (complete) await request(app).post(`/api/asset-audits/${audit.id}/complete`).set(admin).send({}).expect(200);
  return audit.id;
};

beforeAll(async () => { admin = await login('itadmin@company.com'); });
afterAll(async () => {
  await pool.query('DELETE FROM asset_audits WHERE employee_id = ANY($1)', [created.employees]);
  await pool.query('DELETE FROM asset_history WHERE asset_id = ANY($1)', [created.assets]);
  await pool.query('DELETE FROM assets WHERE id = ANY($1)', [created.assets]);
  await pool.query('DELETE FROM employees WHERE id = ANY($1)', [created.employees]);
  await pool.query('DELETE FROM categories WHERE id = ANY($1)', [created.categories]);
});

describe('permanent Asset IDs', () => {
  it('numbers each kind of asset on its own and keeps the serial separate', async () => {
    const laptop = await newAsset();
    const monitor = await newAsset({ categoryId: 2 });
    const next = await newAsset();
    const uncategorised = await newAsset({ categoryId: null });
    const client = await newAsset({ assetType: 'client', clientName: 'Acme', status: 'returned' });
    const nextClient = await newAsset({ assetType: 'client', clientName: 'Acme', status: 'returned' });
    // Client-owned assets have their own series and use up no company numbers.
    expect(client.assetTag).toMatch(/^CLI-LAP-\d{4,}$/);
    expect(numberOf(nextClient.assetTag)).toBe(numberOf(client.assetTag) + 1);
    expect(laptop.assetTag).toMatch(/^TV-LAP-\d{4,}$/);
    expect(monitor.assetTag).toMatch(/^TV-MON-\d{4,}$/);
    expect(uncategorised.assetTag).toMatch(/^TV-ACC-\d{4,}$/);
    expect(numberOf(next.assetTag)).toBeGreaterThan(numberOf(laptop.assetTag));
    expect(laptop.serialNumber).toMatch(/^TAG-/);
  });

  it('gives unique IDs to assets created at the same time and to accessories', async () => {
    const assets = await Promise.all(Array.from({ length: 8 }, () => newAsset()));
    expect(new Set(assets.map((asset) => asset.assetTag)).size).toBe(8);
    const parent = await newAsset({ subAssets: [{ name: 'Charger', serialNumber: `SUB-${unique()}`, categoryId: null }] });
    const { rows: [child] } = await pool.query('SELECT id, asset_tag FROM assets WHERE parent_id = $1', [parent.id]);
    created.assets.unshift(child.id);
    expect(child.asset_tag).toMatch(/^TV-ACC-/);
  });

  it('never changes: not on transfer, edit, category change or direct update', async () => {
    const asset = await newAsset();
    const [first, second] = [await newPerson(), await newPerson()];
    await assetService.assignAsset(asset.id, first.id);
    await assetService.assignAsset(asset.id, second.id, null, null, null, { reassign: true });
    await assetService.updateAsset(asset.id, { categoryId: 2, serialNumber: `TAG-${unique()}`, assetTag: 'TV-LAP-9999' });
    const after = await assetService.getAssetById(asset.id);
    expect(after.assetTag).toBe(asset.assetTag);
    // Both holders stay on the history.
    expect(after.history.filter((event) => event.eventType === 'assigned').map((event) => event.employeeId).sort())
      .toEqual([first.id, second.id].sort());
    await expect(pool.query("UPDATE assets SET asset_tag = 'TV-LAP-9999' WHERE id = $1", [asset.id])).rejects.toThrow(/permanent/);
  });

  it('is not reused after an asset is deleted, and grows past 9999', async () => {
    const asset = await newAsset();
    await pool.query('DELETE FROM asset_history WHERE asset_id = $1', [asset.id]);
    await pool.query('DELETE FROM assets WHERE id = $1', [asset.id]);
    const next = await newAsset();
    expect(numberOf(next.assetTag)).toBeGreaterThan(numberOf(asset.assetTag));
    const { rows: [row] } = await pool.query("SELECT format_asset_tag('TV-LAP', 12345) AS big, format_asset_tag('CLI-LAP', 7) AS small");
    expect(row).toEqual({ big: 'TV-LAP-12345', small: 'CLI-LAP-0007' });
  });

  it('rejects blank asset names and serials before they reach label printing', async () => {
    const asset = await newAsset();
    for (const field of ['name', 'serialNumber']) {
      const data = { name: 'Validation test', serialNumber: `VALID-${unique()}`, categoryId: 1, [field]: '   ' };
      await request(app).post('/api/assets').set(admin).send(data).expect(400);
      await request(app).patch(`/api/assets/${asset.id}`).set(admin).send({ [field]: '   ' }).expect(400);
    }
    expect(await assetService.getAssetById(asset.id)).toMatchObject({ serialNumber: asset.serialNumber, name: asset.name });
  });

  it('refuses an Asset ID typed or scanned as a serial number', async () => {
    const asset = await newAsset();
    const person = { categoryId: 1, name: 'Copy' };
    await expect(assetService.createAsset({ ...person, serialNumber: asset.assetTag.toLowerCase() })).rejects.toThrow(/is an Asset ID/);
    await expect(assetService.createAsset({ ...person, serialNumber: `T-${unique()}`, subAssets: [{ serialNumber: 'CLI-ACC-0001' }] }))
      .rejects.toThrow(/is an Asset ID/);
    await expect(assetService.updateAsset(asset.id, { serialNumber: 'TV-MON-0001' })).rejects.toThrow(/is an Asset ID/);
  });

  it('classifies stands, mounts and headphones as accessories', async () => {
    const { rows } = await pool.query(`SELECT n, default_tag_prefix(n) AS code FROM unnest($1::text[]) n`, [[
      'Laptop', 'Laptop Stand', 'Monitor Mount', 'Monitors', 'Headphone', 'Mobile Phone', 'Printer', 'Network Switch', 'Desktop', 'USB Hub',
    ]]);
    expect(Object.fromEntries(rows.map((row) => [row.n, row.code]))).toEqual({
      Laptop: 'LAP', 'Laptop Stand': 'ACC', 'Monitor Mount': 'ACC', Monitors: 'MON', Headphone: 'ACC',
      'Mobile Phone': 'MOB', Printer: 'PRN', 'Network Switch': 'NET', Desktop: 'DSK', 'USB Hub': 'ACC',
    });
  });

  it('scans by Asset ID in any case, still by serial, and shows the last audit', async () => {
    const asset = await newAsset();
    const person = await newPerson();
    await assetService.assignAsset(asset.id, person.id);
    const scan = async (code) => (await request(app).get(`/api/serial/scan/${encodeURIComponent(code)}`).set(admin).expect(200)).body.data;
    expect(await scan(asset.assetTag.toLowerCase())).toMatchObject({ id: asset.id, lastAudit: null });
    await auditPerson(person, { [asset.id]: 'damaged' });
    expect(await scan(asset.serialNumber)).toMatchObject({
      id: asset.id, assetTag: asset.assetTag, assigneeName: person.name,
      lastAudit: { result: 'damaged', checkedByName: 'Test IT Admin' },
    });
    await request(app).get('/api/serial/scan/TV-LAP-99999999').set(admin).expect(404);
    const found = await request(app).get(`/api/assets?q=${asset.assetTag}`).set(admin).expect(200);
    expect(found.body.data.map((row) => row.id)).toContain(asset.id);
  });
});

describe('category label settings', () => {
  it('saves a size and Asset ID code, resets to default, and rejects unusable sizes', async () => {
    const { body: { data: category } } = await request(app).post('/api/categories').set(admin)
      .send({ name: `Printer ${unique()}` }).expect(201);
    created.categories.push(category.id);
    expect(category).toMatchObject({ tagPrefix: 'PRN', labelSettings: { qrMm: null, widthMm: null, heightMm: null, layout: null } });

    const put = (data) => request(app).put(`/api/categories/${category.id}`).set(admin).send(data);
    const saved = await put({ tagPrefix: 'prt', labelSettings: { qrMm: 18.5, widthMm: 40, heightMm: 30, layout: 'compact' } }).expect(200);
    expect(saved.body.data).toMatchObject({ tagPrefix: 'PRT', labelSettings: { qrMm: 18.5, widthMm: 40, heightMm: 30, layout: 'compact' } });
    expect((await newAsset({ categoryId: category.id })).assetTag).toMatch(/^TV-PRT-0001$/);

    // Changing something else leaves the size alone; null resets it.
    expect((await put({ description: 'x' }).expect(200)).body.data.labelSettings.qrMm).toBe(18.5);
    expect((await put({ labelSettings: { qrMm: null } }).expect(200)).body.data.labelSettings)
      .toEqual({ qrMm: null, widthMm: null, heightMm: null, layout: null });
    await put({ labelSettings: { qrMm: 5 } }).expect(400);
    await put({ tagPrefix: 'TOOLONG' }).expect(400);
    await request(app).put(`/api/categories/${category.id}`).set(await login('employee@company.com')).send({ tagPrefix: 'XX' }).expect(403);
    await pool.query('DELETE FROM asset_history WHERE asset_id = $1', [created.assets.at(-1)]);
    await pool.query('DELETE FROM assets WHERE id = $1', [created.assets.pop()]);
    await pool.query("DELETE FROM asset_tag_counters WHERE series = 'TV-PRT'");
  });
});

describe('labels, dashboard and reports', () => {
  it('follows an employee from audit to labels, dashboard and every report format', async () => {
    const person = await newPerson(`Report Person ${unique()}`);
    const [ok, broken, lost] = [await newAsset({ name: 'Report Laptop' }), await newAsset({ categoryId: 2 }), await newAsset()];
    for (const asset of [ok, broken, lost]) await assetService.assignAsset(asset.id, person.id);
    const overview = async (query = '') => (await request(app).get(`/api/asset-audits/overview${query}`).set(admin).expect(200)).body.data;
    const mine = (data) => data.employees.find((row) => row.employeeId === person.id);
    expect(mine(await overview())).toMatchObject({ status: 'not_started', completion: 0, counts: { total: 3, pending: 3 } });

    const auditId = await auditPerson(person, { [ok.id]: 'verified', [broken.id]: 'damaged', [lost.id]: 'missing' });
    const data = await overview();
    expect(mine(data)).toMatchObject({
      status: 'completed', completion: 100, auditId, auditorName: 'Test IT Admin',
      counts: { total: 3, verified: 1, damaged: 1, missing: 1, pending: 0 },
    });
    expect(data.counts.total).toBe(data.employees.reduce((sum, row) => sum + row.counts.total, 0));
    expect(data.counts.total).toBe(data.counts.verified + data.counts.damaged + data.counts.missing + data.counts.pending);
    // Audits before the chosen date don't count.
    expect(mine(await overview('?since=2099-01-01'))).toMatchObject({ status: 'not_started', counts: { pending: 3 } });

    // Something handed over later needs checking.
    const late = await newAsset();
    await assetService.assignAsset(late.id, person.id);
    expect(mine(await overview())).toMatchObject({ status: 'recheck', completion: 75, counts: { total: 4, pending: 1 } });

    // Labels: verified and damaged are offered, missing never.
    const labels = async (id = person.id) => (await request(app).get('/api/asset-audits/labels').set(admin).expect(200)).body.data
      .filter((row) => row.employeeId === id);
    const list = await labels();
    expect(Object.fromEntries(list.map((row) => [row.assetId, row.result]))).toEqual({ [ok.id]: 'verified', [broken.id]: 'damaged' });
    const label = list.find((row) => row.assetId === ok.id);
    expect(label).toMatchObject({ assetTag: ok.assetTag, categoryName: 'Laptop', labelSettings: { qrMm: null }, printedAt: null });
    await request(app).post('/api/asset-audits/labels').set(admin)
      .send({ labels: [{ id: label.id, assetId: label.assetId, serialNumber: label.serialNumber }] }).expect(200);

    // The printed label stays valid when the laptop moves to someone else.
    const next = await newPerson();
    await assetService.assignAsset(ok.id, next.id, null, null, null, { reassign: true });
    await auditPerson(next, { [ok.id]: 'verified' });
    expect((await labels(next.id))[0]).toMatchObject({ assetId: ok.id, assetTag: ok.assetTag });
    expect((await labels(next.id))[0].printedAt).not.toBeNull();

    // One asset's audit history covers both holders.
    const findings = await request(app).get(`/api/asset-audits/assets/${ok.id}/findings`).set(admin).expect(200);
    expect(findings.body.data.map((row) => row.employeeName)).toEqual([next.name, person.name]);

    const report = async (type, query = '') => (await request(app)
      .get(`/api/asset-audits/reports/${type}?q=${encodeURIComponent(person.name)}${query}`).set(admin).expect(200)).body.data;
    expect((await report('missing')).rows).toEqual([expect.objectContaining({
      assetTag: lost.assetTag, employee: person.name, department: 'Tag Dept', remarks: 'Found missing', currently: `With ${person.name}`,
    })]);
    expect((await report('damaged')).rows.map((row) => row.assetTag)).toEqual([broken.assetTag]);
    expect((await report('assets')).total).toBe(3);
    expect((await report('missing', '&to=2020-01-01')).rows).toEqual([]);
    expect((await report('employees')).rows).toEqual([expect.objectContaining({ employee: person.name, status: 'New items to check' })]);

    // Found again in a later audit: off the missing report by itself.
    await auditPerson(person, { [broken.id]: 'verified', [lost.id]: 'verified', [late.id]: 'verified' });
    // Opening the earlier audit and printing from there can still be recorded.
    const older = list.find((row) => row.assetId === broken.id);
    await request(app).post('/api/asset-audits/labels').set(admin)
      .send({ labels: [{ id: older.id, assetId: older.assetId, serialNumber: older.serialNumber }] }).expect(200);
    expect((await labels()).find((row) => row.assetId === broken.id).printedAt).not.toBeNull();
    expect((await report('missing')).rows).toEqual([]);
    expect((await report('damaged')).rows).toEqual([]);

    const download = (type, format) => request(app).get(`/api/asset-audits/reports/${type}?format=${format}&q=${encodeURIComponent(person.name)}`)
      .set(admin).buffer(true).parse((res, done) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      }).expect(200);
    for (const type of ['employees', 'assets', 'missing', 'damaged']) {
      const pdf = await download(type, 'pdf');
      expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.headers['content-disposition']).toMatch(/\.pdf$/);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load((await download(type, 'xlsx')).body);
      expect(book.worksheets[0].getRow(4).getCell(1).value).toBe(type === 'employees' ? 'Employee' : 'Asset ID');
    }
  });

  it('checks permissions and filters', async () => {
    const employee = await login('employee@company.com');
    for (const path of ['overview', 'reports/missing', 'assets/1/findings', 'labels']) {
      await request(app).get(`/api/asset-audits/${path}`).set(employee).expect(403);
    }
    await request(app).get('/api/asset-audits/reports/everything').set(admin).expect(400);
    await request(app).get('/api/asset-audits/reports/missing?from=2026-02-31').set(admin).expect(400);
    await request(app).get('/api/asset-audits/reports/missing?from=2026-12-02&to=2026-12-01').set(admin).expect(400);
    await request(app).get('/api/asset-audits/reports/missing?q=a&q=b').set(admin).expect(400);
  });
});
