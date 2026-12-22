import React, { useState, useEffect, useId, useMemo, useRef } from 'react';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getEmployees } from '../../api/employeesApi';
import { getExistingOffboardingId } from '../../hooks/useOffboarding';
import { todayLocalISO } from '../../utils/dates';
import { OFFBOARDING_REASONS, getOffboardableEmployees } from '../../utils/offboarding';
import DraftModal from '../ui/DraftModal';
import Button from '../ui/Button';
import Field, { Input, Select, Textarea } from '../ui/Field';
import EmployeePicker, { Identity } from '../hr/EmployeePicker';

/**
 * Starts an exit for an employee. `onSubmit` is the hook's createRequest
 * (it shows the toasts). `preselectedEmployee` fixes the employee (Employees
 * page). On success `onCreated(request)` runs; when the employee already has
 * an open exit, `onOpenExisting(requestId)` lets the parent open that one.
 */
export default function StartOffboardingModal({ isOpen, ...props }) {
  // A closed dialog must not retain a previous employee's details or load errors.
  return isOpen ? <StartOffboarding key={props.preselectedEmployee?.id ?? 'directory'} {...props} /> : null;
}

function StartOffboarding({ onClose, onSubmit, onCreated, onOpenExisting, preselectedEmployee }) {
  const { user } = useAuth();
  const [retry, setRetry] = useState(0);
  const [employees, setEmployees] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const [search, setSearch] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [lastWorkingDate, setLastWorkingDate] = useState(todayLocalISO);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [revokeAccess, setRevokeAccess] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [existingId, setExistingId] = useState(null);
  const summary = useRef(null);
  const preselectedId = preselectedEmployee?.id;

  useEffect(() => {
    if (preselectedId) return;
    let cancelled = false;
    getEmployees()
      .then(res => {
        if (cancelled) return;
        const list = res.data?.data ?? res.data;
        if (!Array.isArray(list)) throw new Error('Invalid employee list');
        setEmployees(list);
      })
      .catch(err => {
        if (!cancelled) setLoadError(err.response?.data?.message || 'Could not load employees');
      });
    return () => { cancelled = true; };
  }, [preselectedId, retry]);

  const actorIsDirector = Boolean(user?.isDirector || user?.role === 'director');
  const candidates = useMemo(
    () => getOffboardableEmployees(employees, user?.id, { actorIsDirector })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [employees, user?.id, actorIsDirector]
  );

  const selectedEmployee = preselectedEmployee || candidates.find(emp => emp.id === employeeId);
  const idPrefix = useId();
  useEffect(() => {
    if (employeeId) summary.current?.focus();
  }, [employeeId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || existingId || !selectedEmployee || !lastWorkingDate) return;
    setSubmitting(true);
    try {
      const created = await onSubmit({
        employeeId: Number(selectedEmployee.id),
        lastWorkingDate,
        reason: reason || undefined,
        notes: notes.trim() || undefined,
        revokeAccess,
      });
      onClose();
      if (created && onCreated) onCreated(created);
    } catch (err) {
      const requestId = getExistingOffboardingId(err);
      if (requestId) setExistingId(requestId);
      // Other errors were shown as a toast by the hook.
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenExisting = () => {
    onClose();
    onOpenExisting(existingId);
  };

  const field = (name) => `${idPrefix}-${name}`;

  return (
    <DraftModal
      isOpen
      // Can't be closed while the request is being sent.
      busy={submitting}
      // Once an open exit turns up, this draft can't be sent any more.
      dirty={!existingId && Boolean(reason || notes.trim())}
      onClose={onClose}
      title="Start Offboarding"
      maxWidth="max-w-xl"
      footer={requestClose => selectedEmployee && (
        <>
          <Button variant="ghost" onClick={requestClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={field('start')}
            loading={submitting}
            disabled={!lastWorkingDate || Boolean(existingId)}
          >
            Start Offboarding
          </Button>
        </>
      )}
    >
      {!selectedEmployee ? (
        <div className="space-y-3">
          {!employees && !loadError ? <p role="status" className="text-sm text-secondary">Loading employees…</p> : loadError ? (
            <div role="alert" className="space-y-3">
              <p className="text-sm text-error">{loadError}</p>
              <Button variant="secondary" onClick={() => { setLoadError(null); setRetry(n => n + 1); }}>Try again</Button>
            </div>
          ) : (
            <EmployeePicker people={candidates} query={search} setQuery={setSearch}
              choose={setEmployeeId} emptyHint="Only other active employees can be selected." />
          )}
          <p className="text-xs text-secondary">Employees with an exit in progress are excluded.</p>
        </div>
      ) : (
        <form id={field('start')} onSubmit={handleSubmit} className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 bg-accent/5 rounded-xl border border-border p-3">
            <div ref={summary} tabIndex={-1} className="min-w-0 flex-1 outline-none"><Identity person={selectedEmployee} /></div>
            {!preselectedId && (
              <Button size="sm" variant="ghost" disabled={submitting} onClick={() => {
                setEmployeeId('');
                setExistingId(null);
                setNotes('');
                setReason('');
                setLastWorkingDate(todayLocalISO());
                setRevokeAccess(true);
              }}>Change</Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field id={field('date')} label="Last working day" required>
              <Input
                type="date"
                value={lastWorkingDate}
                onChange={(e) => setLastWorkingDate(e.target.value)}
              />
            </Field>
            <Field id={field('reason')} label="Reason">
              <Select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              >
                <option value="">Not specified</option>
                {OFFBOARDING_REASONS.map(r => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </Select>
            </Field>
          </div>

          <Field id={field('notes')} label="Notes">
            <Textarea
              rows={3}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Handover details, collection arrangements…"
            />
          </Field>

          {selectedEmployee.hasLogin !== false && (
            <div className="flex items-start gap-3">
              <input
                id={field('revoke')}
                type="checkbox"
                checked={revokeAccess}
                onChange={(e) => setRevokeAccess(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded text-accent border-border focus:ring-accent cursor-pointer"
              />
              <label htmlFor={field('revoke')} className="text-sm text-primary cursor-pointer">
                Revoke login access when completed
                <span className="block text-xs text-secondary mt-0.5">They keep signing in until the offboarding is completed.</span>
              </label>
            </div>
          )}

          {existingId && (
            <div role="alert" className="flex flex-col sm:flex-row sm:items-center gap-3 bg-warning/10 border border-warning/20 text-warning rounded-lg p-3 text-sm">
              <div className="flex items-start gap-2 flex-1">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>This employee already has an offboarding in progress.</span>
              </div>
              {onOpenExisting && (
                <Button variant="secondary" size="sm" onClick={handleOpenExisting}>
                  Open existing
                </Button>
              )}
            </div>
          )}
        </form>
      )}
    </DraftModal>
  );
}
