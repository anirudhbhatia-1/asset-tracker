import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, ClipboardCheck, Laptop, Package } from 'lucide-react';
import { assetAuditsApi, getExistingAuditId } from '../../api/assetAuditsApi';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Field, { Textarea } from '../ui/Field';
import EmployeePicker, { Identity } from '../hr/EmployeePicker';

function auditSummary(person) {
  const count = person.assetCount + person.stockCount;
  return (
    <span className={`pl-12 sm:pl-0 text-xs tabular-nums shrink-0 ${person.openAuditId ? 'font-semibold text-warning' : 'text-secondary'}`}>
      {person.openAuditId ? 'In progress' : count === 0 ? 'No items' : `${count} item${count === 1 ? '' : 's'}`}
    </span>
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
        <EmployeePicker renderMeta={auditSummary} emptyHint="You can only audit other active employees."
          people={people} query={query} setQuery={setQuery} choose={setSelectedId} />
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
