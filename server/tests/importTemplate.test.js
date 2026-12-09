import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAssetImportTemplate, TEMPLATE_SHEETS } from '../services/importTemplateService';
import { importAssetsFromExcel } from '../services/importExportService';
import { createImportTestDb, STANDARD_CATEGORIES } from './importTestDb';

const files = [];
afterEach(async () => { await Promise.all(files.splice(0).map((file) => rm(file, { force: true }))); });

const templatePool = {
  query: async (sql) => {
    if (/FROM categories/.test(sql)) return { rows: STANDARD_CATEGORIES.map(({ name }) => ({ name })) };
    if (/FROM locations/.test(sql)) return { rows: [{ name: 'Bangalore' }, { name: 'Mumbai' }] };
    if (/FROM employees/.test(sql)) {
      expect(sql).toMatch(/deleted_at IS NULL/);
      return { rows: [{ email: 'a@x.com' }, { email: 'b@x.com' }] };
    }
    throw new Error(`unexpected query ${sql}`);
  },
};

const db = () => createImportTestDb({
  categories: STANDARD_CATEGORIES,
  locations: ['Bangalore', 'Mumbai'],
  employees: [
    { id: 1, name: 'A Person', email: 'a@x.com', deleted_at: null },
    { id: 2, name: 'B Person', email: 'b@x.com', deleted_at: null },
  ],
});

// Writes { header: value } rows into a template sheet below its headers.
const fill = (sheet, rows) => {
  const columns = new Map();
  sheet.getRow(1).eachCell((cell, col) => columns.set(cell.value, col));
  rows.forEach((values, i) => {
    for (const [header, value] of Object.entries(values)) {
      expect(columns.has(header), `${sheet.name} has ${header}`).toBe(true);
      sheet.getCell(i + 2, columns.get(header)).value = value;
    }
  });
};

describe('Excel import template', () => {
  it('has the four item sheets in the strict layout, plus a guide and dropdown lists', async () => {
    const workbook = await buildAssetImportTemplate({ pool: templatePool });

    expect(workbook.worksheets.map((sheet) => sheet.name))
      .toEqual(['How to fill', 'Lists', 'Laptops', 'Headphones', 'Keyboard Mouse', 'Client Laptops']);
    expect(workbook.getWorksheet('Lists').state).toBe('hidden');
    for (const { name, columns } of TEMPLATE_SHEETS) {
      const headers = columns.map((column) => column.header);
      for (const required of ['Serial Number', 'Status', 'Issued To Email', 'Date of Issue', 'Category', 'Location', 'Parent Serial']) {
        expect(headers, name).toContain(required);
      }
      expect(headers.some((header) => ['Return Date', 'Returned On'].includes(header)), name).toBe(true);
      const sheet = workbook.getWorksheet(name);
      expect(sheet.getCell('A1').value).toBe('Serial Number');
      expect(sheet.getCell('A1').note).toMatch(/Required/);
    }
    const emails = [];
    workbook.getWorksheet('Lists').getColumn(5).eachCell((cell, row) => { if (row > 1 && cell.value) emails.push(cell.value); });
    expect(emails).toEqual(['a@x.com', 'b@x.com']);
  });

  it('imports a filled template, ignoring the guide and list sheets', async () => {
    const workbook = await buildAssetImportTemplate({ pool: templatePool });
    fill(workbook.getWorksheet('Keyboard Mouse'), [
      { 'Serial Number': 'MOUSE-1', Status: 'in-use', 'Issued To Email': 'a@x.com', 'Date of Issue': new Date(Date.UTC(2026, 10, 1)),
        Category: 'Keyboard & Mouse', 'Hardware Type': 'Wireless Mouse', Brand: 'Lenovo', 'Purchase Price': 540, Location: 'Mumbai' },
      { 'Serial Number': 'MOUSE-2', Status: 'available', 'Issued To Email': 'b@x.com', 'Date of Issue': new Date(Date.UTC(2026, 10, 1)),
        'Return Date': new Date(Date.UTC(2026, 11, 3)), Category: 'Keyboard & Mouse', Brand: 'Lenovo' },
    ]);
    fill(workbook.getWorksheet('Laptops'), [
      { 'Serial Number': 'LAP-1', Status: 'available', Brand: 'Lenovo', Model: 'IdeaPad 5', 'Adaptor S/N': 'ADP-9' },
    ]);
    const filePath = join(tmpdir(), `template-${process.pid}-${Date.now()}.xlsx`);
    files.push(filePath);
    await workbook.xlsx.writeFile(filePath);
    const testDb = db();

    const result = await importAssetsFromExcel(filePath, { id: 1 }, testDb.dependencies);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.legacyFormat).toBe(false);
    expect(result.imported).toBe(4);
    expect(testDb.bySerial('MOUSE-1')).toMatchObject({ status: 'in-use', assigned_to: 1, assigned_date: '2026-11-01', location: 'Mumbai', cost_cents: 54000 });
    expect(testDb.bySerial('MOUSE-2')).toMatchObject({ status: 'available', assigned_to: null, return_date: '2026-12-03' });
    expect(testDb.bySerial('LAP-1')).toMatchObject({ status: 'available' });
    expect(testDb.bySerial('ADP-9')).toMatchObject({ parent_id: testDb.bySerial('LAP-1').id });
  });
});
