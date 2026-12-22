import { describe, expect, it } from 'vitest';
import { describeAuditEvent, findAuditItem, findingProblem, periodStart } from './assetAudits';

const asset = { kind: 'asset', expectedQuantity: 1 };
const stock = { kind: 'stock', expectedQuantity: 3 };

describe('findingProblem', () => {
  it('needs a remark for damaged or missing', () => {
    expect(findingProblem(asset, { result: 'verified' })).toBeNull();
    expect(findingProblem(asset, { result: 'missing', remarks: ' ' })).toMatch(/remark/);
    expect(findingProblem(asset, { result: 'damaged', remarks: 'cracked' })).toBeNull();
  });

  it('keeps bulk counts and results consistent', () => {
    expect(findingProblem(stock, { result: 'verified', found: '3' })).toBeNull();
    expect(findingProblem(stock, { result: 'verified', found: '2' })).toMatch(/Only 2 of 3/);
    expect(findingProblem(stock, { result: 'missing', found: '3', remarks: 'x' })).toMatch(/All 3/);
    expect(findingProblem(stock, { result: 'damaged', found: '0', remarks: 'x' })).toMatch(/None found/);
    expect(findingProblem(stock, { result: 'verified', found: '4' })).toMatch(/More than/);
    expect(findingProblem(stock, { result: 'missing', found: '', remarks: 'x' })).toMatch(/how many/);
    expect(findingProblem(stock, { result: 'missing', found: '1', remarks: 'lost two' })).toBeNull();
  });
});

describe('describeAuditEvent', () => {
  it('names the person, or the system for items added mid-audit', () => {
    expect(describeAuditEvent({ type: 'item_checked', actorName: 'Asha', itemName: 'Laptop (SN1)', result: 'verified' }))
      .toBe('Asha checked Laptop (SN1): Verified');
    expect(describeAuditEvent({ type: 'item_added', itemName: 'Phone (SN2)' })).toBe('Phone (SN2) was added to the checklist');
  });
});

describe('finding a checklist item by code', () => {
  const items = [
    { id: 1, assetTag: 'TV-LAP-0001', serialNumber: 'PF5' },
    { id: 2, assetTag: 'TV-ACC-0002', serialNumber: 'TV-LAP-0001' },
    { id: 3, kind: 'stock' },
    { id: 4, assetTag: 'TV-LAP-0004', serialNumber: 'TYPO', currentSerial: 'FIXED' },
  ];
  it('leaves ambiguous serials for the auditor to resolve', () => {
    expect(findAuditItem([...items, { id: 8, currentSerial: 'typo' }], 'TYPO')).toBeNull();
    expect(findAuditItem([...items, { id: 7, serialNumber: 'pf5' }], 'PF5')).toBeNull();
  });
  it('matches the Asset ID first, then the serial, in any case', () => {
    expect(findAuditItem(items, ' tv-lap-0001 ').id).toBe(1);
    expect(findAuditItem(items, 'pf5').id).toBe(1);
    expect(findAuditItem(items, 'fixed').id).toBe(4);
    expect(findAuditItem(items, 'typo').id).toBe(4);
    expect(findAuditItem(items, 'nope')).toBeNull();
    expect(findAuditItem(items, ' ')).toBeNull();
  });
});

describe('periodStart', () => {
  it('goes back whole months, clamped to the end of a shorter month', () => {
    expect(periodStart('all')).toBeUndefined();
    expect(periodStart('3', new Date(2026, 4, 31))).toBe('2026-02-28');
    expect(periodStart('12', new Date(2026, 11, 17))).toBe('2025-12-17');
  });
});
