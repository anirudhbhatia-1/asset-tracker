import { describe, it, expect } from 'vitest';
import { buildAssetTimeline, holderPeriods } from './assetTimeline';

describe('buildAssetTimeline', () => {
  const history = [
    { id: 3, eventType: 'assigned', eventAt: '2026-09-20T10:00:00Z' },
    { id: 1, eventType: 'created', eventAt: '2026-09-01T10:00:00Z' },
  ];
  const tickets = [
    { id: 7, asset_id: 42, resolved_asset_id: null, created_at: '2026-09-25T09:00:00Z' },
    { id: 5, asset_id: null, resolved_asset_id: 42, created_at: '2026-09-18T09:00:00Z' },
  ];

  it('merges history and tickets newest first', () => {
    const entries = buildAssetTimeline(history, tickets, 42);
    expect(entries.map(e => e.key)).toEqual(['ticket-7', 'history-3', 'ticket-5', 'history-1']);
  });

  it('marks tickets as raised about the asset or fulfilled with it', () => {
    const entries = buildAssetTimeline([], tickets, 42);
    expect(entries.find(e => e.key === 'ticket-7').relation).toBe('raised');
    expect(entries.find(e => e.key === 'ticket-5').relation).toBe('fulfilled');
  });

  it('tolerates missing or non-array inputs', () => {
    expect(buildAssetTimeline(undefined, null, 1)).toEqual([]);
    expect(buildAssetTimeline(history).map(e => e.kind)).toEqual(['history', 'history']);
  });
});

describe('holderPeriods', () => {
  it('lists every holder newest first, including a direct reassignment', () => {
    // Newest first, as the server sends it; the reassignment has one timestamp.
    const history = [
      { id: 5, eventType: 'assigned', employeeName: 'Rahul', performedBy: 'IT', eventAt: '2026-03-01T10:00:00Z' },
      { id: 4, eventType: 'returned', employeeName: 'Riya', performedBy: 'IT', eventAt: '2026-03-01T10:00:00Z' },
      { id: 3, eventType: 'updated', eventAt: '2026-02-01T10:00:00Z' },
      { id: 2, eventType: 'assigned', employeeName: 'Riya', performedBy: 'Admin', eventAt: '2026-01-01T10:00:00Z' },
      { id: 1, eventType: 'created', eventAt: '2026-01-01T09:00:00Z' },
    ];
    expect(holderPeriods(history)).toMatchObject([
      { name: 'Rahul', assignedBy: 'IT', to: null },
      { name: 'Riya', assignedBy: 'Admin', to: '2026-03-01T10:00:00Z', returnedBy: 'IT', how: 'returned' },
    ]);
    expect(holderPeriods([])).toEqual([]);
  });
});
