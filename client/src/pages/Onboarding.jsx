import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPeopleMatcher } from '../utils/peopleSearch';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Plus, Users, AlertCircle, Building2, MapPin } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../hooks/useOnboarding';
import { onboardingApi } from '../api/onboardingApi';
import CreateOnboardingModal from '../components/forms/CreateOnboardingModal';
import EditOnboardingModal from '../components/forms/EditOnboardingModal';
import OnboardingDetailsModal from '../components/hr/OnboardingDetailsModal';
import { onActivateKey } from '../utils/a11y';
import PageHeader from '../components/ui/PageHeader';
import { formatDate } from '../utils/formatters';
import SearchBar from '../components/inventory/SearchBar';
import SegmentedControl from '../components/ui/SegmentedControl';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import OnboardingStatusBadge from '../components/hr/OnboardingStatusBadge';

const Onboarding = () => {
  const { hasPermission } = useAuth();
  const { requests, loading, error, fetchRequests, createRequest, updateStatus, updateRequestDetails, fulfillItem, getRequestDetails } = useOnboarding({ initialLoad: true });
  
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [requestToEdit, setRequestToEdit] = useState(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('active'); // pending, in_progress, arranged
  const [requestsLoaded, setRequestsLoaded] = useState(false);

  // Deep link from notifications: /onboarding?request=<id>
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkId = searchParams.get('request');
  const handledDeepLinkRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    fetchRequests().then(() => {
      if (!cancelled) setRequestsLoaded(true);
    });
    return () => { cancelled = true; };
  }, [fetchRequests]);

  const clearDeepLink = useCallback(() => {
    setSearchParams(prev => {
      if (!prev.has('request')) return prev;
      const next = new URLSearchParams(prev);
      next.delete('request');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  useEffect(() => {
    if (!deepLinkId) {
      handledDeepLinkRef.current = null;
      return;
    }
    if (!requestsLoaded || handledDeepLinkRef.current === deepLinkId) return;
    handledDeepLinkRef.current = deepLinkId;

    const match = requests.find(r => String(r.id) === deepLinkId);
    if (match) {
      setSelectedRequest(match);
      return;
    }
    // Not in the loaded list: fetch it directly. Ignore the answer if the
    // user has moved on to a different link in the meantime.
    onboardingApi.getById(deepLinkId)
      .then(req => {
        if (req && handledDeepLinkRef.current === deepLinkId) setSelectedRequest(req);
      })
      .catch(() => {
        if (handledDeepLinkRef.current !== deepLinkId) return;
        toast.error(`Onboarding request #${deepLinkId} was not found.`);
        clearDeepLink();
      });
  }, [deepLinkId, requests, requestsLoaded, clearDeepLink]);

  const closeRequestDetails = useCallback(() => {
    setSelectedRequest(null);
    clearDeepLink();
  }, [clearDeepLink]);

  const matches = createPeopleMatcher(query);
  const filteredRequests = requests.filter(r => {
    if (!matches(r.new_hire_name, r.new_hire_email, r.department, r.location)) return false;
    if (filter === 'active') return ['pending', 'in_progress', 'arranged'].includes(r.status);
    if (filter === 'completed') return ['completed', 'cancelled'].includes(r.status);
    return true;
  });

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      
      {/* Header Area */}
      <PageHeader
        icon={Users}
        title="HR Onboarding"
        subtitle={hasPermission('onboarding:fulfill') ? 'Manage IT setup for incoming employees.' : 'Submit and track hardware requests for new hires.'}
        actions={hasPermission('onboarding:create') && (
          <Button onClick={() => setIsCreateModalOpen(true)}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            New Hire Request
          </Button>
        )}
      />

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          label="Request status"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'active', label: 'Active' },
            { value: 'completed', label: 'Closed' },
            { value: 'all', label: 'All' },
          ]}
        />
        <div className="min-w-0 flex-1 basis-72 sm:max-w-sm">
          <SearchBar label="Search onboarding requests" placeholder="Name, email or department"
            initialValue={query} onSearch={setQuery} />
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="bg-error/10 border border-error/20 text-error rounded-lg p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p role="alert" className="flex-1 text-sm font-medium">{error}</p>
          <Button size="sm" variant="secondary" disabled={loading} onClick={() => fetchRequests()}>Retry</Button>
        </div>
      )}

      {error && !requests.length ? null : !loading && !filteredRequests.length && query ? (
        <EmptyState title="No matches in this view" description="Try a different name or change the status filter."
          actionText="Clear search" onAction={() => setQuery('')} />
      ) : !loading && filteredRequests.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No onboarding requests found"
          description={filter === 'active'
            ? 'No new hires are waiting on setup right now.'
            : filter === 'completed' ? 'No completed or cancelled requests yet.' : 'No onboarding requests have been submitted yet.'}
        />
      ) : (
      <div className="request-list">
        <div className="request-frame">
          <div className="overflow-x-auto">
            <table aria-label="Onboarding requests" className="w-full text-left text-sm wrap-anywhere">
              <thead className="bg-base border-b border-border text-secondary">
                <tr>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">New Hire</th>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Department</th>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Joining Date</th>
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Status</th>
                  {hasPermission('onboarding:fulfill') && <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Requested By</th>}
                  <th scope="col" className="px-6 py-4 font-medium uppercase tracking-wider text-xs">Submitted</th>
                </tr>
              </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                // Skeleton loading rows
                [1, 2, 3].map((i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="px-6 py-4"><div className="h-4 bg-raised rounded w-32"></div></td>
                    <td className="px-6 py-4"><div className="h-4 bg-raised rounded w-24"></div></td>
                    <td className="px-6 py-4"><div className="h-4 bg-raised rounded w-20"></div></td>
                    <td className="px-6 py-4"><div className="h-4 bg-raised rounded w-16"></div></td>
                    {hasPermission('onboarding:fulfill') && <td className="px-6 py-4"><div className="h-4 bg-raised rounded w-32"></div></td>}
                    <td className="px-6 py-4"><div className="h-4 bg-raised rounded w-24"></div></td>
                  </tr>
                ))
              ) : (
                filteredRequests.map((req) => (
                  <tr 
                    key={req.id} 
                    onClick={() => setSelectedRequest(req)}
                    tabIndex={0}
                    onKeyDown={onActivateKey(() => setSelectedRequest(req))}
                    className="hover:bg-raised/30 transition-colors cursor-pointer group"
                  >
                    <td data-label="" className="px-6 py-4">
                      <div className="font-medium text-primary group-hover:text-accent">{req.new_hire_name}</div>
                      {req.new_hire_email && <div className="text-xs text-secondary mt-0.5">{req.new_hire_email}</div>}
                    </td>
                    <td data-label="Department" className="px-6 py-4">
                      <div className="flex items-center gap-2 text-primary">
                        <Building2 className="w-3.5 h-3.5 text-secondary" />
                        {req.department || '—'}
                      </div>
                      {req.location && (
                        <div className="flex items-center gap-2 text-xs text-secondary mt-1">
                          <MapPin className="w-3 h-3" />
                          {req.location}
                        </div>
                      )}
                    </td>
                    <td data-label="Joining date" className="px-6 py-4 font-medium text-primary">
                      {formatDate(req.joining_date)}
                    </td>
                    <td data-label="Status" className="px-6 py-4"><OnboardingStatusBadge status={req.status} /></td>
                    {hasPermission('onboarding:fulfill') && (
                      <td data-label="Requested by" className="px-6 py-4 text-secondary">{req.requested_by_email}</td>
                    )}
                    <td data-label="Submitted" className="px-6 py-4 text-secondary">
                      {formatDate(req.created_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        </div>
      </div>
      )}

      <CreateOnboardingModal 
        isOpen={isCreateModalOpen} 
        onClose={() => setIsCreateModalOpen(false)} 
        onSubmit={createRequest} 
      />

      <OnboardingDetailsModal 
        isOpen={!!selectedRequest} 
        request={selectedRequest} 
        onClose={closeRequestDetails} 
        getRequestDetails={getRequestDetails}
        onUpdateStatus={updateStatus}
        onFulfillItem={fulfillItem}
        onEdit={request => { closeRequestDetails(); setRequestToEdit(request); }}
      />

      <EditOnboardingModal
        isOpen={!!requestToEdit}
        onClose={() => setRequestToEdit(null)}
        onUpdate={updateRequestDetails}
        request={requestToEdit}
      />
    </div>
  );
};

export default Onboarding;
