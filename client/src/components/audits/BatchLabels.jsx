import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Printer } from 'lucide-react';
import { assetAuditsApi } from '../../api/assetAuditsApi';
import { createPeopleMatcher } from '../../utils/peopleSearch';
import { formatDateTime } from '../../utils/formatters';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import { controlClass } from '../ui/fieldStyles';
import QrLabelsModal from '../inventory/QrLabelsModal';

export default function BatchLabels({ onClose, canConfirm }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [includePrinted, setIncludePrinted] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    assetAuditsApi.labels(controller.signal).then(data => {
      if (!controller.signal.aborted) setRows(data);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt]);

  const refresh = () => {
    setPreview(null);
    setSelected(new Set());
    setRows(null);
    setError(false);
    setAttempt(n => n + 1);
  };
  const people = new Map();
  for (const row of rows || []) {
    if (!people.has(row.employeeId)) people.set(row.employeeId, { ...row, items: [] });
    people.get(row.employeeId).items.push(row);
  }
  const matches = createPeopleMatcher(query);
  const visible = [...people.values()].filter(p => matches(p.employeeName, p.employeeEmail, p.department));
  const eligible = item => includePrinted || !item.printedAt;
  const available = visible.filter(p => p.items.some(eligible));
  const all = available.length > 0 && available.every(p => selected.has(p.employeeId));
  const toggle = (group, add) => {
    const next = new Set(selected);
    for (const p of group) {
      if (add) next.add(p.employeeId);
      else next.delete(p.employeeId);
    }
    setSelected(next);
  };
  const labels = (rows || []).filter(item => selected.has(item.employeeId) && eligible(item));
  const validate = async (items, signal) => {
    const fresh = await assetAuditsApi.labels(signal);
    if (signal.aborted) return false;
    const current = new Map(fresh.map(item => [item.id, item]));
    if (items.every(item => {
      const match = current.get(item.id);
      return match && match.assetId === item.assetId && match.employeeId === item.employeeId &&
        match.serialNumber === item.serialNumber && match.printedAt === item.printedAt;
    })) return true;
    refresh();
    toast.error('Assignments or print history changed. Review the updated list.');
    return false;
  };

  return (
    <Modal isOpen fitViewport onClose={onClose} title="Print by employee" maxWidth="max-w-2xl"
      footer={<>
        <span role="status" className="mr-auto text-sm text-secondary">{selected.size} selected · {labels.length} labels</span>
        <Button variant="ghost" onClick={onClose}>Close</Button>
        <Button disabled={!labels.length || labels.length > 500} onClick={() => setPreview(labels)}>
          <Printer className="size-4" />Preview sheet
        </Button>
      </>}>
      <div className="space-y-4">
        <p className="text-sm text-secondary">Combine devices from each person’s latest active or completed audit. Only assigned devices with matching serials are shown. Missing devices and bulk items are excluded.</p>
        {!canConfirm && <p className="text-sm text-warning">Only auditors with permission to perform audits can record prints.</p>}
        {error ? <Button onClick={refresh}>Retry loading labels</Button> : !rows ? <p role="status">Loading devices…</p> :
          !rows.length ? <p>No eligible devices in current audits.</p> : <>
            <input type="search" className={controlClass()} aria-label="Find employees for labels"
              placeholder="Name, email or department" value={query} onChange={e => setQuery(e.target.value)} />
            <div className="flex items-center justify-between flex-wrap gap-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={includePrinted}
                onChange={e => { setIncludePrinted(e.target.checked); setSelected(new Set()); }} />Include printed labels</label>
              <Button size="sm" variant="secondary" disabled={!available.length} onClick={() => toggle(available, !all)}>
                {all ? 'Deselect visible' : 'Select visible'}
              </Button>
              {selected.size > 0 && <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>}
            </div>
            {labels.length > 500 && <p role="alert" className="text-warning">Select up to 500 labels per batch.</p>}
            {!visible.length && <p>No employees match this search.</p>}
            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
              {visible.map(p => {
                const printed = p.items.filter(item => item.printedAt);
                const done = printed.length === p.items.length;
                return (
                  <div key={p.employeeId} className={selected.has(p.employeeId) ? 'bg-accent/5' : ''}>
                    <label className="flex items-center cursor-pointer gap-3 p-3 flex-wrap">
                      <input className="size-5 accent-accent" type="checkbox" checked={selected.has(p.employeeId)}
                        disabled={done && !includePrinted} onChange={e => toggle([p], e.target.checked)} />
                      <span className="flex-1 basis-40 min-w-0 wrap-anywhere text-sm font-semibold">{p.employeeName}
                        <span className="block text-xs font-normal text-secondary">{p.employeeEmail} · {p.status === 'completed' ? 'Completed' : 'In progress'}</span>
                      </span>
                      <span className={`text-xs rounded-full px-2 py-1 font-medium ${done ? 'bg-success/10 text-success' : 'bg-raised text-secondary'}`}>
                        {printed.length} of {p.items.length} printed
                      </span>
                    </label>
                    <details className="px-3 pb-3 text-xs text-secondary">
                      <summary className="cursor-pointer">Device history</summary>
                      {p.items.map(item => <p key={item.id} className="mt-2 wrap-anywhere">{item.name} · {item.serialNumber} · {item.printedAt ? formatDateTime(item.printedAt) : 'Not printed'}</p>)}
                    </details>
                  </div>
                );
              })}
            </div>
          </>}
      </div>
      <QrLabelsModal isOpen={!!preview} assets={preview || []} validateLabels={validate}
        onClose={() => setPreview(null)} onConfirm={canConfirm ? async items => {
          await assetAuditsApi.confirmLabels(items);
          refresh();
        } : undefined} />
    </Modal>
  );
}
