// Choosing which audited devices get a label (Audits → Print labels).

// “Select visible verified” takes these: verified, and not already carrying a printed label.
const isReady = (item, includePrinted) => item.result === 'verified' && (includePrinted || !item.printedAt);

/** Label rows grouped per employee, keeping the server's order. */
export function groupPeople(rows = []) {
  const people = new Map();
  for (const row of rows) {
    if (!people.has(row.employeeId)) {
      people.set(row.employeeId, {
        id: row.employeeId, name: row.employeeName, email: row.employeeEmail,
        department: row.department, auditStatus: row.status, items: [],
      });
    }
    people.get(row.employeeId).items.push(row);
  }
  return [...people.values()];
}

/** The person's devices that “Select visible verified” would tick; empty if none are ready. */
export const readyItems = (person, includePrinted = false) => person.items.filter((item) => isReady(item, includePrinted));

/**
 * What ticking this one person selects. Normally what's ready; ticked by
 * name with nothing ready, their printed labels again, or failing that the
 * devices not verified yet, so the checkbox always does something.
 */
export function itemsFor(person, includePrinted = false) {
  const ready = readyItems(person, includePrinted);
  if (ready.length) return ready;
  const verified = readyItems(person, true);
  return verified.length ? verified : person.items;
}

/** 'all' | 'some' | 'none': how the person's checkbox looks. */
export function personState(person, selected, includePrinted = false) {
  if (!person.items.some((item) => selected.has(item.id))) return 'none';
  return itemsFor(person, includePrinted).every((item) => selected.has(item.id)) ? 'all' : 'some';
}

/** `selected` with these devices added or removed, as a new Set. */
export function withItems(selected, items, add) {
  const next = new Set(selected);
  for (const item of items) {
    if (add) next.add(item.id); else next.delete(item.id);
  }
  return next;
}

// Compare the visible label as well as its QR payload. A category edit can
// change the physical print dimensions without changing the device itself.
export function samePrintDetails(a, b) {
  return a && a.assetId === b.assetId && a.assetTag === b.assetTag &&
    a.name === b.name && a.categoryName === b.categoryName &&
    a.result === b.result && a.printedAt === b.printedAt &&
    ['qrMm', 'widthMm', 'heightMm', 'layout'].every(key =>
      (a.labelSettings?.[key] ?? null) === (b.labelSettings?.[key] ?? null));
}
