import { toLocalISODate } from './dates';

// Labels and tones shared by the audit list, checklist and timeline.

export const AUDIT_STATUS = {
  in_progress: { label: 'In progress', tone: 'warning' },
  completed: { label: 'Completed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const AUDIT_FILTERS = [
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' },
];

export const ITEM_RESULTS = {
  pending: { label: 'Not checked', tone: 'neutral' },
  verified: { label: 'Verified', tone: 'success' },
  damaged: { label: 'Damaged', tone: 'warning' },
  missing: { label: 'Missing', tone: 'danger' },
};

export const RESULT_CHOICES = ['verified', 'damaged', 'missing'];

export const canLabelAuditItem = (item) => Boolean(
  item.kind === 'asset' && item.assetId && item.assetTag && item.stillHeld && !item.missingInLatestAudit && item.result !== 'missing'
);

// Worth a look while the device is in hand, but doesn't stop anything.
export const serialChanged = (item) => Boolean(
  item.kind === 'asset' && item.assetId && item.serialNumber && item.serialMatchesInventory === false
);

/**
 * The checklist item a scanned or typed code names: its Asset ID, its serial
 * in inventory now (what new labels hold) or the one listed in the audit.
 */
export function findAuditItem(items, code) {
  const wanted = String(code || '').trim().toLowerCase();
  if (!wanted) return null;
  // A shared serial (including an old one) must never open an arbitrary device.
  for (const fields of [['assetTag'], ['currentSerial', 'serialNumber']]) {
    const matches = items.filter(item => fields.some(field => item[field]?.trim().toLowerCase() === wanted));
    if (matches.length) return matches.length === 1 ? matches[0] : null;
  }
  return null;
}

// Where an employee's current items stand in their latest audit.
export const EMPLOYEE_AUDIT_STATUS = {
  not_started: { label: 'Not started', tone: 'neutral' },
  in_progress: { label: 'In progress', tone: 'warning' },
  recheck: { label: 'New items to check', tone: 'info' },
  completed: { label: 'Completed', tone: 'success' },
};

export const AUDIT_REPORTS = [
  { value: 'employees', label: 'By employee' },
  { value: 'assets', label: 'Asset history' },
  { value: 'missing', label: 'Missing' },
  { value: 'damaged', label: 'Damaged' },
];

export const AUDIT_PERIODS = [
  { value: 'all', label: 'Audits from any time' },
  { value: '3', label: 'Last 3 months' },
  { value: '6', label: 'Last 6 months' },
  { value: '12', label: 'Last 12 months' },
];

/** First day of an AUDIT_PERIODS option (YYYY-MM-DD), undefined for 'all'. */
export function periodStart(period, today = new Date()) {
  const months = Number(period);
  if (!months) return undefined;
  // Day 0 of the next month is this month's last day: 31 May back 3 months
  // is 28 or 29 February, not 3 March.
  const lastDay = new Date(today.getFullYear(), today.getMonth() - months + 1, 0).getDate();
  return toLocalISODate(new Date(today.getFullYear(), today.getMonth() - months, Math.min(today.getDate(), lastDay)));
}

const EVENT_VERBS = {
  started: 'started the audit',
  item_checked: 'checked',
  item_rechecked: 'changed the finding for',
  remark: 'added a remark',
  completed: 'completed the audit',
  cancelled: 'cancelled the audit',
};

// "Test IT Admin checked Laptop (SN123): Verified"
export const describeAuditEvent = (event) => {
  // Logged by the system when the employee was given something mid-audit.
  if (event.type === 'item_added') return `${event.itemName || 'An item'} was added to the checklist`;
  if (event.type === 'item_reopened') return `${event.itemName || 'An item'} needs checking again`;
  const who = event.actorName || 'Someone';
  const verb = EVENT_VERBS[event.type] || event.type;
  const what = event.itemName ? ` ${event.itemName}` : '';
  const result = event.result ? `: ${ITEM_RESULTS[event.result]?.label || event.result}` : '';
  return `${who} ${verb}${what}${result}`;
};

/**
 * The same rules the server applies to a finding; null when it is fine.
 * found: the quantity typed for a bulk item (string or number).
 */
// How many of a bulk item to expect: what is on the checklist or, when some
// were handed back after it was checked, what they still hold.
export const expectedNow = ({ kind, result, expectedQuantity, heldQuantity }) => (
  kind === 'stock' && result !== 'pending' && heldQuantity > 0 && heldQuantity < expectedQuantity ? heldQuantity : expectedQuantity
);

export const findingProblem = ({ kind, expectedQuantity }, { result, remarks, found }) => {
  if (kind === 'stock') {
    const qty = Number(found);
    if (found === '' || !Number.isInteger(qty) || qty < 0) return 'Enter how many were found (0 or more).';
    if (qty > expectedQuantity) return `More than the ${expectedQuantity} on record: enter ${expectedQuantity} and note the extra in the remark.`;
    if (result === 'verified' && qty < expectedQuantity) return `Only ${qty} of ${expectedQuantity} found: mark it missing or damaged.`;
    if (result === 'missing' && qty >= expectedQuantity) return `All ${expectedQuantity} found: mark it verified or damaged.`;
    if (result === 'damaged' && qty === 0) return 'None found: mark it missing.';
  }
  if (result !== 'verified' && !String(remarks || '').trim()) return `Add a remark saying why it is ${result}.`;
  return null;
};

// "2 of 5 checked"; findings summary such as "1 damaged · 1 missing".
export const describeAuditProgress = (counts = {}) => {
  const total = counts.total || 0;
  if (total === 0) return 'Holds nothing';
  return `${total - (counts.pending || 0)} of ${total} checked`;
};

export const describeFindings = (counts = {}) => [
  counts.verified ? `${counts.verified} verified` : null,
  counts.damaged ? `${counts.damaged} damaged` : null,
  counts.missing ? `${counts.missing} missing` : null,
].filter(Boolean).join(' · ');
