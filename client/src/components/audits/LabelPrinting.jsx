import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Printer, QrCode, Search } from 'lucide-react';
import { assetAuditsApi } from '../../api/assetAuditsApi';
import { createPeopleMatcher } from '../../utils/peopleSearch';
import { groupPeople, itemsFor, personState, readyItems, samePrintDetails, withItems } from '../../utils/labelSelection';
import { ITEM_RESULTS } from '../../utils/assetAudits';
import { formatDate } from '../../utils/formatters';
import FilterSelect from '../ui/FilterSelect';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Pill from '../ui/Pill';
import { controlClass } from '../ui/fieldStyles';
import QrLabelsModal from '../inventory/QrLabelsModal';

// The server records at most this many labels per print.
const MAX_LABELS = 500;

function PersonCheckbox({ person, state, onChange }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = state === 'some'; }, [state]);
  return (
    <input ref={ref} type="checkbox" className="size-5 shrink-0 accent-accent cursor-pointer"
      aria-label={`Select ${person.name} (${person.email})`}
      checked={state === 'all'} onChange={e => onChange(e.target.checked)} />
  );
}

// A batch entry is kept only while the label it would print is unchanged.
function sameLabel(a, b) {
  return samePrintDetails(a, b) && a.serialNumber === b.serialNumber &&
    a.employeeId === b.employeeId && a.employeeName === b.employeeName && a.employeeEmail === b.employeeEmail;
}

/**
 * Pick employees (or single devices) from their latest audits and print
 * their labels together. “Select visible verified” takes verified devices only; damaged or
 * unchecked ones are added by hand; missing ones are never listed.
 */
export default function LabelPrinting({ canConfirm, batch, setBatch }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const [includePrinted, setIncludePrinted] = useState(() => [...batch.values()].some(row => row.printedAt));
  const selected = new Set(batch.keys());
  const setSelected = ids => setBatch(new Map(rows.filter(row => ids.has(row.id)).map(row => [row.id, row])));
  const [removed, setRemoved] = useState(0);
  const openingBatch = useRef(batch);
  const footer = useRef(null);
  const revealFocus = event => {
    const node = event.target;
    if (!event.currentTarget.contains(node) || !node.matches(':focus-visible') || footer.current?.contains(node)) return;
    requestAnimationFrame(() => {
      if (!node.isConnected || document.activeElement !== node) return;
      const rect = node.getBoundingClientRect();
      const bottom = Math.min(footer.current?.getBoundingClientRect().top ?? innerHeight, innerHeight - 72);
      if (rect.bottom > bottom - 8 || rect.top < 80) node.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  };
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    assetAuditsApi.labels(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      const previous = openingBatch.current;
      const valid = data.filter(row => sameLabel(previous.get(row.id), row));
      setRemoved(previous.size - valid.length);
      setBatch(new Map(valid.map(row => [row.id, row])));
      setRows(data);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt, setBatch]);

  const refresh = (confirmed = []) => {
    setPreview(null);
    const remaining = new Map(batch);
    for (const item of confirmed) remaining.delete(item.id);
    openingBatch.current = remaining;
    setBatch(remaining);
    setRows(null);
    setError(false);
    setAttempt(n => n + 1);
  };

  const people = useMemo(() => groupPeople(rows || []), [rows]);
  const matches = createPeopleMatcher(query);
  const visible = people.filter(p => {
    if (!matches(p.name, p.email, p.department)) return false;
    if (status === 'ready') return readyItems(p).length > 0;
    if (status === 'selected') return p.items.some(item => selected.has(item.id));
    if (status === 'printed') return p.items.every(item => item.printedAt);
    if (status === 'partial') return p.items.some(item => item.printedAt) && p.items.some(item => !item.printedAt);
    return true;
  });
  const ready = visible.flatMap(p => readyItems(p, includePrinted));
  const allReady = ready.every(item => selected.has(item.id));
  const labels = (rows || []).filter(item => selected.has(item.id));
  const chosenPeople = new Set(labels.map(item => item.employeeId)).size;
  const visibleIds = new Set(visible.map(person => person.id));
  const hidden = labels.filter(item => !visibleIds.has(item.employeeId)).length;

  const toggleIncludePrinted = include => {
    setIncludePrinted(include);
    if (!include) setSelected(withItems(selected, labels.filter(item => item.printedAt), false));
    // People already ticked get their printed labels too.
    else setSelected(withItems(selected, people.filter(p => personState(p, selected) === 'all').flatMap(p => readyItems(p, true)), true));
  };

  // The preview may have been open a while: nothing may have been
  // reassigned, marked missing or already printed by someone else.
  const validate = async (items, signal) => {
    const fresh = new Map((await assetAuditsApi.labels(signal)).map(item => [item.id, item]));
    if (signal.aborted) return false;
    const unchanged = items.every(item => {
      const now = fresh.get(item.id);
      return sameLabel(now, item);
    });
    if (unchanged) return true;
    refresh();
    toast.error('Assignments, findings or print history changed. Review the updated list.');
    return false;
  };

  if (error) {
    return (
      <div role="alert" className="bg-error/10 text-error rounded-lg p-4 flex flex-wrap items-center gap-3 text-sm">
        Could not load the audited assets.
        <Button variant="secondary" onClick={() => refresh()}>Retry</Button>
      </div>
    );
  }
  if (!rows) {
    return (
      <div role="status" className="space-y-2 text-sm text-secondary">Loading audited assets…
        {[1, 2, 3].map(i => <div key={i} className="h-16 rounded-xl bg-raised animate-pulse" />)}
      </div>
    );
  }
  if (!rows.length) {
    return <EmptyState icon={QrCode} title="No audited assets yet" description="Audit an employee and verify their assets; their labels can then be printed here." />;
  }

  return (
    <section onFocusCapture={revealFocus} aria-label="Print QR labels by employee" className="space-y-4">
      {removed > 0 && <p role="status" className="text-sm text-secondary">{removed} {removed === 1 ? 'selection' : 'selections'} removed because the asset or its print history changed.</p>}
      <div className="rounded-2xl border border-border bg-surface shadow-sm p-4 space-y-1">
        <h2 className="font-semibold tracking-tight">Print across employees</h2>
        <p className="text-sm text-secondary">Combine labels from the latest audits to save paper. Use “Choose assets” for individual labels or reprints.</p>
        <p className="text-xs font-medium text-accent tabular-nums pt-1">{people.reduce((n, p) => n + readyItems(p).length, 0)} verified labels left to print</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-48">
          <Search aria-hidden="true" className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" />
          <input type="search" className={`${controlClass()} pl-9! bg-surface! h-11`} aria-label="Find employees for labels"
            placeholder="Name, email or department" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <FilterSelect label="Label status" value={status} onChange={setStatus} active={status !== 'all'} options={[
          { value: 'all', label: 'All employees' },
          { value: 'ready', label: 'Verified and unprinted' },
          { value: 'partial', label: 'Partly printed' },
          { value: 'printed', label: 'Fully printed' },
          { value: 'selected', label: 'Selected employees' },
        ]} />
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" className="size-4 accent-accent" checked={includePrinted} onChange={e => toggleIncludePrinted(e.target.checked)} />
          Include already printed
        </label>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!ready.length || allReady} onClick={() => setSelected(withItems(selected, ready, true))}>Select visible verified</Button>
          <Button size="sm" variant="secondary" disabled={!labels.length} onClick={() => setSelected(new Set())}>Clear entire batch</Button>
        </div>
      </div>

      {!visible.length ? <div role="status" className="text-sm text-secondary flex flex-wrap items-center gap-2">No employees match these filters.
        <Button size="sm" variant="secondary" onClick={() => { setQuery(''); setStatus('all'); }}>Clear filters</Button></div> : (
        <ul aria-label="Employees with audited assets" className="divide-y divide-border rounded-2xl bg-surface border border-border shadow-sm overflow-hidden">
          {visible.map(person => {
            const state = personState(person, selected, includePrinted);
            const verified = person.items.filter(item => item.result === 'verified');
            const printedCount = person.items.filter(item => item.printedAt).length;
            const chosen = person.items.filter(item => selected.has(item.id));
            const unverified = chosen.filter(item => item.result !== 'verified').length;
            return (
              <li key={person.id} className={chosen.length ? 'bg-accent/5' : ''}>
                {/* The whole row is the checkbox's label, so clicking the name works too. */}
                <label className="flex flex-wrap items-center gap-3 p-4 cursor-pointer">
                  <PersonCheckbox person={person} state={state}
                    onChange={add => setSelected(withItems(selected, add ? itemsFor(person, includePrinted) : person.items, add))} />
                  <span className="flex-1 basis-40 min-w-0 wrap-anywhere text-sm">
                    <span className="block font-semibold text-primary">{person.name}</span>
                    <span className="block text-xs text-secondary">
                      {[person.email, person.department, person.auditStatus === 'completed' ? 'Audit completed' : 'Audit in progress'].filter(Boolean).join(' · ')}
                    </span>
                    {unverified > 0 && (
                      <span className="block text-xs text-warning mt-0.5">Includes {unverified} asset{unverified === 1 ? '' : 's'} not marked verified</span>
                    )}
                  </span>
                  <span className="text-xs text-secondary tabular-nums">
                    {chosen.length > 0 && <strong className="text-accent">{chosen.length} of {person.items.length} selected · </strong>}
                    {verified.length} verified{printedCount > 0 && ` · ${printedCount} printed`}
                  </span>
                </label>
                <details className="px-4 pb-3 sm:pl-12 text-sm">
                  <summary className="w-fit cursor-pointer text-xs text-secondary hover:text-primary">
                    Choose assets ({person.items.length})
                  </summary>
                  <div className="mt-2 grid gap-1 sm:grid-cols-2">
                    {person.items.map(item => (
                      <label key={item.id} className="flex items-start gap-2 p-2 rounded-lg hover:bg-raised cursor-pointer min-w-0">
                        <input type="checkbox" className="size-4 mt-0.5 accent-accent" checked={selected.has(item.id)}
                          aria-label={`Select ${item.name} (${item.assetTag})`}
                          onChange={e => setSelected(withItems(selected, [item], e.target.checked))} />
                        <span className="min-w-0 wrap-anywhere">
                          <span className="block text-primary">{item.name}</span>
                          <span className="flex flex-wrap items-center gap-1.5 text-xs text-secondary">
                            <span className="font-mono">{item.assetTag}</span>
                            {item.serialNumber && <span className="font-mono">{item.serialNumber}</span>}
                            {item.result !== 'verified' && <Pill tone={ITEM_RESULTS[item.result].tone}>{ITEM_RESULTS[item.result].label}</Pill>}
                            {item.printedAt && `Printed ${formatDate(item.printedAt)}`}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      <div ref={footer} className={`${labels.length ? 'sticky' : ''} z-10 bottom-[calc(4rem+env(safe-area-inset-bottom)+0.5rem)] md:bottom-4 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface shadow-lg p-3 sm:px-5`}>
        <p role="status" className="mr-auto text-sm text-primary">
          <strong>{chosenPeople}</strong> employee{chosenPeople === 1 ? '' : 's'} · <strong>{labels.length}</strong> QR label{labels.length === 1 ? '' : 's'}
          {hidden > 0 && <span className="text-secondary"> ({hidden} {status === 'all' ? 'not shown by this search' : 'hidden by filters'})</span>}
        </p>
        {labels.length > MAX_LABELS && <p role="alert" className="text-sm text-warning">Print up to {MAX_LABELS} labels at a time.</p>}
        <Button aria-label="Print Selected QR Labels" disabled={!labels.length || labels.length > MAX_LABELS} onClick={() => setPreview(labels)}>
          <Printer className="size-4" aria-hidden="true" />Print selected QR labels
        </Button>
      </div>
      {!canConfirm && <p className="text-xs text-secondary">You can print, but only auditors can record labels as printed.</p>}

      <QrLabelsModal isOpen={!!preview} assets={preview || []} validateLabels={validate}
        onClose={() => setPreview(null)} onConfirm={canConfirm ? async items => {
          try {
            await assetAuditsApi.confirmLabels(items);
          } catch (err) {
            if (err.response?.status === 409) refresh();
            throw err;
          }
          refresh(items);
        } : undefined} />
    </section>
  );
}
