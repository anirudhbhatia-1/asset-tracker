import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardCheck, AlertCircle, BarChart3, FileText, Search, ChevronRight, Printer, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { assetAuditsApi } from '../api/assetAuditsApi';
import PageHeader from '../components/ui/PageHeader';
import SegmentedControl, { SegmentPanel } from '../components/ui/SegmentedControl';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import AuditProgress from '../components/audits/AuditProgress';
import AuditReports from '../components/audits/AuditReports';
import LabelPrinting from '../components/audits/LabelPrinting';
import StartAuditModal from '../components/audits/StartAuditModal';
import AuditDetailsModal, { AuditStatusPill } from '../components/audits/AuditDetailsModal';
import { getInitials } from '../utils/initials';
import { controlClass } from '../components/ui/fieldStyles';
import { formatDateTime } from '../utils/formatters';
import { AUDIT_FILTERS, AUDIT_REPORTS, describeAuditProgress, describeFindings } from '../utils/assetAudits';

const VIEWS = [
  { value: 'audits', label: 'Audits', icon: ClipboardCheck },
  { value: 'progress', label: 'Progress', icon: BarChart3 },
  { value: 'labels', label: 'Print labels', icon: Printer },
  { value: 'reports', label: 'Reports', icon: FileText },
];

/**
 * Asset audits. Deep links: ?audit=<id> opens one, ?employee=<id> lists
 * one person's audit history, ?view=progress|labels|reports (&report=…).
 */
export default function AssetAudits() {
  const { hasPermission } = useAuth();
  const canPerform = hasPermission('asset_audits:perform');
  const [searchParams, setSearchParams] = useSearchParams();
  const employeeFilter = searchParams.get('employee');
  const deepLinkId = /^[1-9][0-9]*$/.test(searchParams.get('audit')) ? searchParams.get('audit') : null;
  const view = VIEWS.some(option => option.value === searchParams.get('view')) ? searchParams.get('view') : 'audits';
  const reportType = AUDIT_REPORTS.some(option => option.value === searchParams.get('report')) ? searchParams.get('report') : 'employees';

  const filter = AUDIT_FILTERS.find(option => option.value === searchParams.get('status'))?.value
    ?? (employeeFilter ? 'all' : 'in_progress');
  const setFilter = value => setParam('status', value);
  const [loaded, setLoaded] = useState(null);
  const [isStartOpen, setIsStartOpen] = useState(false);
  // From a Progress row: skips choosing who.
  const [startFor, setStartFor] = useState(null);
  const [search, setSearch] = useState('');
  const [batch, setBatch] = useState(() => new Map());
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision(n => n + 1);

  const key = JSON.stringify([filter, employeeFilter, revision]);
  const loading = loaded?.key !== key;
  const audits = loading ? [] : loaded.rows;
  const error = !loading && loaded.error;

  useEffect(() => {
    if (view !== 'audits') return;
    const controller = new AbortController();
    assetAuditsApi.getAll({
      status: filter === 'all' ? undefined : filter,
      employeeId: employeeFilter || undefined,
    }, controller.signal).then(rows => {
      if (!controller.signal.aborted) setLoaded({ key, rows });
    }).catch(err => {
      if (!controller.signal.aborted) setLoaded({ key, rows: [], error: err.response?.data?.message || 'Could not load audits' });
    });
    return () => controller.abort();
  }, [view, key, filter, employeeFilter]);

  const openStarted = (id, employeeId) => {
    setSearch('');
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (employeeFilter !== String(employeeId)) next.delete('employee');
      next.set('status', 'in_progress');
      next.set('audit', id);
      return next;
    }, { replace: true });
    reload();
  };

  const setParam = (key, value) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });

  const showView = (next, report, from) => setSearchParams((prev) => {
    const params = new URLSearchParams(prev);
    if (next === 'audits') params.delete('view'); else params.set('view', next);
    if (report) params.set('report', report);
    if (next !== 'reports') { params.delete('report'); params.delete('from'); }
    if (from) params.set('from', from);
    return params;
  }, { replace: true });

  const closeDetails = useCallback(() => {
    // Opening the checklist can sync new assignments even without a manual save.
    setRevision(n => n + 1);
    setSearchParams((prev) => {
      if (!prev.has('audit')) return prev;
      const next = new URLSearchParams(prev);
      next.delete('audit');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const term = search.trim().toLowerCase();
  const matches = audits.filter(audit => [audit.employeeName, audit.employeeEmail, audit.employeeDepartment,
    audit.startedByName, audit.completedByName].join(' ').toLowerCase().includes(term));
  const filteredName = employeeFilter && audits[0]?.employeeName;

  return (
    <div aria-hidden={isStartOpen || Boolean(deepLinkId)} inert={isStartOpen || Boolean(deepLinkId)} className="max-w-7xl mx-auto space-y-4">
      <PageHeader
        icon={ClipboardCheck}
        title="Asset audits"
        className="max-sm:[&>div:first-child]:basis-auto max-sm:[&_h1_svg]:hidden max-sm:[&_h1]:text-xl max-sm:gap-1"
        actions={canPerform && (
          <Button onClick={() => setIsStartOpen(true)}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            Start audit
          </Button>
        )}
      />
      <SegmentedControl className="max-sm:grid! max-sm:grid-cols-[1fr_1.1fr_1.3fr_1fr] max-sm:w-full max-sm:[&_svg]:hidden max-sm:[&_button]:px-0! max-sm:[&_button]:text-xs! max-sm:[&_button]:whitespace-nowrap" panelId="audit-view" label="Audit sections" value={view} options={VIEWS} onChange={value => showView(value)} />

      <SegmentPanel id="audit-view" value={view} className="space-y-4">
        {view === 'progress' && (
          <AuditProgress revision={revision} canPerform={canPerform}
            onOpenAudit={id => setParam('audit', id)}
            onStartAudit={person => { setStartFor({ id: person.employeeId }); setIsStartOpen(true); }}
            onOpenReport={(type, from) => showView('reports', type, from)} />
        )}
        {view === 'labels' && <LabelPrinting batch={batch} setBatch={setBatch} key={revision} canConfirm={canPerform} />}
        {view === 'reports' && (
          <AuditReports revision={revision} from={searchParams.get('from') || ''} onFromChange={date => setParam('from', date)} type={reportType} onTypeChange={type => showView('reports', type)} onOpenAudit={id => setParam('audit', id)} />
        )}

        {view === 'audits' && <>
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl label="Filter by status" value={filter} options={AUDIT_FILTERS}
            size="sm" className="max-sm:hidden!" onChange={setFilter} />
          <select aria-label="Filter by status" className={`${controlClass()} sm:hidden! bg-surface! h-11`} value={filter} onChange={e => setFilter(e.target.value)}>
            {AUDIT_FILTERS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <div className="relative flex-1 min-w-48">
            <Search aria-hidden="true" className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" />
            <input type="search" value={search} aria-label="Search audits" placeholder="Employee, team or auditor"
              className={`${controlClass()} pl-9! bg-surface! h-11`} onChange={e => setSearch(e.target.value)} />
          </div>
        </div>
        {employeeFilter && (
          <div className="flex items-center flex-wrap gap-2 text-sm text-secondary">
            <span>Audits for <strong className="text-primary wrap-anywhere">{filteredName || `employee #${employeeFilter}`}</strong></span>
            <Button size="sm" variant="ghost" onClick={() => { setParam('employee', null); }}>Show everyone</Button>
          </div>
        )}
        {loading ? (
          <div role="status" className="space-y-2 text-sm text-secondary">Loading audits…
            {[1, 2, 3].map(i => <div key={i} className="h-16 rounded-xl bg-raised animate-pulse" />)}
          </div>
        ) : error ? (
          <div role="alert" className="bg-error/10 text-error rounded-lg p-4 flex flex-wrap items-center gap-3">
            <AlertCircle className="size-5 shrink-0" aria-hidden="true" />
            <p className="text-sm font-medium">{error}</p>
            <Button variant="secondary" onClick={reload}>Retry</Button>
          </div>
        ) : !matches.length ? (
          <EmptyState icon={ClipboardCheck}
            title={term ? 'No matching audits' : filter === 'in_progress' ? 'No audits in progress' : 'No audits found'}
            description={term ? 'Try a different employee, department or auditor.' : 'No audits match this view.'}
            actionText={term ? 'Clear search' : filter !== 'all' ? 'View all audits' : undefined}
            onAction={() => term ? setSearch('') : setFilter('all')} />
        ) : (
          <>
          <p role="status" className="text-xs text-secondary">{matches.length} {matches.length === 1 ? 'audit' : 'audits'}</p>
          <ul aria-label="Asset audits" className="divide-y divide-border rounded-2xl bg-surface border border-border shadow-sm overflow-hidden">
            {matches.map(audit => {
              const { counts } = audit;
              const findings = describeFindings(counts);
              const cancelled = audit.status === 'cancelled';
              return (
                <li key={audit.id}>
                  <button type="button" onClick={() => setParam('audit', audit.id)}
                    className="group w-full cursor-pointer text-left flex items-center gap-3 p-4 sm:p-5 hover:bg-raised focus-visible:-outline-offset-2">
                    <span aria-hidden="true" className="hidden sm:grid place-items-center shrink-0 size-10 bg-accent/10 text-accent rounded-full font-semibold text-sm">
                      {getInitials(audit.employeeName)}
                    </span>
                    <span className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 lg:grid-cols-[1.3fr_1fr_1fr_7rem] text-sm">
                      <span className="min-w-0 wrap-anywhere">
                        <span className="block font-semibold group-hover:text-accent">{audit.employeeName}{audit.employeeDeleted && ' (removed)'}</span>
                        <span className="block text-secondary text-xs mt-1">{audit.employeeDepartment}</span>
                        {audit.employeeEmail && <span className="block text-secondary text-xs mt-0.5">{audit.employeeEmail}</span>}
                      </span>
                      <span className="justify-self-end max-sm:self-start lg:order-last"><AuditStatusPill status={audit.status} /></span>
                      <span className="max-lg:col-span-2 text-xs tabular-nums">
                        <span className="font-medium">{describeAuditProgress(counts)}</span>
                        {counts.total > 0 && !cancelled && (
                          <span className="block mt-1.5 h-1.5 bg-border rounded-full overflow-hidden">
                            <span className={`block h-full ${counts.missing || counts.damaged ? 'bg-warning' : counts.pending ? 'bg-accent' : 'bg-success'}`}
                              style={{ width: `${100 * (counts.total - counts.pending) / counts.total}%` }} />
                          </span>
                        )}
                        {findings && <span className="block mt-1 text-secondary">{findings}</span>}
                      </span>
                      <span className="max-lg:col-span-2 text-xs text-secondary wrap-anywhere">
                        <span className="block">{audit.completedAt ? 'Completed' : 'Started'} by {audit.completedByName || audit.startedByName || 'Unknown'} </span>
                        <span className="block mt-1">{formatDateTime(audit.completedAt || audit.startedAt)}</span>
                      </span>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-secondary group-hover:text-accent" />
                  </button>
                </li>
              );
            })}
          </ul>
          </>
        )}
        </>}
      </SegmentPanel>

      <StartAuditModal
        isOpen={isStartOpen}
        preselectedEmployee={startFor}
        onClose={() => { setIsStartOpen(false); setStartFor(null); }}
        onStarted={audit => openStarted(audit.id, audit.employeeId)}
        onOpenExisting={openStarted}
      />

      <AuditDetailsModal
        key={deepLinkId ?? 'closed'}
        isOpen={!!deepLinkId}
        audit={deepLinkId ? { id: deepLinkId } : null}
        onClose={closeDetails}
        onChanged={reload}
      />
    </div>
  );
}
