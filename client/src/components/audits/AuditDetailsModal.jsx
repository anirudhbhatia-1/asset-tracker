import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  ClipboardCheck, Package, Laptop, MessageSquare, PlayCircle, CheckCircle2, XCircle, RefreshCw, History, Pencil, QrCode, ScanLine,
} from 'lucide-react';
import { assetAuditsApi } from '../../api/assetAuditsApi';
import { samePrintDetails } from '../../utils/labelSelection';
import { useAuth } from '../../context/AuthContext';
import QrLabelsModal from '../inventory/QrLabelsModal';
import SegmentedControl from '../ui/SegmentedControl';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Pill from '../ui/Pill';
import Field, { Input, Textarea } from '../ui/Field';
import { formatDateTime } from '../../utils/formatters';
import {
  AUDIT_STATUS, ITEM_RESULTS, RESULT_CHOICES, canLabelAuditItem, describeAuditEvent, describeAuditProgress, describeFindings, findAuditItem, findingProblem, expectedNow, serialChanged,
} from '../../utils/assetAudits';

const errorMessage = (err, fallback) => err?.response?.data?.message || fallback;

export const AuditStatusPill = ({ status }) => {
  const meta = AUDIT_STATUS[status] || { label: status, tone: 'neutral' };
  return <Pill tone={meta.tone} className="uppercase tracking-wider">{meta.label}</Pill>;
};

const ResultPill = ({ result }) => {
  const meta = ITEM_RESULTS[result] || { label: result, tone: 'neutral' };
  return <Pill tone={meta.tone}>{meta.label}</Pill>;
};

/** One checklist row; open audits get an inline "record finding" form. */
function AuditItemRow({ item, editable, editing, closed, onEdit, editorRef, showHolding, canOpenAsset, onLabel, onSave }) {
  const [result, setResult] = useState(item.result === 'pending' ? 'verified' : item.result);
  const [remarks, setRemarks] = useState(item.remarks || '');
  const isStock = item.kind === 'stock';
  const expected = expectedNow(item);
  const [found, setFound] = useState(String(Math.min(item.foundQuantity ?? expected, expected)));
  const idBase = useId();
  const [reviewed, setReviewed] = useState(item);
  const changed = reviewed.revision !== item.revision || reviewed.expectedQuantity !== item.expectedQuantity
    || reviewed.stillHeld !== item.stillHeld || reviewed.currentSerial !== item.currentSerial
    || reviewed.heldQuantity !== item.heldQuantity;
  const needsRemark = result !== 'verified';
  const problem = findingProblem({ ...item, expectedQuantity: expected }, { result, remarks, found });

  useEffect(() => {
    if (editing) {
      const editor = editorRef.current;
      const target = closed || changed ? editor?.querySelector('button') : editor?.querySelector('input:checked');
      target?.focus({ preventScroll: true });
      editor?.scrollIntoView({ block: 'nearest' });
    }
  }, [editing, editorRef, closed, changed]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (problem || changed || !editable) return;
    await onSave(item.id, {
      result,
      revision: item.revision,
      stillHeld: item.stillHeld,
      currentSerial: item.currentSerial,
      remarks: remarks.trim() || undefined,
      ...(isStock ? { foundQuantity: Number(found), expectedQuantity: item.expectedQuantity, heldQuantity: item.heldQuantity } : {}),
    });
  };

  const selectedStyle = {
    verified: 'border-success bg-success/10 text-success',
    missing: 'border-danger bg-danger/10 text-danger',
    damaged: 'border-warning bg-warning/10 text-warning',
  };
  const Icon = isStock ? Package : Laptop;
  return (
    <li className={`p-3 rounded-xl border transition-colors ${editing ? 'bg-surface border-accent/60 ring-2 ring-accent/10' : 'bg-base/80 border-border/80'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0 flex-1 basis-32">
          <Icon className="w-4 h-4 mt-0.5 text-accent shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            {item.assetId && canOpenAsset ? (
              <Link target="_blank" rel="noopener noreferrer" to={`/inventory/${item.assetId}`} className="text-sm font-semibold text-primary hover:text-accent break-words">
                {item.name}
              </Link>
            ) : (
              <span className="text-sm font-semibold text-primary break-words">{item.name}</span>
            )}
            <p className="text-[11px] text-secondary">
              {[
                item.assetTag && <span key="tag" className="font-mono font-semibold text-primary">{item.assetTag}</span>,
                item.serialNumber && <span key="sn" className="font-mono break-all">{item.serialNumber}</span>,
                item.categoryName,
                isStock && `on record: ${item.expectedQuantity}${item.foundQuantity !== null && item.foundQuantity !== undefined ? ` · found: ${item.foundQuantity}` : ''}`,
              ].filter(Boolean).reduce((acc, part, i) => (i ? [...acc, ' · ', part] : [part]), [])}
            </p>
            {item.missingInLatestAudit && item.result !== 'missing' && (
              <p className="text-xs text-warning mt-1">Marked missing in the latest audit. QR printing is unavailable.</p>
            )}
            {serialChanged(item) && <p className="text-xs text-warning mt-1">The serial number in inventory has changed since this was listed. Check it against the device.{item.currentSerial && <span className="block font-mono wrap-anywhere">Current serial {item.currentSerial}</span>}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:ml-auto">
          {showHolding && !item.stillHeld && (
            <Pill tone="info" title="Returned or reassigned since the audit started">No longer held</Pill>
          )}
          {showHolding && item.stillHeld && item.kind === 'stock' && item.heldQuantity !== null && item.result !== 'pending'
            && item.heldQuantity !== item.expectedQuantity && (
            <Pill tone="info" title="Their bulk quantity changed after this was checked">Now holds {item.heldQuantity}</Pill>
          )}
          {item.printedAt && <Pill tone="success">QR printed</Pill>}
          <ResultPill result={item.result} />
        </div>
        {(onLabel || (editable && !editing)) && (
          <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-end">
            {onLabel && (
              <Button size="sm" variant="secondary" onClick={onLabel} aria-label={`QR label for ${item.name} (${item.assetTag})`}>
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                QR label
              </Button>
            )}
            {editable && !editing && (
              <Button size="sm" variant="secondary" onClick={() => onEdit(item.id)} aria-label={`${item.result === 'pending' ? 'Check' : 'Change finding for'} ${item.name}`}>
                {item.result === 'pending' ? <ClipboardCheck className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                <span>{item.result === 'pending' ? 'Check' : 'Change'}</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {(!editing || closed) && (item.remarks || item.checkedAt) && (
        <div className="mt-2 pl-6 text-xs text-secondary space-y-0.5">
          {item.remarks && <p className="text-primary whitespace-pre-wrap break-words">“{item.remarks}”</p>}
          {item.checkedAt && <p>Checked by {item.checkedByName || 'someone'} · {formatDateTime(item.checkedAt)}</p>}
        </div>
      )}

      {editing && closed && (
        <div ref={editorRef} role="alert" className="mt-3 space-y-2 rounded-lg bg-warning/10 p-3 text-sm">
          <p>This audit closed before you could save. Copy your draft before dismissing it.</p>
          <p className="whitespace-pre-wrap">{ITEM_RESULTS[result].label}{isStock && ` · ${found} found`}{remarks && ` · ${remarks}`}</p>
          <Button size="sm" variant="secondary" onClick={() => onEdit(null)}>Dismiss draft</Button>
        </div>
      )}
      {editing && !closed && (
        <form ref={editorRef} onSubmit={handleSubmit} noValidate className="mt-3 sm:pl-6 space-y-3 scroll-my-4">
          <fieldset disabled={!editable} className="min-w-0 space-y-3">
            {changed && (
              <div role="alert" className="space-y-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
                <p className="font-semibold">This item changed while you were editing.</p>
                {reviewed.stillHeld !== item.stillHeld && <p>{item.stillHeld ? 'Now assigned to this employee.' : 'No longer assigned to this employee.'}</p>}
                {reviewed.currentSerial !== item.currentSerial && <p>Current serial · {item.currentSerial || 'Unavailable'}</p>}
                {reviewed.heldQuantity !== item.heldQuantity && <p>Currently held · {item.heldQuantity ?? 0}</p>}
                <p>Saved finding · {ITEM_RESULTS[item.result].label}
                  {item.checkedByName && ` by ${item.checkedByName}`}
                  {isStock && ` · ${item.foundQuantity ?? '—'} of ${item.expectedQuantity} found`}
                </p>
                {item.remarks && <p className="whitespace-pre-wrap">{item.remarks}</p>}
                <p>Review your draft below. Cancel to keep the saved finding.</p>
                <Button variant="secondary" size="sm" onClick={() => setReviewed(item)}>Continue with my draft</Button>
              </div>
            )}
            <fieldset>
              <legend className="text-[11px] font-semibold text-secondary uppercase tracking-wider mb-1.5">Finding</legend>
              <div className="grid grid-cols-3 gap-1.5 sm:flex sm:gap-2">
                {RESULT_CHOICES.map((choice) => (
                  <label
                    key={choice}
                    className={`py-3 px-0.5 sm:py-2 sm:px-3 text-center rounded-lg border text-xs sm:text-sm cursor-pointer transition-colors has-focus-visible:ring-2 has-focus-visible:ring-accent ${
                      result === choice ? `${selectedStyle[choice]} font-semibold` : 'border-border text-secondary hover:bg-raised'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`${idBase}-result`}
                      value={choice}
                      checked={result === choice}
                      onChange={() => setResult(choice)}
                      className="sr-only"
                    />
                    {ITEM_RESULTS[choice].label}
                  </label>
                ))}
              </div>
            </fieldset>
            {isStock && (
              <Field id={`${idBase}-found`} label={`Quantity found (of ${expected})`} className="max-w-[12rem]">
                <Input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max={expected}
                  step="1"
                  value={found}
                  onChange={(e) => setFound(e.target.value)}
                  className="font-mono"
                />
              </Field>
            )}
            <Field
              id={`${idBase}-remarks`}
              label="Remark"
              required={needsRemark}
              hint={needsRemark ? `Say what is ${result === 'missing' ? 'missing and why' : 'damaged'}.` : 'Optional.'}
            >
              <Textarea rows={2} maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </Field>
            {problem && <p className="text-xs text-warning" aria-live="polite">{problem}</p>}
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => onEdit(null)}>Cancel</Button>
              <Button size="sm" type="submit" loading={!editable} disabled={changed || Boolean(problem)}>Save finding</Button>
            </div>
          </fieldset>
        </form>
      )}
    </li>
  );
}

const EVENT_ICONS = {
  started: PlayCircle,
  item_added: Package,
  item_reopened: RefreshCw,
  item_checked: ClipboardCheck,
  item_rechecked: RefreshCw,
  remark: MessageSquare,
  completed: CheckCircle2,
  cancelled: XCircle,
};

function AuditTimeline({ events }) {
  if (!events?.length) return <p className="text-xs text-secondary">Nothing recorded yet.</p>;
  return (
    <ol className="relative border-l border-border ml-2 space-y-4">
      {events.map((event) => {
        const Icon = EVENT_ICONS[event.type] || History;
        return (
          <li key={event.id} className="ml-5">
            <span className="absolute -left-[11px] flex items-center justify-center w-[22px] h-[22px] rounded-full bg-surface border border-border">
              <Icon className="w-3 h-3 text-accent" aria-hidden="true" />
            </span>
            <p className="text-sm text-primary break-words">{describeAuditEvent(event)}</p>
            {event.note && <p className="text-xs text-primary/80 mt-0.5 whitespace-pre-wrap break-words">“{event.note}”</p>}
            <time dateTime={event.createdAt} className="text-[11px] text-secondary">{formatDateTime(event.createdAt)}</time>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * An audit's checklist, findings and timeline. `audit` may be a list row
 * (or just { id }); the full record is loaded on open. `onChanged(audit)`
 * runs after every change so the list can refresh.
 */
export default function AuditDetailsModal({ isOpen, audit: initial, onClose, onChanged }) {
  const { user, hasPermission } = useAuth();
  const [audit, setAudit] = useState(null);
  const [remark, setRemark] = useState('');
  const [addingRemark, setAddingRemark] = useState(false);
  const [closing, setClosing] = useState(null); // 'complete' | 'cancel'
  const [closeNotes, setCloseNotes] = useState({});
  const closeNote = closeNotes[closing] || '';
  const [editingId, setEditingId] = useState(null);
  const editorRef = useRef(null);
  const [discard, setDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const idBase = useId();
  const auditId = initial?.id;
  const [labelSelection, setLabelSelection] = useState(null); // 'all' or a checklist item ID
  const [code, setCode] = useState('');

  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState('');
  const [scope, setScope] = useState('all');

  useEffect(() => {
    if (!isOpen || !auditId) return;
    const controller = new AbortController();
    assetAuditsApi.getById(auditId, controller.signal).then(fresh => {
      if (!controller.signal.aborted) setAudit(fresh);
    }).catch(err => {
      if (!controller.signal.aborted) setFailure(errorMessage(err, 'Could not load the audit'));
    });
    return () => controller.abort();
  }, [isOpen, auditId, attempt]);

  const applyUpdate = (updated) => {
    setAudit(updated);
    onChanged?.(updated);
  };

  const view = audit || (initial?.employeeName ? initial : null);
  const isOpenAudit = view?.status === 'in_progress';
  const isOwn = view && String(view.employeeId) === String(user?.id);
  const canPerform = hasPermission('asset_audits:perform') && !isOwn;
  const pending = audit?.counts?.pending ?? 0;
  const canOpenAssets = hasPermission('assets:read');

  const editingItem = audit?.items.find(item => item.id === editingId);
  const editing = Boolean(editingItem);
  const saving = busy || addingRemark;
  const requestClose = () => {
    if (saving) return;
    if (editing || remark.trim() || Object.values(closeNotes).some(value => value.trim())) setDiscard(true);
    else onClose();
  };
  const showLabels = audit && audit.status !== 'cancelled' && !closing && !saving;
  const labelItems = showLabels ? audit.items.filter(canLabelAuditItem) : [];
  const verifiedLabels = labelItems.filter(item => item.result === 'verified').length;
  // Same object while nothing changes, so an open preview isn't laid out again.
  const previewItems = useMemo(() => (audit?.items || [])
    .filter(item => canLabelAuditItem(item) && (labelSelection === 'all' || item.id === labelSelection))
    .map(item => ({ ...item, serialNumber: item.currentSerial, employeeId: audit.employeeId, employeeName: audit.employeeName })), [audit, labelSelection]);

  // The preview can stay open while another auditor edits the checklist.
  const validateLabels = async (selected, signal) => {
    const fresh = await assetAuditsApi.getById(audit.id, signal);
    if (signal.aborted) return false;
    const current = new Map(fresh.items.filter(canLabelAuditItem).map(item => [item.id, item]));
    const valid = fresh.status !== 'cancelled' && selected.every(item => {
      const match = current.get(item.id);
      return samePrintDetails(match, item) && match.currentSerial === item.serialNumber && fresh.employeeName === item.employeeName;
    });
    if (!valid) {
      setLabelSelection(null);
      applyUpdate(fresh);
      toast.error('The audit changed. Review the updated checklist before printing.');
    }
    return valid;
  };

  // After a failed change (e.g. someone else completed the audit meanwhile)
  // show the audit as it is now rather than what this screen last loaded.
  const refreshAfterError = async () => {
    const fresh = await assetAuditsApi.getById(auditId).catch(() => null);
    if (fresh) applyUpdate(fresh);
    return fresh;
  };

  const handleCheck = async (itemId, data) => {
    if (saving) return;
    setBusy(true);
    try {
      applyUpdate(await assetAuditsApi.checkItem(audit.id, itemId, data));
      setEditingId(null);
      toast.success('Finding saved', { duration: 1300 });
    } catch (err) {
      toast.error(errorMessage(err, 'Could not save the finding'));
      await refreshAfterError();
    } finally {
      setBusy(false);
    }
  };

  // A handheld scanner types the code and presses Enter; so can a person.
  const term = code.trim().toLowerCase();
  const items = audit?.items ?? [];
  const hasIssue = item => ['missing', 'damaged'].includes(item.result);
  const visible = items.filter(item => {
    if (item.id === editingId) return true;
    if (term) return [item.name, item.assetTag, item.currentSerial, item.serialNumber]
      .some(value => value?.toLowerCase().includes(term));
    if (scope === 'issues') return hasIssue(item);
    return scope === 'all' || item.result === scope;
  });

  const openItem = id => {
    setCode('');
    setScope('all');
    setEditingId(id);
  };

  const handleFind = (e) => {
    e.preventDefault();
    const item = findAuditItem(audit.items, code);
    if (!item) {
      toast.error(visible.length ? 'Choose a matching item below or enter its full asset ID or serial.' : 'No matching items on this checklist.');
      return;
    }
    openItem(item.id);
  };

  const handleAddRemark = async (e) => {
    e.preventDefault();
    if (!remark.trim() || saving) return;
    setAddingRemark(true);
    try {
      applyUpdate(await assetAuditsApi.addRemark(audit.id, remark.trim()));
      setRemark('');
      toast.success('Remark added');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not add the remark'));
      await refreshAfterError();
    } finally {
      setAddingRemark(false);
    }
  };

  const handleClose = async () => {
    setBusy(true);
    try {
      const note = closeNote.trim() || undefined;
      const updated = closing === 'complete'
        ? await assetAuditsApi.complete(audit.id, note, audit.revision)
        : await assetAuditsApi.cancel(audit.id, note, audit.revision);
      applyUpdate(updated);
      toast.success(closing === 'complete' ? 'Audit completed' : 'Audit cancelled');
      setClosing(null);
      setCloseNotes({});
    } catch (err) {
      toast.error(errorMessage(err, closing === 'complete' ? 'Could not complete the audit' : 'Could not cancel the audit'));
      const fresh = await refreshAfterError();
      if (fresh && (fresh.revision !== audit.revision || fresh.status !== 'in_progress' || (closing === 'complete' && fresh.counts.pending))) {
        setClosing(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const beginClose = action => {
    if (remark.trim()) {
      toast.error('Save or clear your draft remark first.');
      document.getElementById(`${idBase}-remark`)?.focus();
      return;
    }
    setClosing(action);
  };

  const nextItem = audit?.items.find(item => item.result === 'pending');
  const footer = (
    <>
      {canPerform && isOpenAudit && audit && !closing && !editing && (
        <>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => beginClose('cancel')} className="mr-auto text-danger!">Cancel audit</Button>
          {nextItem ? (
            <Button size="sm" disabled={saving} onClick={() => openItem(nextItem.id)}>
              <ClipboardCheck className="size-4" aria-hidden="true" /> Check next ({pending})
            </Button>
          ) : (
            <Button size="sm" disabled={saving || pending > 0} onClick={() => beginClose('complete')}>
              <CheckCircle2 className="size-4" aria-hidden="true" /> Complete audit
            </Button>
          )}
        </>
      )}
      {editing && (
        <button type="button" className="mr-auto min-w-0 flex-1 text-left text-xs cursor-pointer"
          onClick={() => editorRef.current?.scrollIntoView({ block: 'center' })}>
          <span className="text-secondary">{isOpenAudit ? 'Editing finding' : 'Unsaved draft'}</span>
          <span className="block truncate font-semibold text-accent">{editingItem.name} {editingItem.serialNumber}</span>
        </button>
      )}
      {closing && (
        <>
          <Button variant="ghost" onClick={() => setClosing(null)} disabled={busy}>Back</Button>
          <Button variant={closing === 'cancel' ? 'danger' : 'primary'} onClick={handleClose} loading={busy}>
            {closing === 'complete' ? 'Confirm & complete' : 'Confirm cancel'}
          </Button>
        </>
      )}
      {!closing && <Button variant="secondary" size="sm" disabled={saving} className={canPerform && isOpenAudit && !editing ? 'max-sm:hidden' : ''} onClick={requestClose}>Close</Button>}
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      fitViewport
      onClose={requestClose}
      title={view ? <span className="line-clamp-2" title={view.employeeName}>Asset audit: {view.employeeName}</span> : 'Asset audit'}
      headerExtra={view && <AuditStatusPill status={view.status} />}
      maxWidth="max-w-3xl"
      footer={footer}
    >
      <Modal isOpen={discard} title="Discard unsaved changes?" onClose={() => setDiscard(false)} fitViewport
        footer={<>
          <Button variant="secondary" onClick={() => setDiscard(false)}>Keep editing</Button>
          <Button variant="danger" onClick={onClose}>Discard</Button>
        </>}>
        <p className="text-sm text-secondary">Your current draft will be lost. Saved findings and remarks will stay on the audit.</p>
      </Modal>
      {failure ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-error">
          {failure}
          <Button variant="secondary" onClick={() => { setFailure(''); setAttempt(n => n + 1); }}>Retry</Button>
        </div>
      ) : !audit ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => <div key={i} className="h-14 bg-base rounded-xl border border-border/60" />)}
        </div>
      ) : closing ? (
        <div className="space-y-4">
          <p className="text-sm text-primary font-medium">
            {closing === 'complete'
              ? `Complete the audit (${describeFindings(audit.counts) || 'nothing held'})?`
              : 'Cancel this audit? Findings so far stay on record.'}
          </p>
          {closing === 'complete' && items.some(hasIssue) && (
            <section aria-label="Findings to follow up" className="space-y-2 text-sm wrap-anywhere">
              <p className="text-secondary">Completing the audit leaves inventory assignments unchanged.</p>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {items.filter(hasIssue).map(item => (
                  <li key={item.id} className="space-y-1 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{item.name} {item.assetTag}</strong><ResultPill result={item.result} />
                    </div>
                    {item.kind === 'stock' && <p>{item.foundQuantity} of {item.expectedQuantity} found</p>}
                    <p className="whitespace-pre-wrap text-secondary">{item.remarks}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Field id={`${idBase}-close`} label={closing === 'complete' ? 'Overall remark' : 'Reason'} hint="Optional.">
            <Textarea disabled={busy} rows={3} maxLength={closing === 'cancel' ? 1000 : 2000} value={closeNote} onChange={e => setCloseNotes({ ...closeNotes, [closing]: e.target.value })} />
          </Field>
        </div>
      ) : (
        <div className="space-y-5 wrap-anywhere">
          {/* Summary: who, when, overall result */}
          <dl className="grid grid-cols-2 gap-3 text-sm bg-base/60 p-3 sm:p-4 rounded-xl border border-border/60">
            <div className="max-sm:col-span-2">
              <dt className="text-[11px] font-semibold text-secondary uppercase tracking-wider">Employee</dt>
              <dd className="text-primary font-medium flex flex-wrap items-center gap-2">
                {audit.employeeName}
                {audit.employeeDeleted && <Pill tone="neutral">Removed from directory</Pill>}
              </dd>
              <dd className="text-xs text-secondary">{[audit.employeeEmail, audit.employeeDepartment].filter(Boolean).join(' · ')}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold text-secondary uppercase tracking-wider">Progress</dt>
              <dd className="text-primary" aria-live="polite">{describeAuditProgress(audit.counts)}</dd>
              {audit.counts.total > 0 && (
                <dd className="h-1.5 bg-border rounded-full overflow-hidden my-1.5">
                  <div className={`h-full ${audit.counts.damaged || audit.counts.missing ? 'bg-warning' : pending ? 'bg-accent' : 'bg-success'}`}
                    style={{ width: `${100 * (audit.counts.total - pending) / audit.counts.total}%` }} />
                </dd>
              )}
              {describeFindings(audit.counts) && <dd className="text-xs text-secondary">{describeFindings(audit.counts)}</dd>}
            </div>
            <div>
              <dt className="text-[11px] font-semibold text-secondary uppercase tracking-wider">Started</dt>
              <dd className="text-primary">{audit.startedByName || 'Unknown'}</dd>
              <dd className="text-xs text-secondary">{formatDateTime(audit.startedAt)}</dd>
            </div>
            {audit.completedAt && (
              <div>
                <dt className="text-[11px] font-semibold text-secondary uppercase tracking-wider">Completed</dt>
                <dd className="text-primary">{audit.completedByName || 'Unknown'}</dd>
                <dd className="text-xs text-secondary">{formatDateTime(audit.completedAt)}</dd>
              </div>
            )}
            {audit.remarks && (
              <div className="col-span-2">
                <dt className="text-[11px] font-semibold text-secondary uppercase tracking-wider">Overall remark</dt>
                <dd className="text-primary whitespace-pre-wrap break-words">{audit.remarks}</dd>
              </div>
            )}
          </dl>

          {isOwn && isOpenAudit && (
            <p className="text-xs text-secondary">This is an audit of your own items, so someone else has to check them.</p>
          )}

          {!isOpenAudit && (Object.values(closeNotes).some(value => value.trim()) || (audit.status === 'cancelled' && remark.trim())) && (
            <div role="alert" className="rounded-lg bg-warning/10 p-3 text-sm space-y-2">
              <p>This audit closed. Copy any unsaved notes you want to keep.</p>
              {closeNotes.complete && <p className="whitespace-pre-wrap">Overall remark · {closeNotes.complete}</p>}
              {closeNotes.cancel && <p className="whitespace-pre-wrap">Reason · {closeNotes.cancel}</p>}
              {audit.status === 'cancelled' && <p className="whitespace-pre-wrap">{remark}</p>}
              <Button size="sm" variant="secondary" onClick={() => {
                setCloseNotes({});
                if (audit.status === 'cancelled') setRemark('');
              }}>Dismiss notes</Button>
            </div>
          )}

          {/* Checklist */}
          <section className="space-y-3" aria-labelledby={`${idBase}-items`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
              <h4 id={`${idBase}-items`} className="text-xs font-semibold text-secondary uppercase tracking-wider flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-accent" aria-hidden="true" />
                Items ({audit.items.length})
              </h4>
              {labelItems.length > 0 && (
                <Button size="sm" variant="secondary" onClick={() => setLabelSelection('all')}>
                  <QrCode className="w-4 h-4" aria-hidden="true" />
                  Print QR labels{verifiedLabels > 0 && ` (${verifiedLabels})`}
                </Button>
              )}
            </div>
            {items.length > 0 && !editing && (items.length > 1 || (canPerform && isOpenAudit)) && (
              <form onSubmit={canPerform && isOpenAudit ? handleFind : e => e.preventDefault()} className="flex flex-wrap gap-2">
                <label htmlFor={`${idBase}-find`} className="basis-full text-sm font-medium">Find an item<span className="sr-only"> by Asset ID or serial number</span></label>
                <Input id={`${idBase}-find`} type="search" value={code} disabled={saving} autoComplete="off" onChange={e => setCode(e.target.value)}
                  placeholder="Name, ID or serial" className="flex-1 font-mono placeholder:font-sans" />
                {canPerform && isOpenAudit && <Button type="submit" variant="secondary" disabled={!code.trim() || saving}>
                  <ScanLine className="w-4 h-4" aria-hidden="true" />Find
                </Button>}
              </form>
            )}
            {items.length > 1 && !editing && !term && (
              <SegmentedControl label="Checklist filter" size="sm" value={scope} onChange={setScope}
                className="max-sm:w-full max-sm:[&_button]:px-1!"
                options={[
                  { value: 'all', label: 'All', count: items.length },
                  { value: 'pending', label: 'Pending', count: pending },
                  { value: 'issues', label: 'Issues', count: items.filter(hasIssue).length },
                ]} />
            )}
            <QrLabelsModal
              isOpen={Boolean(isOpen && showLabels && labelSelection && previewItems.length)}
              assets={previewItems}
              isSelected={labelSelection === 'all' ? item => item.result === 'verified' : undefined}
              validateLabels={validateLabels}
              onConfirm={hasPermission('asset_audits:perform') ? async items => {
                try {
                  await assetAuditsApi.confirmLabels(items);
                } catch (err) {
                  if (err.response?.status === 409) {
                    setLabelSelection(null);
                    await refreshAfterError();
                  }
                  throw err;
                }
                onChanged?.();
                // The server's print time is what the next print is checked against.
                if (await refreshAfterError()) return;
                const ids = new Set(items.map(item => item.id));
                setAudit(prev => ({ ...prev, items: prev.items.map(item =>
                  ids.has(item.id) ? { ...item, printedAt: new Date().toISOString() } : item) }));
              } : undefined}
              onClose={() => setLabelSelection(null)}
            />
            {audit.items.length === 0 ? (
              <p className="text-xs text-secondary">The employee held no assets or bulk items when this audit started.</p>
            ) : !visible.length ? (
              <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-secondary">
                {term ? 'No matching items.' : scope === 'pending' ? 'No checks left.' : 'No missing or damaged items.'}
                <Button size="sm" variant="ghost" onClick={() => { setScope('all'); setCode(''); }}>Show all items</Button>
              </div>
            ) : (
              <ul className="space-y-2">
                {visible.map((item) => (
                  <AuditItemRow
                    key={`${item.id}-${editingId === item.id ? 'editing' : 'view'}`}
                    item={item}
                    editable={canPerform && isOpenAudit && !saving && (!editing || item.id === editingId)}
                    editing={editing && item.id === editingId}
                    closed={!isOpenAudit}
                    onEdit={id => term ? openItem(id) : setEditingId(id)}
                    editorRef={editorRef}
                    showHolding={isOpenAudit || (audit.status !== 'cancelled' && item.kind === 'asset')}
                    canOpenAsset={canOpenAssets}
                    onLabel={showLabels && canLabelAuditItem(item) ? () => setLabelSelection(item.id) : undefined}
                    onSave={handleCheck}
                  />
                ))}
              </ul>
            )}
          </section>

          {/* Timeline */}
          <section className="space-y-3" aria-labelledby={`${idBase}-timeline`}>
            <h4 id={`${idBase}-timeline`} className="text-xs font-semibold text-secondary uppercase tracking-wider flex items-center gap-2 border-b border-border/60 pb-2.5">
              <History className="w-4 h-4 text-accent" aria-hidden="true" />
              Timeline
            </h4>
            <AuditTimeline events={audit.timeline} />
            {canPerform && audit.status !== 'cancelled' && !editing && (
              <form onSubmit={handleAddRemark} className="flex flex-col sm:flex-row gap-2 pt-2">
                <label htmlFor={`${idBase}-remark`} className="sr-only">Add a remark</label>
                <Input
                  id={`${idBase}-remark`}
                  disabled={saving}
                  value={remark}
                  maxLength={2000}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder={isOpenAudit ? 'Add a remark…' : 'Add a follow-up remark…'}
                  className="flex-1"
                />
                <Button type="submit" variant="secondary" loading={addingRemark} disabled={!remark.trim()}>
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  Add remark
                </Button>
              </form>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
