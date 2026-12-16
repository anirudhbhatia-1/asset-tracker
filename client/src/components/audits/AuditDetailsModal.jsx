import React, { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  ClipboardCheck, Package, Laptop, MessageSquare, PlayCircle, CheckCircle2, XCircle, RefreshCw, History, Pencil, QrCode,
} from 'lucide-react';
import { assetAuditsApi } from '../../api/assetAuditsApi';
import { useAuth } from '../../context/AuthContext';
import QrLabelsModal from '../inventory/QrLabelsModal';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Pill from '../ui/Pill';
import Field, { Input, Textarea } from '../ui/Field';
import { formatDateTime } from '../../utils/formatters';
import {
  AUDIT_STATUS, ITEM_RESULTS, RESULT_CHOICES, auditLabelIssue, canLabelAuditItem, describeAuditEvent, describeAuditProgress, describeFindings, findingProblem,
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
function AuditItemRow({ item, editable, showHolding, canOpenAsset, onLabel, labelIssue, onSave }) {
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState(item.result === 'pending' ? 'verified' : item.result);
  const [remarks, setRemarks] = useState(item.remarks || '');
  const [found, setFound] = useState(String(item.foundQuantity ?? item.expectedQuantity));
  const [saving, setSaving] = useState(false);
  const idBase = useId();
  const isStock = item.kind === 'stock';
  const needsRemark = result !== 'verified';
  const problem = findingProblem(item, { result, remarks, found });

  const startEditing = () => {
    setResult(item.result === 'pending' ? 'verified' : item.result);
    setRemarks(item.remarks || '');
    setFound(String(item.foundQuantity ?? item.expectedQuantity));
    setEditing(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (problem) return;
    setSaving(true);
    try {
      await onSave(item.id, {
        result,
        remarks: remarks.trim() || undefined,
        ...(isStock ? { foundQuantity: Number(found) } : {}),
      });
      setEditing(false);
    } catch {
      // The parent showed the error.
    } finally {
      setSaving(false);
    }
  };

  const Icon = isStock ? Package : Laptop;
  return (
    <li className="bg-base/80 p-3 rounded-xl border border-border/80">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0 flex-1 basis-32">
          <Icon className="w-4 h-4 mt-0.5 text-accent shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            {item.assetId && canOpenAsset ? (
              <Link to={`/inventory/${item.assetId}`} className="text-sm font-semibold text-primary hover:text-accent break-words">
                {item.name}
              </Link>
            ) : (
              <span className="text-sm font-semibold text-primary break-words">{item.name}</span>
            )}
            <p className="text-[11px] text-secondary">
              {[
                item.serialNumber && <span key="sn" className="font-mono break-all">{item.serialNumber}</span>,
                item.categoryName,
                isStock && `on record: ${item.expectedQuantity}${item.foundQuantity !== null && item.foundQuantity !== undefined ? ` · found: ${item.foundQuantity}` : ''}`,
              ].filter(Boolean).reduce((acc, part, i) => (i ? [...acc, ' · ', part] : [part]), [])}
            </p>
            {labelIssue && <p className="text-xs text-secondary mt-1">{labelIssue}</p>}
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
          <ResultPill result={item.result} />
        </div>
        {(onLabel || (editable && !editing)) && (
          <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-end">
            {onLabel && (
              <Button size="sm" variant="secondary" onClick={onLabel} aria-label={`QR label for ${item.name} (${item.serialNumber})`}>
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                QR label
              </Button>
            )}
            {editable && !editing && (
              <Button size="sm" variant="secondary" onClick={startEditing} aria-label={`${item.result === 'pending' ? 'Check' : 'Change finding for'} ${item.name}`}>
                {item.result === 'pending' ? <ClipboardCheck className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                <span>{item.result === 'pending' ? 'Check' : 'Change'}</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {!editing && (item.remarks || item.checkedAt) && (
        <div className="mt-2 pl-6 text-xs text-secondary space-y-0.5">
          {item.remarks && <p className="text-primary whitespace-pre-wrap break-words">“{item.remarks}”</p>}
          {item.checkedAt && <p>Checked by {item.checkedByName || 'someone'} · {formatDateTime(item.checkedAt)}</p>}
        </div>
      )}

      {editing && (
        <form onSubmit={handleSubmit} noValidate className="mt-3 pl-6 space-y-3">
          <fieldset>
            <legend className="text-[11px] font-semibold text-secondary uppercase tracking-wider mb-1.5">Finding</legend>
            <div className="flex flex-wrap gap-2">
              {RESULT_CHOICES.map((choice) => (
                <label
                  key={choice}
                  className={`px-3 py-1.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                    result === choice ? 'border-accent bg-accent/10 text-primary font-semibold' : 'border-border text-secondary hover:bg-raised'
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
            <Field id={`${idBase}-found`} label={`Quantity found (of ${item.expectedQuantity})`} className="max-w-[12rem]">
              <Input
                type="number"
                inputMode="numeric"
                min="0"
                max={item.expectedQuantity}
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
            <Button size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
            <Button size="sm" type="submit" loading={saving} disabled={Boolean(problem)}>Save finding</Button>
          </div>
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
  const [closeNote, setCloseNote] = useState('');
  const [busy, setBusy] = useState(false);
  const idBase = useId();
  const auditId = initial?.id;
  const [labelSelection, setLabelSelection] = useState(null); // 'all' or a checklist item ID

  useEffect(() => {
    if (!isOpen || !auditId) return;
    // Ignore late responses after closing or switching to another audit.
    let active = true;
    assetAuditsApi.getById(auditId).then((fresh) => {
      if (active) setAudit(fresh);
    }).catch((err) => {
      if (!active) return;
      toast.error(errorMessage(err, 'Could not load the audit'));
      onClose();
    });
    return () => { active = false; };
  }, [isOpen, auditId, onClose]);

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

  const showLabels = audit && audit.status !== 'cancelled' && !closing;
  const labelItems = showLabels ? audit.items.filter(canLabelAuditItem) : [];
  const previewItems = labelSelection === 'all' ? labelItems : labelItems.filter(item => item.id === labelSelection);

  // The preview can stay open while another auditor edits the checklist.
  const validateLabels = async (selected, signal) => {
    const fresh = await assetAuditsApi.getById(audit.id, signal);
    if (signal.aborted) return false;
    const current = new Map(fresh.items.filter(canLabelAuditItem).map(item => [item.id, item]));
    const valid = fresh.status !== 'cancelled' && selected.every(item => {
      const match = current.get(item.id);
      return match && match.assetId === item.assetId && match.serialNumber === item.serialNumber;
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
  const refreshAfterError = () => {
    assetAuditsApi.getById(auditId).then((fresh) => {
      setAudit(fresh);
      onChanged?.(fresh);
    }).catch(() => {});
  };

  const handleCheck = async (itemId, data) => {
    try {
      applyUpdate(await assetAuditsApi.checkItem(audit.id, itemId, data));
    } catch (err) {
      toast.error(errorMessage(err, 'Could not save the finding'));
      refreshAfterError();
      throw err;
    }
  };

  const handleAddRemark = async (e) => {
    e.preventDefault();
    if (!remark.trim()) return;
    setAddingRemark(true);
    try {
      applyUpdate(await assetAuditsApi.addRemark(audit.id, remark.trim()));
      setRemark('');
      toast.success('Remark added');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not add the remark'));
      refreshAfterError();
    } finally {
      setAddingRemark(false);
    }
  };

  const handleClose = async () => {
    setBusy(true);
    try {
      const note = closeNote.trim() || undefined;
      const updated = closing === 'complete'
        ? await assetAuditsApi.complete(audit.id, note)
        : await assetAuditsApi.cancel(audit.id, note);
      applyUpdate(updated);
      toast.success(closing === 'complete' ? 'Audit completed' : 'Audit cancelled');
      setClosing(null);
      setCloseNote('');
    } catch (err) {
      toast.error(errorMessage(err, closing === 'complete' ? 'Could not complete the audit' : 'Could not cancel the audit'));
      setClosing(null);
      refreshAfterError();
    } finally {
      setBusy(false);
    }
  };

  const footer = (
    <>
      {canPerform && isOpenAudit && audit && !closing && (
        <>
          <Button variant="danger-outline" onClick={() => setClosing('cancel')} className="sm:mr-auto">Cancel audit</Button>
          <Button
            onClick={() => setClosing('complete')}
            disabled={pending > 0}
            title={pending > 0 ? `Check the remaining ${pending} item${pending === 1 ? '' : 's'} first` : undefined}
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            Complete audit
          </Button>
        </>
      )}
      {closing && (
        <>
          <Button variant="ghost" onClick={() => { setClosing(null); setCloseNote(''); }} disabled={busy}>Back</Button>
          <Button variant={closing === 'cancel' ? 'danger' : 'primary'} onClick={handleClose} loading={busy}>
            {closing === 'complete' ? 'Confirm & complete' : 'Confirm cancel'}
          </Button>
        </>
      )}
      {!closing && <Button variant="secondary" onClick={onClose}>Close</Button>}
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={busy ? () => {} : onClose}
      title={view ? `Asset audit: ${view.employeeName}` : 'Asset audit'}
      headerExtra={view && <AuditStatusPill status={view.status} />}
      maxWidth="max-w-3xl"
      footer={footer}
    >
      {!audit ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => <div key={i} className="h-14 bg-base rounded-xl border border-border/60" />)}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Summary: who, when, overall result */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-base/60 p-4 rounded-xl border border-border/60">
            <div>
              <dt className="text-[11px] font-semibold text-secondary uppercase tracking-wider">Employee</dt>
              <dd className="text-primary font-medium flex items-center gap-2">
                {audit.employeeName}
                {audit.employeeDeleted && <Pill tone="neutral">Removed from directory</Pill>}
              </dd>
              <dd className="text-xs text-secondary">{[audit.employeeEmail, audit.employeeDepartment].filter(Boolean).join(' · ')}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold text-secondary uppercase tracking-wider">Progress</dt>
              <dd className="text-primary">{describeAuditProgress(audit.counts)}</dd>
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
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold text-secondary uppercase tracking-wider">Overall remark</dt>
                <dd className="text-primary whitespace-pre-wrap break-words">{audit.remarks}</dd>
              </div>
            )}
          </dl>

          {isOwn && isOpenAudit && (
            <p className="text-xs text-secondary">This is an audit of your own items, so someone else has to check them.</p>
          )}

          {closing && (
            <div className="space-y-2 p-4 rounded-xl border border-border bg-surface">
              <p className="text-sm text-primary font-medium">
                {closing === 'complete'
                  ? `Complete the audit (${describeFindings(audit.counts) || 'nothing held'})?`
                  : 'Cancel this audit? Findings so far stay on record.'}
              </p>
              <Field id={`${idBase}-close`} label={closing === 'complete' ? 'Overall remark' : 'Reason'} hint="Optional.">
                <Textarea rows={3} maxLength={2000} value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
              </Field>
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
                  Print QR labels ({labelItems.length})
                </Button>
              )}
            </div>
            <QrLabelsModal
              isOpen={isOpen && previewItems.length > 0}
              assets={previewItems}
              validateLabels={validateLabels}
              onClose={() => setLabelSelection(null)}
            />
            {audit.items.length === 0 ? (
              <p className="text-xs text-secondary">The employee held no assets or bulk items when this audit started.</p>
            ) : (
              <ul className="space-y-2">
                {audit.items.map((item) => (
                  <AuditItemRow
                    key={`${item.id}-${item.checkedAt || ''}`}
                    item={item}
                    editable={canPerform && isOpenAudit && !closing}
                    showHolding={isOpenAudit || (showLabels && item.kind === 'asset')}
                    labelIssue={showLabels && auditLabelIssue(item)}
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
            {canPerform && audit.status !== 'cancelled' && !closing && (
              <form onSubmit={handleAddRemark} className="flex flex-col sm:flex-row gap-2 pt-2">
                <label htmlFor={`${idBase}-remark`} className="sr-only">Add a remark</label>
                <Input
                  id={`${idBase}-remark`}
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
