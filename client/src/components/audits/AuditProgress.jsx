import React, { useEffect, useState } from 'react';
import { ArrowUpRight, AlertCircle, CheckCircle2, ClipboardCheck, Clock, Package, SearchX, Search, Wrench } from 'lucide-react';
import { assetAuditsApi } from '../../api/assetAuditsApi';
import { useAuth } from '../../context/AuthContext';
import { createPeopleMatcher } from '../../utils/peopleSearch';
import { EMPLOYEE_AUDIT_STATUS, AUDIT_PERIODS, periodStart } from '../../utils/assetAudits';
import { formatDateTime } from '../../utils/formatters';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Pill from '../ui/Pill';
import { controlClass } from '../ui/fieldStyles';

const COUNTS = [['total', 'Total'], ['verified', 'Verified'], ['missing', 'Missing'], ['damaged', 'Damaged'], ['pending', 'Pending']];

/** Company-wide audit totals, and where each employee's items stand. */
export default function AuditProgress({ revision, canPerform, onOpenAudit, onStartAudit, onOpenReport }) {
  const { user } = useAuth();
  const [period, setPeriod] = useState('all');
  const [loaded, setLoaded] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');

  const key = JSON.stringify([period, revision, attempt]);
  const data = loaded?.key === key ? loaded.data : null;
  const error = loaded?.key === key && loaded.error;

  useEffect(() => {
    const controller = new AbortController();
    assetAuditsApi.overview(periodStart(period), controller.signal).then(fresh => {
      if (controller.signal.aborted) return;
      setLoaded({ key, data: fresh });
    }).catch(() => { if (!controller.signal.aborted) setLoaded({ key, error: true }); });
    return () => controller.abort();
  }, [period, key]);

  if (error) {
    return (
      <div role="alert" className="bg-error/10 text-error rounded-lg p-4 flex flex-wrap items-center gap-3 text-sm">
        <AlertCircle className="size-5 shrink-0" aria-hidden="true" />Could not load audit progress.
        <Button variant="secondary" onClick={() => { setAttempt(n => n + 1); }}>Retry</Button>
      </div>
    );
  }
  if (!data) {
    return <div role="status" className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-sm text-secondary"><span className="sr-only">Loading audit progress…</span>
      {[1, 2, 3, 4, 5].map(i => <div key={i} className="h-28 rounded-2xl bg-raised animate-pulse" />)}</div>;
  }

  const { counts, completion, employees, employeesCompleted, employeeCount } = data;
  const matches = createPeopleMatcher(query);
  const visible = employees.filter(p => (status === 'all' || p.status === status) && matches(p.name, p.email, p.department));

  return (
    <div className="space-y-5">
      <section aria-label="Audit dashboard" className="rounded-2xl border border-border bg-surface shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-lg tracking-tight text-primary">Audit completion: {completion ?? 0}%</h2>
              <p className="text-secondary text-sm">{employeesCompleted} of {employeeCount} employees fully audited</p>
            </div>
            <select aria-label="Audit period" className={`${controlClass()} sm:w-auto! bg-surface! h-11`} value={period} onChange={e => setPeriod(e.target.value)}>
              {AUDIT_PERIODS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div role="progressbar" aria-label="Audit completion" aria-valuenow={completion ?? 0} aria-valuemin={0} aria-valuemax={100}
            className="mt-3 h-2.5 rounded-full bg-border overflow-hidden flex">
            {[['verified', 'bg-success'], ['damaged', 'bg-warning'], ['missing', 'bg-danger']].map(([key, color]) => (
              <span key={key} className={color} style={{ width: `${counts.total ? (100 * counts[key]) / counts.total : 0}%` }} />
            ))}
          </div>
          <p className="mt-2 text-xs text-secondary">Latest audit per employee · Assigned devices and bulk lines only</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-px border-t border-border bg-border">
          {[
            ['total', 'Total assets', Package, 'text-accent'],
            ['verified', 'Verified', CheckCircle2, 'text-success'],
            ['missing', 'Missing', SearchX, 'text-danger'],
            ['damaged', 'Damaged', Wrench, 'text-warning'],
            ['pending', 'Pending', Clock, 'text-secondary'],
          ].map(([field, label, Icon, tone]) => {
            const interactive = field === 'missing' || field === 'damaged';
            const Tile = interactive ? 'button' : 'div';
            return (
              <Tile key={field} onClick={interactive ? () => onOpenReport(field, periodStart(period)) : undefined}
                className={`bg-surface p-3 lg:px-5 text-left ${field === 'total' ? 'max-sm:col-span-2 max-sm:flex max-sm:items-center max-sm:justify-between' : ''} ${interactive ? 'cursor-pointer hover:bg-raised focus-visible:-outline-offset-4 transition-colors' : ''}`}>
                <span className="flex gap-1.5 items-center text-xs text-secondary font-medium">
                  <Icon className={`size-4 ${tone}`} aria-hidden="true" />{label}
                  {interactive && <ArrowUpRight className="ml-auto size-4 text-accent" aria-hidden="true" />}
                </span>
                <span className="block text-xl font-semibold tabular-nums">{counts[field]}</span>
                {interactive && <span className="sr-only">Open report</span>}
              </Tile>
            );
          })}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-48">
          <Search aria-hidden="true" className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" />
          <input type="search" value={query} aria-label="Search employees" placeholder="Name, email or department"
            className={`${controlClass()} pl-9! bg-surface! h-11`} onChange={e => setQuery(e.target.value)} />
        </div>
        <select aria-label="Audit status" className={`${controlClass()} sm:w-auto! bg-surface! h-11`} value={status} onChange={e => setStatus(e.target.value)}>
          <option value="all">Every status</option>
          {Object.entries(EMPLOYEE_AUDIT_STATUS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      <div className="flex justify-between items-center text-xs text-secondary">
        <span role="status">{visible.length} of {employees.length} employees</span>
        {(query || status !== 'all') && <Button size="sm" variant="ghost" onClick={() => { setQuery(''); setStatus('all'); }}>Clear filters</Button>}
      </div>
      {!visible.length ? (
        <EmptyState icon={ClipboardCheck} title="No matching employees"
          description={employees.length ? 'Try a different search or status.' : 'Nobody holds any assets yet.'} />
      ) : (
        <ul aria-label="Employee audit status" className="divide-y divide-border rounded-2xl bg-surface border border-border shadow-sm overflow-hidden">
          {visible.map(person => {
            const meta = EMPLOYEE_AUDIT_STATUS[person.status];
            const isSelf = String(person.employeeId) === String(user?.id);
            return (
              <li key={person.employeeId} className="p-4 sm:p-5 grid gap-3 xl:grid-cols-[1.4fr_1.6fr_auto] xl:items-center text-sm">
                <div className="min-w-0 wrap-anywhere">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-primary">{person.name}</span>
                    <Pill tone={meta.tone}>{meta.label}</Pill>
                  </span>
                  <span className="block text-xs text-secondary mt-1">{[person.email, person.department].filter(Boolean).join(' · ')}</span>
                  {person.completedAt && (
                    <span className="block text-xs text-secondary mt-0.5">Last audit {formatDateTime(person.completedAt)}{person.auditorName && ` by ${person.auditorName}`}</span>
                  )}
                </div>
                <dl className="grid grid-cols-[.65fr_1fr_1fr_1.2fr_1fr] gap-1 text-center tabular-nums">
                  {COUNTS.map(([key, label]) => (
                    <div key={key} className="min-w-0">
                      <dt className="text-[11px] text-secondary">{label}</dt>
                      <dd className={`font-semibold ${person.counts[key] && key === 'missing' ? 'text-danger' : person.counts[key] && key === 'damaged' ? 'text-warning' : 'text-primary'}`}>
                        {person.counts[key]}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-wrap gap-2 xl:justify-end xl:w-56">
                  {person.auditId && (
                    <Button size="sm" variant="secondary" onClick={() => onOpenAudit(person.auditId)}>
                      {canPerform && !isSelf && person.status === 'in_progress' ? 'Continue' : 'View audit'}
                    </Button>
                  )}
                  {canPerform && !isSelf && person.status !== 'in_progress' && (
                    <Button size="sm" variant={person.status === 'completed' ? 'ghost' : 'primary'} onClick={() => onStartAudit(person)}
                      aria-label={`${person.auditId ? 'Audit again' : 'Start audit'} for ${person.name}`}>
                      {person.auditId ? 'Audit again' : 'Start audit'}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
