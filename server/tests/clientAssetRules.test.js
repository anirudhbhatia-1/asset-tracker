import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import app from '../index';
import { pool } from '../db';
import * as assetService from '../services/assetService';
import employeeService from '../services/employeeService';
import offboardingService from '../services/offboardingService';

// Client-owned assets belong to the client: assign, then return to the
// client. Never retired, reassigned or deleted — by anyone.
const created = { assets: [], employees: [] };
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
let director;
let dirAuth;

beforeAll(async () => {
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@company.com', password: 'password' });
  dirAuth = { Authorization: `Bearer ${res.body.data.token}` };
  director = (await request(app).get('/api/auth/me').set(dirAuth)).body.data;
});
afterAll(async () => {
  await pool.query('DELETE FROM offboarding_requests WHERE employee_id = ANY($1)', [created.employees]);
  await pool.query('DELETE FROM assets WHERE id = ANY($1)', [created.assets]);
  await pool.query('DELETE FROM employees WHERE id = ANY($1)', [created.employees]);
});

const newPerson = async () => {
  const employee = await employeeService.createEmployee({ name: 'Client Rule Person', email: `clr.${unique()}@company.com` });
  created.employees.push(employee.id);
  return employee;
};
const fields = (extra = {}) => ({
  name: 'Client Rule Laptop', serialNumber: `CLR-${unique()}`, categoryId: 1, assetType: 'client', clientName: 'Acme', ...extra,
});
const register = async (extra) => {
  const asset = await assetService.createAsset(fields(extra));
  created.assets.push(asset.id);
  return asset;
};
// With an employee, the only way a client's asset is registered for use.
const issued = async (person, extra = {}) => register({ status: 'in-use', assignedTo: (person || await newPerson()).id, ...extra });

describe('client-owned assets', () => {
  it('are registered with their holder and go back to the client, never to anyone else', async () => {
    const [first, second] = [await newPerson(), await newPerson()];
    const res = await request(app).post('/api/assets').set(dirAuth)
      .send(fields({ status: 'in-use', assignedTo: first.id, assignmentNote: 'With backpack' }));
    expect(res.status).toBe(201);
    const { id } = res.body.data;
    created.assets.push(id);
    expect(res.body.data).toMatchObject({ status: 'in-use', assignedTo: first.id });
    const { rows: [event] } = await pool.query("SELECT note FROM asset_history WHERE asset_id = $1 AND event_type = 'assigned'", [id]);
    expect(event.note).toBe('With backpack');

    const back = await request(app).post(`/api/assets/${id}/return`).set(dirAuth).send({});
    expect(back.status).toBe(200);
    expect(back.body.data.status).toBe('returned');
    expect((await request(app).post(`/api/assets/${id}/assign`).set(dirAuth).send({ employeeId: second.id })).status).toBe(409);
  });

  it('are never kept in stock: not when added, nor as an accessory, nor in the database', async () => {
    const res = await request(app).post('/api/assets').set(dirAuth).send(fields());
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual({ field: 'selectedEmployeeId' });
    await expect(assetService.createAsset(fields({
      assetType: 'company', subAssets: [{ serialNumber: `CLR-A-${unique()}`, assetType: 'client' }],
    }))).rejects.toMatchObject({ statusCode: 400, details: { field: 'accessory-0' } });
    const asset = await issued();
    await expect(pool.query("UPDATE assets SET status = 'available', assigned_to = NULL WHERE id = $1", [asset.id]))
      .rejects.toMatchObject({ constraint: 'assets_client_never_in_stock' });
  });

  it('leave stock when a company asset turns out to be the client’s, but stay with a current holder', async () => {
    const [stocked, held] = [await register({ assetType: 'company' }),
      await issued(null, { assetType: 'company' })];
    for (const [asset, status] of [[stocked, 'returned'], [held, 'in-use']]) {
      const res = await request(app).patch(`/api/assets/${asset.id}`).set(dirAuth).send({ assetType: 'client' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ assetType: 'client', status });
    }
    const { rows } = await pool.query("SELECT note FROM asset_history WHERE asset_id = $1 AND event_type = 'updated'", [stocked.id]);
    expect(rows[0].note).toMatch(/marked as returned to client/);
  });

  it('cannot be retired or deleted, even by a Director', async () => {
    const asset = await issued();
    const retire = await request(app).post(`/api/assets/${asset.id}/retire`).set(dirAuth).send({ confirm: true });
    expect(retire.status).toBe(409);
    expect(retire.body.reason).toBe('CLIENT_ASSET_LOCKED');
    const del = await request(app).delete(`/api/assets/${asset.id}`).set(dirAuth).send({ confirm: true });
    expect(del.status).toBe(409);
    expect((await assetService.getAssetById(asset.id)).status).toBe('in-use');
  });

  it('cannot be reassigned straight to someone else while in use', async () => {
    const [first, second] = [await newPerson(), await newPerson()];
    const asset = await issued(first);
    const res = await request(app).post(`/api/assets/${asset.id}/assign`).set(dirAuth).send({ employeeId: second.id });
    expect(res.status).toBe(409);
    expect((await assetService.getAssetById(asset.id)).assignedTo).toBe(first.id);
  });

  it('cannot be switched to company-owned (which would allow retiring it), or created as retired', async () => {
    const asset = await issued();
    const res = await request(app).patch(`/api/assets/${asset.id}`).set(dirAuth).send({ assetType: 'company' });
    expect(res.status).toBe(400);
    await expect(assetService.createAsset(fields({ status: 'retired' }))).rejects.toMatchObject({ statusCode: 400 });
  });

  it('cannot be written off as missing at an exit', async () => {
    const leaver = await newPerson();
    const asset = await issued(leaver);
    const exit = await offboardingService.createRequest(director, { employeeId: leaver.id, lastWorkingDate: '2026-10-30' });
    const item = exit.items.find((i) => i.assetId === asset.id);
    await expect(offboardingService.resolveItem(exit.id, item.id, { outcome: 'missing' }, director))
      .rejects.toMatchObject({ statusCode: 409 });
    // Returning it (to the client) still works.
    await offboardingService.resolveItem(exit.id, item.id, { outcome: 'returned' }, director);
    expect((await assetService.getAssetById(asset.id)).status).toBe('returned');
  });

  it('are rejected by the CSV import when in stock, stated or implied', async () => {
    const csv = 'name,serial_number,category,ownership,client_name,status\n'
      + `Stated,CLR-CSV-${unique()},Laptop,client,Acme,available\nImplied,CLR-CSV-${unique()},Laptop,,Acme,\n`;
    const res = await request(app).post('/api/assets/import-csv?dryRun=true').set(dirAuth)
      .attach('file', Buffer.from(csv), 'assets.csv');
    expect(JSON.stringify(res.body).match(/client-owned assets are not kept in stock/g)).toHaveLength(2);
  });

  it('is rejected by the CSV import when marked retired', async () => {
    const csv = `name,serial_number,category,ownership,client_name,status\nCsv Client Laptop,CLR-CSV-${unique()},Laptop,client,Acme,retired\n`;
    const res = await request(app).post('/api/assets/import-csv?dryRun=true').set(dirAuth)
      .attach('file', Buffer.from(csv), 'assets.csv');
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).toMatch(/client-owned assets cannot be retired/);
  });
});
