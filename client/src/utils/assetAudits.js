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

// Audit serials are historical. Only label devices still held under that serial.
export function auditLabelIssue(item) {
  if (item.kind !== 'asset' || !item.stillHeld || item.result === 'missing') return null;
  if (!item.serialNumber?.trim()) return 'No serial number for a QR label.';
  if (!item.assetId || !item.serialMatchesInventory || item.serialNumber !== item.serialNumber.trim()) {
    return 'Serial differs from inventory. Check the device before labelling.';
  }
  return null;
}

export const canLabelAuditItem = (item) => Boolean(
  item.kind === 'asset' && item.stillHeld && item.result !== 'missing' && !auditLabelIssue(item)
);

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
