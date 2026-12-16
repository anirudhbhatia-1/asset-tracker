import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardCheck, AlertCircle, Building2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { assetAuditsApi } from '../api/assetAuditsApi';
import PageHeader from '../components/ui/PageHeader';
import SegmentedControl from '../components/ui/SegmentedControl';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import StartAuditModal from '../components/audits/StartAuditModal';
import AuditDetailsModal, { AuditStatusPill } from '../components/audits/AuditDetailsModal';
import { onActivateKey } from '../utils/a11y';
import { formatDateTime } from '../utils/formatters';
import { AUDIT_FILTERS, describeAuditProgress, describeFindings } from '../utils/assetAudits';

/**
 * Asset audits. Deep links: ?audit=<id> opens one, ?employee=<id> lists
 * one person's audit history.
 */
export default function AssetAudits() {
  const { hasPermission } = useAuth();
  const canPerform = hasPermission('asset_audits:perform');
  const [searchParams, setSearchParams] = useSearchParams();
  const employeeFilter = searchParams.get('employee');
  const deepLinkId = searchParams.get('audit');

  const [filter, setFilter] = useState(employeeFilter ? 'all' : 'in_progress');
  const [audits, setAudits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isStartOpen, setIsStartOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const handledDeepLink = useRef(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await assetAuditsApi.getAll({
        status: filter === 'all' ? undefined : filter,
        employeeId: employeeFilter || undefined,
      });
      setAudits(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load audits');
    } finally {
      setLoading(false);
    }
  }, [filter, employeeFilter]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!deepLinkId) {
      handledDeepLink.current = null;
      return;
    }
    if (handledDeepLink.current === deepLinkId) return;
    handledDeepLink.current = deepLinkId;
    setSelected({ id: deepLinkId });
  }, [deepLinkId]);

  const setParam = (key, value) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });

  const closeDetails = useCallback(() => {
    setSelected(null);
    setSearchParams((prev) => {
      if (!prev.has('audit')) return prev;
      const next = new URLSearchParams(prev);
      next.delete('audit');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const filteredName = employeeFilter && audits[0]?.employeeName;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <PageHeader
        icon={ClipboardCheck}
        title="Asset audits"
        subtitle="Check what each employee holds, record findings and remarks, and keep a timeline of who audited what and when."
        actions={canPerform && (
          <Button onClick={() => setIsStartOpen(true)}>
            <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
            Start audit
          </Button>
        )}
      />

      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl label="Filter by status" value={filter} onChange={setFilter} options={AUDIT_FILTERS} />
        {employeeFilter && (
          <div className="flex items-center gap-2 text-sm text-secondary">
            <span>Showing audits of <strong className="text-primary">{filteredName || `employee #${employeeFilter}`}</strong></span>
            <Button size="sm" variant="ghost" onClick={() => setParam('employee', null)}>Show everyone</Button>
          </div>
        )}
      </div>

      {error && (
        <div className="bg-error/10 border border-error/20 text-error rounded-lg p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <p className="text-sm font-medium">{error}</p>
        </div>
      )}

      {!loading && audits.length === 0 && !error ? (
        <EmptyState
          icon={ClipboardCheck}
          title={filter === 'in_progress' ? 'No audits in progress' : 'No audits found'}
          description={filter === 'in_progress'
            ? 'Start an audit to check what an employee holds.'
            : 'Nothing matches this filter.'}
          actionText={canPerform ? 'Start audit' : undefined}
          onAction={canPerform ? () => setIsStartOpen(true) : undefined}
        />
      ) : (
        <div className="bg-surface border border-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto pb-1">
            <table aria-label="Asset audits" className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-base border-b border-border text-secondary">
                <tr>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Employee</th>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Items</th>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Audited by</th>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">When</th>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading && audits.length === 0 ? (
                  [1, 2, 3].map((i) => (
                    <tr key={i} className="animate-pulse">
                      {['w-32', 'w-24', 'w-24', 'w-28', 'w-16'].map((width, j) => (
                        <td key={j} className="px-6 py-4"><div className={`h-4 bg-raised rounded ${width}`} /></td>
                      ))}
                    </tr>
                  ))
                ) : audits.map((audit) => {
                  const findings = describeFindings(audit.counts);
                  return (
                    <tr
                      key={audit.id}
                      onClick={() => setSelected(audit)}
                      tabIndex={0}
                      onKeyDown={onActivateKey(() => setSelected(audit))}
                      className="hover:bg-raised/30 transition-colors cursor-pointer group"
                    >
                      <td className="px-6 py-4">
                        <div className="font-medium text-primary group-hover:text-accent">
                          {audit.employeeName}
                          {audit.employeeDeleted && <span className="ml-2 text-xs font-normal text-secondary">(removed)</span>}
                        </div>
                        {audit.employeeDepartment && (
                          <div className="flex items-center gap-1.5 text-xs text-secondary mt-0.5">
                            <Building2 className="w-3 h-3" aria-hidden="true" />
                            {audit.employeeDepartment}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-primary">{describeAuditProgress(audit.counts)}</div>
                        {findings && (
                          <div className={`text-xs mt-0.5 ${audit.counts.missing ? 'text-danger' : audit.counts.damaged ? 'text-warning' : 'text-secondary'}`}>
                            {findings}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-primary">{audit.completedByName || audit.startedByName || '—'}</div>
                        {audit.completedByName && audit.startedByName && audit.completedByName !== audit.startedByName && (
                          <div className="text-xs text-secondary">started by {audit.startedByName}</div>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-primary">{formatDateTime(audit.completedAt || audit.startedAt)}</div>
                        <div className="text-xs text-secondary">{audit.completedAt ? 'completed' : 'started'}</div>
                      </td>
                      <td className="px-6 py-4"><AuditStatusPill status={audit.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <StartAuditModal
        isOpen={isStartOpen}
        onClose={() => setIsStartOpen(false)}
        onStarted={(audit) => { load(); setSelected(audit); }}
        onOpenExisting={(id) => setSelected({ id })}
      />

      <AuditDetailsModal
        key={selected?.id ?? 'closed'}
        isOpen={!!selected}
        audit={selected}
        onClose={closeDetails}
        onChanged={load}
      />
    </div>
  );
}
