import AssignedAssets from '../components/dashboard/AssignedAssets';
import { DashboardRefresh, LoadError, PanelHeading } from '../components/dashboard/DashboardTools';
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/ui/PageHeader';
import { useOnboarding, useHrMetrics } from '../hooks/useOnboarding';
import AttentionPanel from '../components/dashboard/AttentionPanel';
import { Laptop, Users, Plus, CalendarCheck, Clock3, ArrowUpRight, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import CreateOnboardingModal from '../components/forms/CreateOnboardingModal';
import EditOnboardingModal from '../components/forms/EditOnboardingModal';
import OnboardingDetailsModal from '../components/hr/OnboardingDetailsModal';
import { parseDateValue } from '../utils/dates';
import { formatDate } from '../utils/formatters';
import SegmentedControl from '../components/ui/SegmentedControl';
import OnboardingStatusBadge from '../components/hr/OnboardingStatusBadge';
import Card, { CardBody } from '../components/ui/Card';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';

// `embedded` hides the page title when rendered inside another dashboard (Director view).
export default function HrDashboard({ embedded = false }) {
  const { user, hasPermission } = useAuth();
  const canCreateOnboarding = hasPermission('onboarding:create');
  const canUpdateOnboarding = hasPermission('onboarding:update');
  const canRead = hasPermission('onboarding:read');
  const metrics = useHrMetrics(canRead);
  const { requests, error: requestsError, loading: requestsLoading, fetchRequests, createRequest, updateStatus, updateRequestDetails, fulfillItem, getRequestDetails } = useOnboarding();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [requestToEdit, setRequestToEdit] = useState(null);
  const [filter, setFilter] = useState('All');
  const [mine, setMine] = useState(false);

  useEffect(() => {
    if (canRead) fetchRequests();
  }, [fetchRequests, canRead]);

  const recentRequests = requests
    .filter(req => !mine || (user?.id != null && String(req.requested_by) === String(user.id)))
    .filter(req => {
      if (filter === 'Active') return ['pending', 'in_progress', 'arranged'].includes(req.status);
      if (filter === 'Completed') return req.status === 'completed';
      return true;
    })
    .sort((a, b) => {
      const done = row => ['completed', 'cancelled'].includes(row.status);
      if (done(a) !== done(b)) return done(a) ? 1 : -1;
      const byDate = parseDateValue(a.joining_date) - parseDateValue(b.joining_date);
      return done(a) ? -byDate : byDate;
    });

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {!embedded && (
        <PageHeader title={`Welcome, ${user?.name || 'HR Partner'}`} actions={<DashboardRefresh />} />
      )}
      {!embedded && <AttentionPanel />}

      {canRead && (
        <Card aria-label="Company totals">
          {metrics.error ? <LoadError subject="company totals" retry={metrics.refetch} /> : metrics.loading ? (
            <div aria-busy="true" className="h-28 bg-raised rounded-xl animate-pulse" />
          ) : (
            <dl className="grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border py-2 sm:py-5 px-4 sm:px-0">
              {[
                ['Pending Onboardings', metrics.data?.pending_onboardings, Clock3, 'bg-warning/10 text-warning'],
                ['Arranged this month', metrics.data?.arranged_this_month, CalendarCheck, 'bg-success/10 text-success'],
                ['Assets allocated', metrics.data?.assets_allocated, Laptop, 'bg-accent/10 text-accent'],
              ].map(([label, count, Icon, tone]) => (
                <div key={label} className="flex items-center justify-between sm:flex-col sm:items-start gap-2 py-2 sm:py-0 sm:px-5">
                  <dt className="flex items-center gap-2.5 text-sm font-medium text-secondary">
                    <Icon className={`size-8 shrink-0 rounded-lg p-1.5 ${tone}`} aria-hidden="true" />
                    {label}
                  </dt>
                  <dd className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums sm:pl-10">{count == null ? '—' : Number(count).toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      )}

      <div className={`grid items-start gap-4 ${canRead ? 'lg:grid-cols-[minmax(0,1.5fr)_minmax(19rem,1fr)]' : ''}`}>
        {canRead && (
          <Card aria-labelledby="my-onboarding-requests-title">
            <PanelHeading id="my-onboarding-requests-title" icon={Users}
              title="Onboarding"
              actions={canCreateOnboarding && (
                <Button size="sm" onClick={() => setIsCreateModalOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" /> New Hire
                </Button>
              )}
            />
            {!requestsError && requests.length > 0 && (
            <div className="px-4 sm:px-5 pb-3 border-b border-border flex flex-wrap gap-x-3 gap-y-2 items-center justify-between">
              <SegmentedControl label="Filter onboarding requests" size="sm" value={filter} onChange={setFilter}
                options={['All', 'Active', 'Completed'].map(f => ({ value: f, label: f }))} />
              {(mine || requests.some(req => String(req.requested_by) !== String(user?.id))) && <label className="inline-flex items-center gap-2 min-h-9 text-xs font-medium cursor-pointer">
                <input className="size-4 accent-accent" type="checkbox" checked={mine} onChange={event => setMine(event.target.checked)} />
                My requests only
              </label>}
            </div>
            )}
            <CardBody key={`${mine}-${filter}`} className="max-h-[34rem] overflow-y-auto">
               {requestsLoading ? (
                 <div className="animate-pulse space-y-3">
                   {[1,2,3].map(i => <div key={i} className="h-14 bg-base rounded-xl border border-border" />)}
                 </div>
               ) : requestsError ? (
                 <LoadError subject="onboarding requests" retry={fetchRequests} />
               ) : recentRequests.length === 0 ? (
                 <EmptyState
                   size="sm"
                   icon={Users}
                   title={filter === 'Active' ? 'No active onboarding requests' : filter === 'Completed' ? 'No completed onboarding requests' : 'No onboarding requests yet'}
                   description={mine && requests.length > 0 ? 'Clear “My requests only” to see team requests.' : null}
                 />
               ) : (
                 <ul className="divide-y divide-border">
                   {recentRequests.map(req => {
                     const date = parseDateValue(req.joining_date);
                     const canEdit = canUpdateOnboarding && ['pending', 'in_progress'].includes(req.status);
                     return (
                       <li key={req.id} className="py-3 first:pt-0 last:pb-0">
                         <button type="button" onClick={() => setSelectedRequest(req)}
                           aria-label={`View items for ${req.new_hire_name}, joining ${formatDate(req.joining_date)}`}
                           className="flex items-center gap-3 w-full rounded-lg text-left group hover:bg-raised p-1">
                           {Number.isFinite(date.getTime()) && (
                             <span className="grid place-items-center shrink-0 w-12 rounded-xl border border-border bg-base py-1" aria-hidden="true">
                               <span className="text-[11px] font-semibold uppercase tracking-wide text-accent">{date.toLocaleDateString('en', { month: 'short' })}</span>
                               <span className="text-lg font-bold leading-6">{date.getDate()}</span>
                             </span>
                           )}
                           <span className="flex-1 min-w-0">
                             <span className="block font-semibold text-sm wrap-anywhere group-hover:text-accent">{req.new_hire_name}</span>
                             <span className="block text-xs text-secondary mt-1 wrap-anywhere">
                               {[req.department, req.location, Number.isFinite(date.getTime()) ? date.getFullYear() : 'Date pending'].filter(Boolean).join(' · ')}
                             </span>
                             {req.items_summary && <span className="mt-1 text-xs text-secondary line-clamp-2 wrap-anywhere">{req.items_summary}</span>}
                           </span>
                           <ChevronRight className="size-4 shrink-0 text-secondary" aria-hidden="true" />
                         </button>
                         <div className="flex flex-wrap items-center gap-2 mt-1 sm:pl-16">
                           <OnboardingStatusBadge status={req.status} />
                           {canEdit && (
                             <Button variant="ghost" className="ml-auto" size="sm" aria-label={`Edit request for ${req.new_hire_name}`}
                               onClick={() => setRequestToEdit(req)}>Edit request</Button>
                           )}
                         </div>
                       </li>
                     );
                   })}
                 </ul>
               )}
            </CardBody>
            <Link to="/onboarding" className="flex items-center justify-center gap-1 py-3 text-sm font-medium text-accent hover:bg-raised border-t border-border">
              Open onboarding <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
          </Card>
        )}
        <AssignedAssets />
      </div>
      <CreateOnboardingModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSubmit={async payload => {
          await createRequest(payload);
          setFilter('Active');
          setMine(true);
        }}
      />

      <EditOnboardingModal
        isOpen={!!requestToEdit}
        onClose={() => setRequestToEdit(null)}
        onUpdate={updateRequestDetails}
        request={requestToEdit}
      />

      <OnboardingDetailsModal
        isOpen={!!selectedRequest} request={selectedRequest} onClose={() => setSelectedRequest(null)} getRequestDetails={getRequestDetails} onUpdateStatus={updateStatus} onFulfillItem={fulfillItem} />
    </div>
  );
}
