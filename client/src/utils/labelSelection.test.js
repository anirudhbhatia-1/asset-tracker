import { describe, expect, it } from 'vitest';
import { groupPeople, itemsFor, personState, readyItems, samePrintDetails, withItems } from './labelSelection';

const item = (id, employeeId, result = 'verified', printedAt = null) => ({ id, employeeId, employeeName: `P${employeeId}`, result, printedAt });
const ids = (items) => items.map(({ id }) => id);

describe('label selection', () => {
  const [mixed, unchecked, printed] = groupPeople([
    item(1, 1), item(2, 1, 'damaged'), item(3, 1, 'verified', '2026-12-01'),
    item(4, 2, 'pending'), item(5, 2, 'damaged'),
    item(6, 3, 'verified', '2026-12-01'), item(7, 3, 'damaged'),
  ]);

  it('is ready only when verified and not printed yet', () => {
    expect(ids(readyItems(mixed))).toEqual([1]);
    expect(ids(readyItems(mixed, true))).toEqual([1, 3]);
    expect(readyItems(unchecked)).toEqual([]);
  });

  it('ticking someone with nothing ready still selects something', () => {
    expect(ids(itemsFor(mixed))).toEqual([1]);
    expect(ids(itemsFor(printed))).toEqual([6]);
    expect(ids(itemsFor(unchecked))).toEqual([4, 5]);
  });

  it('shows whether a person is fully, partly or not selected', () => {
    expect(personState(mixed, new Set())).toBe('none');
    expect(personState(mixed, new Set([1]))).toBe('all');
    expect(personState(mixed, new Set([2]))).toBe('some');
    expect(personState(mixed, new Set([1]), true)).toBe('some');
    expect(personState(unchecked, new Set([4]))).toBe('some');
    expect(personState(unchecked, new Set([4, 5]))).toBe('all');
  });

  it('adds and removes without touching anyone else', () => {
    expect(withItems(new Set([9]), mixed.items, true)).toEqual(new Set([9, 1, 2, 3]));
    expect(withItems(new Set([9, 1, 2]), mixed.items, false)).toEqual(new Set([9]));
  });
});

it('invalidates the preview when print settings, findings or print history change', () => {
  const label = { ...item(1, 1), assetId: 3, assetTag: 'TV-LAP-0001', labelSettings: { qrMm: 20 } };
  expect(samePrintDetails(label, { ...label, labelSettings: { qrMm: 20, layout: null } })).toBe(true);
  for (const change of [{ result: 'damaged' }, { printedAt: '2026-12-01' }, { labelSettings: { qrMm: 30 } }]) {
    expect(samePrintDetails(label, { ...label, ...change })).toBe(false);
  }
});
