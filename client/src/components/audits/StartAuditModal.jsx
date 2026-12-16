import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, ChevronRight, ClipboardCheck, Laptop, Package, Search, Users, X } from 'lucide-react';
import { assetAuditsApi, getExistingAuditId } from '../../api/assetAuditsApi';
import { getInitials } from '../../utils/initials';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Field, { Textarea } from '../ui/Field';
import { controlClass } from '../ui/fieldStyles';

function Identity({ person }) {
  return (
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-accent/10 text-xs font-semibold text-accent">
        {getInitials(person.name)}
      </span>
      <div className="min-w-0 text-left wrap-anywhere">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-semibold text-primary">{person.name}</span>
          {person.department && <span className="text-xs text-secondary">{person.department}</span>}
        </div>
        <div className="mt-0.5 text-xs text-secondary">{person.email}</div>
      </div>
    </div>
  );
}

const PAGE_SIZE = 50;

function Directory({ people, query, setQuery, choose }) {
  const id = useId();
  const input = useRef(null);
  const list = useRef(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [active, setActive] = useState(0);
  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/);
    return people.filter(person => {
      const text = [person.name, person.email, person.department].join(' ').toLowerCase();
      return words.every(word => text.includes(word));
    });
  }, [people, query]);

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) input.current?.focus();
  }, []);

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, query]);

  const search = value => {
    setQuery(value);
    setActive(0);
    setLimit(PAGE_SIZE);
  };
  const handleKey = e => {
    if (e.nativeEvent.isComposing || !results.length) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[active].id);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (active + 1 === limit && e.key === 'ArrowDown') setLimit(limit + PAGE_SIZE);
      setActive(Math.max(0, Math.min(results.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))));
    }
  };

  return (
    <form onSubmit={e => e.preventDefault()} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold text-primary">Choose an employee</label>
        <span role="status" className="text-xs text-secondary tabular-nums">
          {results.length} {results.length === 1 ? 'person' : 'people'}
        </span>
      </div>
      <div className="relative">
        <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />
        <input ref={input} id={id} role="combobox" autoComplete="off" aria-autocomplete="list"
          aria-controls={`${id}-list`} aria-expanded={results.length > 0}
          aria-activedescendant={results[active] ? `${id}-row-${active}` : undefined}
          placeholder="Name, email or department" value={query} onChange={e => search(e.target.value)}
          onKeyDown={handleKey} className={`${controlClass()} h-11 px-9! max-sm:text-base!`} />
        {query && (
          <button type="button" onClick={() => { search(''); input.current.focus(); }}
            aria-label="Clear search" className="absolute right-0 top-0 size-11 grid place-items-center text-secondary cursor-pointer">
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="h-[clamp(8rem,42dvh,22rem)] overflow-y-auto overscroll-contain -mx-1 px-1"
        onScroll={e => {
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
          if (results.length > limit && scrollHeight - scrollTop - clientHeight < 150) setLimit(limit + PAGE_SIZE);
        }}>
        <ul id={`${id}-list`} role="listbox" ref={list} aria-label="Employees" className="space-y-1">
          {results.slice(0, limit).map((person, i) => {
            const count = person.assetCount + person.stockCount;
            return (
              <li key={person.id} role="option" aria-setsize={results.length} aria-posinset={i + 1} aria-selected={i === active} id={`${id}-row-${i}`}
                onClick={() => choose(person.id)}
                className={`flex items-center gap-2 rounded-xl border p-2.5 cursor-pointer transition-colors ${i === active
                  ? 'bg-accent/5 border-accent/30' : 'border-transparent hover:bg-base hover:border-border'}`}>
                <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
                  <Identity person={person} />
                  <span className={`pl-12 sm:pl-0 text-xs tabular-nums shrink-0 ${person.openAuditId ? 'font-semibold text-warning' : 'text-secondary'}`}>
                    {person.openAuditId ? 'In progress' : count === 0 ? 'No items' : `${count} item${count === 1 ? '' : 's'}`}
                  </span>
                </div>
                <ChevronRight aria-hidden="true" className={`size-4 shrink-0 ${i === active ? 'text-accent' : 'text-secondary'}`} />
              </li>
            );
          })}
        </ul>
        {!results.length && (
          <div className="text-center text-sm text-secondary py-6 space-y-2">
            <Users aria-hidden="true" className="mx-auto size-6" />
            <p className="font-medium text-primary">{people.length ? 'No matching employees' : 'No eligible employees'}</p>
            <p>{people.length ? 'Try a shorter name or a different department.' : 'You can only audit other active employees.'}</p>
          </div>
        )}
      </div>
    </form>
  );
}

// Each opening owns its request and drafts, including the employee-page shortcut.
export default function StartAuditModal({ isOpen, ...props }) {
  return isOpen ? <StartAudit key={props.preselectedEmployee?.id ?? 'directory'} {...props} /> : null;
}

function StartAudit({ onClose, onStarted, onOpenExisting, preselectedEmployee }) {
  const fixedId = preselectedEmployee?.id;
  const [people, setPeople] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(fixedId);
  const [drafts, setDrafts] = useState({});
  const [discard, setDiscard] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [conflict, setConflict] = useState(null);
  const id = useId();
  const summary = useRef(null);
  const person = people?.find(p => String(p.id) === String(selectedId));
  const existingId = person?.openAuditId || conflict;
  const note = drafts[selectedId] || '';

  useEffect(() => {
    const controller = new AbortController();
    assetAuditsApi.candidates(fixedId, controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      if (fixedId && !rows.length) setLoadError('This employee is no longer available for audit.');
      else setPeople(rows);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError('Could not load employees. Check your connection and try again.');
    });
    return () => controller.abort();
  }, [fixedId, attempt]);

  useEffect(() => {
    if (person) summary.current?.focus();
  }, [person]);

  const requestClose = () => {
    if (submitting) return;
    if (Object.values(drafts).some(value => value.trim())) setDiscard(true);
    else onClose();
  };

  const submit = async e => {
    e.preventDefault();
    if (!person || submitting) return;
    if (existingId) {
      onClose();
      onOpenExisting(existingId, person.id);
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const audit = await assetAuditsApi.start({ employeeId: person.id, note: note.trim() || undefined });
      onClose();
      onStarted(audit);
    } catch (err) {
      const auditId = getExistingAuditId(err);
      if (auditId) setConflict(auditId);
      else setSubmitError(err.response?.data?.message || 'Could not start the audit. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen fitViewport onClose={requestClose} maxWidth="max-w-xl"
      title={<span className="flex items-center gap-2.5"><ClipboardCheck className="size-5 text-accent" aria-hidden="true" />Start asset audit</span>}
      footer={(
        <>
          {!person && people?.length > 0 && (
            <span className="hidden sm:block mr-auto text-xs text-secondary">↑ ↓ to navigate · Enter to select</span>
          )}
          <Button variant="ghost" onClick={requestClose} disabled={submitting}>Cancel</Button>
          {person && (
            <Button type="submit" form={id} loading={submitting} disabled={Boolean(existingId && !onOpenExisting)}>
              {existingId ? 'Resume audit' : 'Start audit'} <ArrowRight aria-hidden="true" className="size-4" />
            </Button>
          )}
        </>
      )}>
      <Modal isOpen={discard} fitViewport title="Discard opening notes?" onClose={() => setDiscard(false)}
        footer={<>
          <Button variant="secondary" onClick={() => setDiscard(false)}>Keep editing</Button>
          <Button variant="danger" onClick={onClose}>Discard</Button>
        </>}>
        <p className="text-sm text-secondary">Closing this window will clear your unsaved notes.</p>
      </Modal>
      {loadError ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-error">{loadError}</p>
          <Button variant="secondary" size="sm" onClick={() => { setLoadError(''); setAttempt(n => n + 1); }}>Retry</Button>
        </div>
      ) : !people ? (
        <div role="status" className="space-y-3 text-sm text-secondary">Loading employees…
          {[1, 2, 3].map(i => <div key={i} className="mt-3 h-14 rounded-xl bg-base animate-pulse" />)}
        </div>
      ) : !person ? (
        <Directory people={people} query={query} setQuery={setQuery} choose={setSelectedId} />
      ) : (
        <form id={id} onSubmit={submit} className="space-y-5">
          <div className="border border-border rounded-xl overflow-hidden">
            <div className="flex items-center flex-wrap gap-2 p-3 sm:p-4 bg-accent/5">
              <div className="flex-1 min-w-0 basis-44 outline-none" ref={summary} tabIndex={-1}><Identity person={person} /></div>
              {!fixedId && (
                <Button size="sm" variant="ghost" className="text-accent! ml-auto" disabled={submitting}
                  onClick={() => { setSelectedId(null); setConflict(null); setSubmitError(''); }}>Change</Button>
              )}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2 px-3 sm:px-4 py-3 border-t border-dashed border-border text-xs sm:text-sm font-medium text-primary">
              <span className="flex items-center gap-2"><Laptop className="size-4 text-accent" aria-hidden="true" />
                {person.assetCount} {person.assetCount === 1 ? 'asset' : 'assets'}
              </span>
              <span className="flex items-center gap-2"><Package className="size-4 text-accent" aria-hidden="true" />
                {person.stockCount} bulk item {person.stockCount === 1 ? 'type' : 'types'}
              </span>
            </div>
          </div>
          {existingId ? (
            <div role="status" className="flex items-start gap-2 rounded-xl bg-warning/10 text-warning p-3 text-sm">
              <AlertCircle aria-hidden="true" className="size-4 shrink-0 mt-0.5" />
              <p>An audit is already in progress. Resume it to keep the findings recorded so far.
                {note.trim() && ' Your new note has not been saved.'}</p>
            </div>
          ) : (
            <>
              <p className="text-sm text-secondary">
                {person.assetCount + person.stockCount === 0
                  ? 'Nothing is assigned. You can still start an audit to confirm this.'
                  : 'Check the assigned items and print QR labels for devices. Findings leave assignments unchanged.'}
              </p>
              <Field id={`${id}-note`} label="Opening note" hint="Optional. Visible on the audit timeline."
                labelAction={<span className="text-xs text-secondary tabular-nums">{note.length}/1000</span>}>
                <Textarea rows={3} maxLength={1000} value={note} placeholder="e.g. Quarterly equipment check"
                  disabled={submitting} onChange={e => setDrafts({ ...drafts, [selectedId]: e.target.value })} />
              </Field>
            </>
          )}
          {existingId && note.trim() && (
            <Field id={`${id}-draft`} label="Unsaved note" hint="Copy this note before resuming to add it as a remark.">
              <Textarea rows={2} readOnly value={note} />
            </Field>
          )}
          {submitError && <p role="alert" className="text-sm text-error">{submitError}</p>}
        </form>
      )}
    </Modal>
  );
}
