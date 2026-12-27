import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, Package, ArrowRightLeft, History, AlertCircle, AlertTriangle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getAvailableAssets } from '../../api/assetsApi';
import { ticketsApi } from '../../api/ticketsApi';
import { formatDateTime } from '../../utils/formatters';
import { canWorkTicket, getTicketStatusOptions, TICKET_STATUS_LABELS } from '../../utils/ticketStatus';
import TicketStatusBadge from './TicketStatusBadge';
import DraftModal, { DiscardDialog } from '../ui/DraftModal';
import Button from '../ui/Button';
import Field, { Select, Textarea } from '../ui/Field';
import { PRIORITIES, priorityLabel, queueLabel, historyEventLabel, historyEventActor, ticketRef } from '../../utils/ticketMeta';

const errorMessage = (err, fallback) => err?.response?.data?.message || fallback;

function Detail({ label, children, className = '' }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs font-medium text-secondary mb-1">{label}</dt>
      <dd className="text-sm text-primary break-words">{children}</dd>
    </div>
  );
}

// Actions come from the page that owns the ticket list (useTickets there), so
// a change made here shows up in that list straight away.
//   onUpdate(id, payload), onTransfer(id, targetAdminType, note),
//   onConfirmClose(id), onReopen(ticket) — onReopen may open a reason prompt.
const TicketDetails = ({ isOpen, onClose, ticket, onUpdate, onTransfer, onConfirmClose, onReopen }) => {
  const { user, hasPermission } = useAuth();
  const isTicketOwner = user?.id != null && ticket?.employee_id != null
    && String(user.id) === String(ticket.employee_id);
  const canResolve = hasPermission('tickets:resolve');
  const canOpenAssets = hasPermission('assets:read');
  // Only the queue that holds the ticket (or a Director) may work it.
  const canWork = canWorkTicket(user, ticket);
  const canUpdate = canWork && hasPermission('tickets:update') && !!onUpdate;
  const canTransfer = canWork && canResolve && !!onTransfer && ['open', 'in_progress'].includes(ticket?.status);
  const isHandlingAdmin = canUpdate || canTransfer;
  // Someone who may transfer but not edit only gets the transfer form.
  const transferOnly = canTransfer && !canUpdate;

  // What this person is looking at; the server refuses the save if somebody
  // else has moved the ticket since.
  const [openedStatus] = useState(ticket.status);
  const [status, setStatus] = useState(ticket.status);
  const [resolutionNotes, setResolutionNotes] = useState(ticket.resolution_notes || '');
  const [resolvedAssetId, setResolvedAssetId] = useState('');
  const [priority, setPriority] = useState(ticket.priority || 'medium');

  const [assets, setAssets] = useState([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  const [assetError, setAssetError] = useState('');
  const [assetRetry, setAssetRetry] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const [transferNote, setTransferNote] = useState('');
  const [showTransferMode, setShowTransferMode] = useState(false);
  const [targetAdminType, setTargetAdminType] = useState('');

  const ticketId = ticket?.id;

  useEffect(() => {
    if (!isOpen || !ticketId) return undefined;
    let cancelled = false;

    ticketsApi.getHistory(ticketId)
      .then(data => { if (!cancelled) setHistory(data || []); })
      .catch(() => {
        if (!cancelled) {
          setHistory([]);
          setHistoryFailed(true);
        }
      })
      .finally(() => { if (!cancelled) setLoadingHistory(false); });
    return () => { cancelled = true; };
  }, [isOpen, ticketId, historyRetry]);

  // Fulfilling a request hands out an in-stock company asset, so the picker
  // only appears (and only loads) when the admin is choosing Resolved.
  const isChoosingResolved = !!ticket && status === 'resolved' && ticket.status !== 'resolved';
  const showAssetPicker = isOpen && canUpdate && !showTransferMode && isChoosingResolved && ticket?.type === 'request';

  useEffect(() => {
    if (!showAssetPicker) return undefined;
    let cancelled = false;
    getAvailableAssets()
      .then(res => { if (!cancelled) setAssets(res.data?.data || []); })
      .catch(err => {
        if (!cancelled) setAssetError(errorMessage(err, 'Could not load available assets'));
      })
      .finally(() => { if (!cancelled) setLoadingAssets(false); });
    return () => { cancelled = true; };
  }, [showAssetPicker, ticketId, assetRetry]);

  const changeStatus = next => {
    setStatus(next);
    setFormError(null);
    setAssetError('');
    setResolvedAssetId('');
    setAssets([]);
    setLoadingAssets(next === 'resolved' && ticket.type === 'request' && ticket.status !== 'resolved');
  };

  const statusOptions = getTicketStatusOptions(ticket.status, canResolve);
  const inTransferMode = showTransferMode || transferOnly;

  const dirty = isHandlingAdmin && (inTransferMode ? Boolean(transferNote || targetAdminType)
    : Boolean(status && (status !== ticket.status || priority !== (ticket.priority || 'medium')
      || resolutionNotes !== (ticket.resolution_notes || '') || resolvedAssetId)));
  const switchMode = () => {
    setStatus(ticket.status);
    setPriority(ticket.priority || 'medium');
    setResolutionNotes(ticket.resolution_notes || '');
    setResolvedAssetId('');
    setTransferNote('');
    setTargetAdminType('');
    setFormError(null);
    setShowTransferMode(!inTransferMode);
    setSwitching(false);
  };
  const requestSwitch = () => dirty ? setSwitching(true) : switchMode();

  // Runs a ticket action; server refusals (400/403/409) stay visible in the
  // modal so the admin can adjust and retry.
  const runAction = async (action, fallback) => {
    if (submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await action();
      onClose();
    } catch (err) {
      setFormError(errorMessage(err, fallback));
    } finally {
      setSubmitting(false);
    }
  };

  // The person who raised the ticket confirms or reopens it once resolved,
  // even when they could also work it (e.g. a Director's own ticket).
  // Nobody is left to do it when that person has gone, so a Director may.
  const forLeaver = Boolean(ticket.employee_left) && (user?.role === 'director' || user?.isDirector);
  const showOwnerActions = ticket.status === 'resolved' && (isTicketOwner || forLeaver);
  const ownerActions = (
    <div className="flex flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:[&>button]:grow max-sm:[&>button]:px-2!">
      {onReopen && (
        <Button size="sm" variant="ghost" onClick={() => onReopen(ticket)} disabled={submitting || dirty}>
          Reopen Ticket
        </Button>
      )}
      <Button
        size="sm" variant="success"
        onClick={() => runAction(() => onConfirmClose(ticket.id), 'Failed to close ticket')}
        disabled={!onConfirmClose || dirty}
        loading={submitting}
      >
        <Check className="w-4 h-4" aria-hidden="true" />
        Confirm Resolution
      </Button>
    </div>
  );

  const handleSubmit = (e) => {
    e.preventDefault();

    if (inTransferMode) {
      if (!targetAdminType || !transferNote.trim()) {
        setFormError('Choose a team and enter a reason for the transfer.');
        return;
      }
      runAction(() => onTransfer(ticket.id, targetAdminType, transferNote.trim()), 'Failed to transfer ticket');
      return;
    }

    if (!dirty || (showAssetPicker && loadingAssets)) return;
    const payload = {};
    if (status !== ticket.status) payload.status = status;
    if (resolutionNotes !== (ticket.resolution_notes || '')) payload.resolutionNotes = resolutionNotes.trim() || null;
    // Only sent when changed, so an unchanged ticket keeps its priority.
    if (priority && priority !== (ticket.priority || 'medium')) payload.priority = priority;
    // Only send an asset when fulfilling now; leaving it out keeps whatever
    // the ticket already records.
    if (showAssetPicker && resolvedAssetId) {
      payload.resolvedAssetId = parseInt(resolvedAssetId, 10);
    }
    runAction(() => onUpdate(ticket.id, { ...payload, expectedStatus: openedStatus }), 'Failed to update ticket');
  };

  const getEventIcon = (type) => {
    if (type === 'created') return <Package className="w-3 h-3 text-on-accent" />;
    if (type === 'escalated') return <AlertTriangle className="w-3 h-3 text-on-accent" />;
    if (type === 'transferred') return <ArrowRightLeft className="w-3 h-3 text-on-accent" />;
    if (type === 'resolved' || type === 'rejected' || type === 'closed') return <Check className="w-3 h-3 text-on-accent" />;
    return <History className="w-3 h-3 text-on-accent" />;
  };

  const requester = ticket.employee_name || (isTicketOwner ? user?.name : null);

  const footer = requestClose => (
    <>
      {formError && (
        <div role="alert" className="w-full flex items-start gap-2 text-error text-sm wrap-anywhere">
          <AlertCircle aria-hidden="true" className="size-4 shrink-0 mt-0.5" />{formError}
        </div>
      )}
      {isHandlingAdmin ? (
        <>
          <Button size="sm" variant="ghost" disabled={submitting} onClick={requestClose}>Cancel</Button>
          <Button size="sm" type="submit" form="resolve-form" loading={submitting}
            disabled={!inTransferMode && (!dirty || (showAssetPicker && loadingAssets))}>
            {inTransferMode ? <ArrowRightLeft className="size-4" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
            {inTransferMode ? 'Confirm Transfer' : resolvedAssetId ? 'Assign & resolve' : 'Save Changes'}
          </Button>
        </>
      ) : showOwnerActions ? ownerActions : (
        <Button variant="secondary" onClick={requestClose}>Close</Button>
      )}
    </>
  );

  return (
    <DraftModal dirty={dirty} busy={submitting}
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="max-w-2xl"
      title={<span className="font-mono">{ticketRef(ticket)}</span>}
      headerExtra={<TicketStatusBadge status={ticket.status} />}
      footer={footer}
    >
      <div className="space-y-5 wrap-anywhere">
        <DiscardDialog open={switching} keep={() => setSwitching(false)} discard={switchMode} />
        {/* What the ticket is, and who raised it */}
        <section aria-label="Ticket details" className="space-y-4">
          <div>
            <h3 className="text-lg sm:text-xl tracking-tight text-primary font-semibold">{ticket.title}</h3>
            <p className="text-xs text-secondary mt-1.5">
              {ticket.type === 'request' ? 'Request' : 'Issue'} · {priorityLabel(ticket.priority)} priority · {formatDateTime(ticket.created_at)}
            </p>
          </div>
          {ticket.description && <p className="text-sm leading-relaxed text-primary whitespace-pre-wrap">{ticket.description}</p>}
          <dl className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3">
            <Detail label="Raised by">
              {requester || `Employee #${ticket.employee_id}`}{isTicketOwner && ' (you)'}
              {(ticket.employee_email || ticket.employee_department) && (
                <span className="block text-xs mt-0.5 text-secondary">
                  {[ticket.employee_email, ticket.employee_department].filter(Boolean).join(' · ')}
                </span>
              )}
            </Detail>
            <Detail label="Team">{queueLabel(ticket.current_admin_type) || 'Unassigned'}</Detail>
            {ticket.type === 'request' && (ticket.category_name || ticket.requested_item) && (
              <Detail label="Needs">
                {ticket.category_name || ticket.requested_item}
              </Detail>
            )}
            {ticket.asset_name && (
              <Detail label="Related device">
                {canOpenAssets && ticket.asset_id ? (
                  <Link to={`/inventory/${ticket.asset_id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-accent hover:underline">
                    <Package className="w-4 h-4 shrink-0" aria-hidden="true" /> {ticket.asset_name}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-secondary shrink-0" aria-hidden="true" /> {ticket.asset_name}
                  </span>
                )}
              </Detail>
            )}
          </dl>
        </section>

        {/* Owner confirm/reopen for a resolved ticket they can also work */}
        {isHandlingAdmin && showOwnerActions && (
          <div className="space-y-2 border-l-2 border-accent pl-3">
            <h3 className="text-sm font-semibold text-accent">{isTicketOwner ? 'Review your resolution' : `${requester || 'The requester'} has left: close it for them`}</h3>
            {ticket.resolution_notes && <p className="text-sm text-primary whitespace-pre-wrap">{ticket.resolution_notes}</p>}
            <p className="text-xs text-secondary">{dirty ? 'Save or discard your edits before reviewing the resolution.' : 'Confirm to close permanently, or reopen if you still need help.'}</p>
            {ownerActions}
          </div>
        )}

        {/* Working the ticket comes before the history, so it's in reach. */}
        {isHandlingAdmin ? (
          <form id="resolve-form" onSubmit={handleSubmit} className="border-t border-border pt-5">
            <fieldset disabled={submitting} className="min-w-0 space-y-4">
              {!inTransferMode ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-primary">Update ticket</h3>
                    {canTransfer && canUpdate && (
                      <Button variant="ghost" size="sm" onClick={requestSwitch}>
                        <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        Transfer
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <Field id="ticket-status" label="Status" hint={!canResolve ? 'Resolving or rejecting needs the Resolve Tickets permission.' : undefined}>
                      <Select value={status} onChange={e => changeStatus(e.target.value)}>
                        {/* Only the moves the server allows from the current status */}
                        {statusOptions.map(value => (
                          <option key={value} value={value}>{TICKET_STATUS_LABELS[value] || value}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field id="ticket-priority" label="Priority">
                      <Select value={priority} onChange={(e) => { setPriority(e.target.value); setFormError(null); }}>
                        {PRIORITIES.map((p) => (
                          <option key={p.value} value={p.value}>{p.label}</option>
                        ))}
                      </Select>
                    </Field>
                  </div>

                  {showAssetPicker && (
                    <Field
                      id="ticket-resolved-asset"
                      label="Hand out an asset (optional)"
                      hint="The selected asset is assigned to the requester when you save."
                      labelAction={loadingAssets ? <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" aria-label="Loading assets" /> : null}
                    >
                      <Select disabled={loadingAssets || !!assetError} value={resolvedAssetId} onChange={(e) => { setResolvedAssetId(e.target.value); setFormError(null); }}>
                        <option value="">No asset</option>
                        {assets.map(a => (
                          <option key={a.id} value={a.id}>{a.name} ({[a.assetTag, a.serialNumber].filter(Boolean).join(', ')})</option>
                        ))}
                      </Select>
                    </Field>
                  )}

                  {showAssetPicker && assetError && (
                    <div role="alert" className="text-sm flex items-center gap-2 text-error">
                      {assetError}
                      <Button variant="secondary" size="sm" onClick={() => { setLoadingAssets(true); setAssetError(''); setAssetRetry(n => n + 1); }}>Retry</Button>
                    </div>
                  )}
                  {showAssetPicker && !loadingAssets && !assetError && !assets.length && <p className="text-xs text-secondary">No devices are available to assign.</p>}
                  <Field id="ticket-resolution-notes" label="Notes for the requester (optional)">
                    <Textarea
                      rows={3}
                      maxLength={2000}
                      value={resolutionNotes}
                      onChange={(e) => setResolutionNotes(e.target.value)}
                      placeholder="Describe the update or next steps…"
                    />
                  </Field>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-primary">Transfer Ticket</h3>
                    {!transferOnly && (
                      <Button variant="ghost" size="sm" onClick={requestSwitch}>
                        Cancel Transfer
                      </Button>
                    )}
                  </div>
                  <Field id="ticket-transfer-to" label="Transfer to" required>
                    <Select value={targetAdminType} onChange={(e) => setTargetAdminType(e.target.value)}>
                      <option value="" disabled>Select department…</option>
                      {['it', 'hardware', 'hr'].filter((queue) => queue !== ticket.current_admin_type).map((queue) => (
                        <option key={queue} value={queue}>{queueLabel(queue)}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="ticket-transfer-note" label="Reason" required>
                    <Textarea
                      rows={3}
                      maxLength={1000}
                      value={transferNote}
                      onChange={(e) => setTransferNote(e.target.value)}
                      placeholder="Explain why this ticket is being transferred…"
                    />
                  </Field>
                </>
              )}
            </fieldset>
          </form>
        ) : (
          // Employee view of the resolution
          (ticket.resolution_notes || showOwnerActions || ['closed', 'rejected'].includes(ticket.status)) && (
            <div className="space-y-2 border-l-2 border-accent pl-3">
              <h3 className="text-sm font-semibold text-accent">{showOwnerActions ? 'Review your resolution' : TICKET_STATUS_LABELS[ticket.status]}</h3>
              {ticket.resolution_notes ? (
                <p className="text-sm text-primary whitespace-pre-wrap">{ticket.resolution_notes}</p>
              ) : (
                <p className="text-sm text-secondary italic">No notes provided.</p>
              )}
              {showOwnerActions && <p className="text-xs text-secondary">Confirm to close this ticket permanently, or reopen it if you still need help.</p>}
            </div>
          )
        )}

        {!isHandlingAdmin && hasPermission('tickets:update') && ticket.status !== 'closed' && (
          <p className="text-xs text-secondary">
            This ticket is in the {queueLabel(ticket.current_admin_type)} queue; only that team or a Director can update it.
          </p>
        )}

        {/* History */}
        <section aria-labelledby="ticket-timeline-title" className="border-t border-border pt-5">
          <h3 id="ticket-timeline-title" className="text-sm font-semibold text-primary mb-4 flex items-center gap-2">
            <History className="w-4 h-4 text-accent" aria-hidden="true" /> Timeline
          </h3>
          {loadingHistory ? (
            <div className="flex items-center gap-2 text-secondary text-sm">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading timeline…
            </div>
          ) : historyFailed ? (
            <div role="alert" className="flex items-center gap-2 text-sm text-secondary">Couldn’t load the timeline.
              <Button size="sm" variant="secondary" onClick={() => { setHistoryFailed(false); setLoadingHistory(true); setHistoryRetry(n => n + 1); }}>Retry</Button>
            </div>
          ) : !history.length ? <p className="text-sm text-secondary">No activity recorded yet.</p> : (
            <ol className="relative pl-9 space-y-4 before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-raised">
              {history.map(event => (
                <li key={event.id} className="relative">
                  <span className="absolute -left-9 top-0 w-6 h-6 rounded-full flex items-center justify-center bg-secondary" aria-hidden="true">
                    {getEventIcon(event.event_type)}
                  </span>
                  <div className="text-sm min-w-0 pt-0.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 mb-1">
                      <span className="font-semibold text-primary">{historyEventLabel(event)}</span>
                      <span className="text-xs text-secondary shrink-0" title={event.created_at}>
                        {formatDateTime(event.created_at)}
                      </span>
                    </div>
                    {event.event_type === 'transferred' && (
                      <p className="text-secondary text-xs mb-1">
                        From <span className="font-medium">{queueLabel(event.from_admin_type)}</span> → <span className="font-medium">{queueLabel(event.to_admin_type)}</span>
                      </p>
                    )}
                    {event.note && <p className="text-primary mt-1 whitespace-pre-wrap wrap-anywhere">{event.note}</p>}
                    <p className="text-xs text-secondary mt-1">{historyEventActor(event)}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </DraftModal>
  );
};

// A new ticket starts with a clean draft. Background refreshes of the same
// ticket must not reset an editor or expose another ticket's history.
export default function TicketDetailsModal(props) {
  return props.isOpen && props.ticket ? <TicketDetails key={props.ticket.id} {...props} /> : null;
}
