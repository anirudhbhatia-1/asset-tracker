const toTime = (value) => {
  if (!value) return 0;
  const date = value instanceof Date ? value : new Date(String(value).replace(' ', 'T'));
  const time = date.getTime();
  return Number.isNaN(time) ? 0 : time;
};

/**
 * Merges an asset's audit history with its linked tickets into one list,
 * newest first. Entries are { kind: 'history' | 'ticket', key, at, item }.
 * Ticket entries also carry relation: 'raised' (asset_id matches) or
 * 'fulfilled' (the ticket was resolved by handing this asset out).
 */
export function buildAssetTimeline(history = [], tickets = [], assetId = null) {
  const entries = [];
  (Array.isArray(history) ? history : []).forEach((event, index) => {
    entries.push({ kind: 'history', key: `history-${event.id ?? index}`, at: event.eventAt, item: event });
  });
  (Array.isArray(tickets) ? tickets : []).forEach((ticket) => {
    const raised = assetId == null || Number(ticket.asset_id) === Number(assetId);
    entries.push({
      kind: 'ticket',
      key: `ticket-${ticket.id}`,
      at: ticket.created_at,
      item: ticket,
      relation: raised ? 'raised' : 'fulfilled',
    });
  });
  // Array.prototype.sort is stable, so same-timestamp entries keep input order.
  return entries.sort((a, b) => toTime(b.at) - toTime(a.at));
}

/**
 * Who has held an asset, newest first, from its history:
 * [{ key, name, from, assignedBy, note, to, returnedBy, how }].
 * `to` is null while they still have it.
 */
export function holderPeriods(history = []) {
  const oldestFirst = (Array.isArray(history) ? history : [])
    .map((event, index) => ({ event, index }))
    // The server sends newest first, so equal times keep their real order reversed.
    .sort((a, b) => toTime(a.event.eventAt) - toTime(b.event.eventAt) || b.index - a.index);
  const periods = [];
  let open = null;
  const close = (event) => {
    if (!open) return;
    open.to = event.eventAt;
    open.returnedBy = event.performedBy || null;
    open.how = event.eventType;
    open = null;
  };
  for (const { event, index } of oldestFirst) {
    if (event.eventType === 'assigned') {
      close(event);
      open = {
        key: event.id ?? index, name: event.employeeName || 'Unknown employee', from: event.eventAt,
        assignedBy: event.performedBy || null, note: event.note || null, to: null, returnedBy: null, how: null,
      };
      periods.push(open);
    } else if (['returned', 'retired', 'deleted'].includes(event.eventType)) {
      close(event);
    }
  }
  return periods.reverse();
}
