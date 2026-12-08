import React, { useEffect, useId, useMemo, useState } from 'react';
import { Search, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { getEmployees } from '../../api/employeesApi';
import { assetAuditsApi, getExistingAuditId } from '../../api/assetAuditsApi';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Field, { Select, Textarea } from '../ui/Field';
import { controlClass } from '../ui/fieldStyles';

/**
 * Starts an audit of everything an employee holds. `preselectedEmployee`
 * fixes the employee (Employees page). `onStarted(audit)` runs on success;
 * when the employee already has an audit in progress, `onOpenExisting(id)`
 * lets the parent open that one instead.
 */
export default function StartAuditModal({ isOpen, onClose, onStarted, onOpenExisting, preselectedEmployee = null }) {
  const { user } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [search, setSearch] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [existingId, setExistingId] = useState(null);
  const idPrefix = useId();
  const preselectedId = preselectedEmployee?.id;

  useEffect(() => {
    if (!isOpen) {
      setSearch('');
      setEmployeeId('');
      setNote('');
      setExistingId(null);
      setLoadError(null);
      return undefined;
    }
    setEmployeeId(preselectedId ? String(preselectedId) : '');
    if (preselectedId) return undefined;

    let cancelled = false;
    setLoadingEmployees(true);
    getEmployees()
      .then((res) => {
        if (cancelled) return;
        const list = res.data?.data || (Array.isArray(res.data) ? res.data : []);
        setEmployees(Array.isArray(list) ? list : []);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.response?.data?.message || 'Could not load employees');
      })
      .finally(() => {
        if (!cancelled) setLoadingEmployees(false);
      });
    return () => { cancelled = true; };
  }, [isOpen, preselectedId]);

  // Not yourself, not people already removed from the directory.
  const candidates = useMemo(() => employees
    .filter((emp) => !emp.deletedAt && String(emp.id) !== String(user?.id))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))), [employees, user?.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((emp) => [emp.name, emp.email, emp.department]
      .some((value) => value && String(value).toLowerCase().includes(q)));
  }, [candidates, search]);
  const selected = candidates.find((emp) => String(emp.id) === employeeId);
  const options = selected && !filtered.includes(selected) ? [selected, ...filtered] : filtered;

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!employeeId) return;
    setSubmitting(true);
    setExistingId(null);
    try {
      const audit = await assetAuditsApi.start({ employeeId: Number(employeeId), note: note.trim() || undefined });
      toast.success('Audit started');
      onClose();
      onStarted?.(audit);
    } catch (err) {
      const id = getExistingAuditId(err);
      if (id) setExistingId(id);
      else toast.error(err.response?.data?.message || 'Could not start the audit');
    } finally {
      setSubmitting(false);
    }
  };

  const field = (name) => `${idPrefix}-${name}`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={submitting ? () => {} : onClose}
      title="Start asset audit"
      maxWidth="max-w-xl"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" form="audit-start-form" loading={submitting} disabled={!employeeId}>
            Start audit
          </Button>
        </>
      )}
    >
      <form id="audit-start-form" onSubmit={handleSubmit} className="space-y-5">
        {preselectedEmployee ? (
          <div className="space-y-1">
            <span className="text-sm font-medium text-primary">Employee</span>
            <div className="px-3 py-2 bg-base border border-border rounded-lg">
              <div className="text-sm font-medium text-primary">{preselectedEmployee.name}</div>
              <div className="text-xs text-secondary">
                {preselectedEmployee.email}{preselectedEmployee.department ? ` · ${preselectedEmployee.department}` : ''}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <label htmlFor={field('employee')} className="block text-sm font-medium text-primary">
              Employee <span className="text-error" aria-hidden="true">*</span>
            </label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search employees"
                placeholder="Search by name, email or department…"
                className={`${controlClass()} pl-9`}
              />
            </div>
            <Select
              id={field('employee')}
              required
              value={employeeId}
              onChange={(e) => { setEmployeeId(e.target.value); setExistingId(null); }}
              disabled={loadingEmployees}
            >
              <option value="">
                {loadingEmployees ? 'Loading employees…' : (options.length ? 'Select an employee…' : 'No matching employees')}
              </option>
              {options.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.email}){emp.department ? ` · ${emp.department}` : ''}
                </option>
              ))}
            </Select>
            {loadError && <p role="alert" className="text-xs text-error">{loadError}</p>}
          </div>
        )}

        <Field
          id={field('note')}
          label="Note"
          hint="Optional, e.g. “Quarterly audit” or “Before laptop refresh”. Shown on the timeline."
        >
          <Textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>

        <p className="text-xs text-secondary">
          The checklist is everything the employee holds right now: assigned assets and bulk items.
          An audit only records what you find; it does not change any asset.
        </p>

        {existingId && (
          <div role="alert" className="flex flex-col sm:flex-row sm:items-center gap-3 bg-warning/10 border border-warning/20 text-warning rounded-lg p-3 text-sm">
            <div className="flex items-start gap-2 flex-1">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>This employee already has an audit in progress.</span>
            </div>
            {onOpenExisting && (
              <Button variant="secondary" size="sm" onClick={() => { onClose(); onOpenExisting(existingId); }}>
                Open it
              </Button>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
