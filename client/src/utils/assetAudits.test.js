import { describe, expect, it } from 'vitest';
import { describeAuditEvent, findingProblem } from './assetAudits';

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
