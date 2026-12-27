import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Plus, Ticket as TicketIcon, AlertCircle, RefreshCw, ChevronRight, ArrowDownWideNarrow, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ticketsApi } from '../api/ticketsApi';
import { useTickets } from '../hooks/useTickets';
import CreateTicketModal from '../components/forms/CreateTicketModal';
import TicketDetailsModal from '../components/tickets/TicketDetailsModal';
import ReopenTicketModal from '../components/tickets/ReopenTicketModal';
import StatusBadge from '../components/tickets/TicketStatusBadge';
import { getTicketAge } from '../utils/ticketAge';
import { formatDate } from '../utils/formatters';
import PageHeader from '../components/ui/PageHeader';
import SegmentedControl from '../components/ui/SegmentedControl';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import FilterSelect from '../components/ui/FilterSelect';
import SearchBar from '../components/inventory/SearchBar';
import { priorityLabel, queueLabel, ticketRef } from '../utils/ticketMeta';
import { PRIORITY_FILTERS, QUEUES, SORTS, STATUS_FILTERS, filterTickets, readTicketQuery, sortTickets } from '../utils/ticketQueue';

// The first load (My Queue / own tickets); a revisit renders its cached rows at once.
const INITIAL_FILTERS = { scope: undefined };
// Keep the subject flexible and align status and priority across the inbox.
const rowLayout = 'grid gap-2 @2xl:grid-cols-[minmax(0,1fr)_6rem_8rem_6rem] @4xl:grid-cols-[minmax(0,1fr)_11rem_6rem_8rem_6rem] @2xl:items-center @2xl:gap-3';
const teams = [{ value: '', label: 'All teams', shortLabel: 'Team' }, ...QUEUES.map(value => ({ value, label: queueLabel(value), shortLabel: queueLabel(value, { short: true }) }))];
const priorityColors = { urgent: 'text-danger', high: 'text-warning', medium: 'text-secondary', low: 'text-secondary' };

function TicketRow({ ticket, showEmployee, userId, onOpen }) {
  const needsReview = ticket.status === 'resolved' && String(ticket.employee_id) === String(userId);
  const team = queueLabel(ticket.current_admin_type);
  const person = showEmployee && (ticket.employee_name || (ticket.employee_id && `Employee #${ticket.employee_id}`));
  const context = [person, team].filter(Boolean).join(' · ');
  const age = getTicketAge(ticket);
  const ageColor = age?.level === 'critical' ? 'text-danger' : age?.level === 'warning' ? 'text-warning' : 'text-secondary';
  const date = ticket.created_at && formatDate(ticket.created_at);
  const priority = ticket.priority || 'medium';
  const level = ['low', 'medium', 'high', 'urgent'].indexOf(priority);
  const related = ticket.requested_item || ticket.category_name || ticket.asset_name;
  return (
    <li>
      <button type="button" onClick={onOpen}
        className={`${rowLayout} group text-left w-full px-4 py-3.5 sm:px-5 hover:bg-raised focus-visible:-outline-offset-4 transition-colors cursor-pointer`}
        aria-label={`Open ticket ${ticketRef(ticket)}: ${ticket.title}`} aria-describedby={`ticket-meta-${ticket.id}`}>
        <span className="min-w-0">
          <span className="font-semibold text-primary text-sm wrap-anywhere line-clamp-2 group-hover:text-accent">{ticket.title}</span>
          <span className="flex items-center gap-2 mt-1 text-xs text-secondary">
            <span className="font-mono">{ticketRef(ticket)}</span><span aria-hidden="true">·</span>
            <span>{ticket.type === 'request' ? 'Request' : 'Issue'}</span>
            {related && <span className="truncate">· {related}</span>}
          </span>
          {context && <span className="block @4xl:hidden text-xs mt-1 text-secondary wrap-anywhere">{context}</span>}
        </span>
        <span className="hidden @4xl:block text-[13px] min-w-0 wrap-anywhere">
          {person && <span className="block font-medium">{person}</span>}
          <span className="text-xs text-secondary">{team || 'Unassigned'}</span>
        </span>
        <span id={`ticket-meta-${ticket.id}`} className="flex flex-wrap items-center gap-2.5 @2xl:contents">
          <span className="sr-only">{context}</span>
          <span className={`flex gap-1.5 items-center text-xs font-medium ${priorityColors[priority] || 'text-secondary'}`}>
            <span className="inline-flex items-end gap-0.5" aria-hidden="true">
              {[4, 7, 10, 13].map((height, index) => (
                <span key={height} className={`w-0.5 rounded-sm ${index <= level ? 'bg-current' : 'bg-border'}`} style={{ height }} />
              ))}
            </span>
            {priorityLabel(priority)}
          </span>
          <span className="flex flex-col gap-1 items-start">
            <StatusBadge status={ticket.status} />
            {needsReview && <span className="text-xs font-medium text-accent">Review resolution</span>}
          </span>
          <span className="ml-auto flex items-center gap-1.5 text-xs text-right text-secondary tabular-nums">
            <span>
              {age?.days > 0 ? (
                <span title={date} className={ageColor}>{age.label}<span className="sr-only"> · {date}</span></span>
              ) : date && (
                <time dateTime={ticket.created_at} title={date}>
                  <span className="@sm:hidden">{formatDate(ticket.created_at, 'MMM d')}</span>
                  <span className="hidden @sm:inline">{date}</span>
                </time>
              )}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 @2xl:hidden" />
          </span>
        </span>
      </button>
    </li>
  );
}

const Tickets = () => {
  const { user, hasPermission } = useAuth();
  const isDirector = user?.role === 'director' || user?.isDirector;
  // The server lists everyone's tickets for tickets:resolve holders and
  // Directors, a team's own queue for people who update its tickets, and
  // otherwise just the person's own.
  const canSeeAll = isDirector || hasPermission('tickets:resolve');
  const isAdminOrHr = canSeeAll || (hasPermission('tickets:update') && Boolean(user?.adminType));

  const canRaiseTicket = hasPermission('tickets:create');
  const {
    tickets, loading: fetching, refreshing, isPlaceholder, error, fetchTickets, createTicket, updateTicket,
    transferTicket, confirmCloseTicket, reopenTicket,
  } = useTickets(INITIAL_FILTERS);

  const [searchReset, setSearchReset] = useState(0);
  const [linkedTicket, setLinkedTicket] = useState(null);
  const [reopeningTicket, setReopeningTicket] = useState(null);

  // Filters live in the URL: /tickets?status=active&priority=urgent_high&view=all&q=vpn&sort=priority
  const [searchParams, setSearchParams] = useSearchParams();
  const query = readTicketQuery(searchParams, { worksTickets: isAdminOrHr });
  const queueScope = !isAdminOrHr ? 'my_queue' : isDirector && query.view === 'my_queue' ? 'all'
    : !canSeeAll && query.view === 'all' ? 'my_queue' : query.view;
  const showTeams = isAdminOrHr && queueScope === 'all';
  const setQuery = useCallback((changes) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined || value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const handleSearch = useCallback((q) => setQuery({ q }), [setQuery]);

  // Which scope the current `tickets` list belongs to, so the deep-link
  // lookup below never searches a stale or still-loading list.
  const scope = queueScope === 'my_queue' || (isDirector && queueScope === 'all') ? undefined : queueScope;
  const [loadedScope, setLoadedScope] = useState(null);

  // Deep link from notifications: /tickets?ticket=<id>
  const deepLinkId = searchParams.get('ticket');
  const loading = fetching || isPlaceholder || loadedScope !== queueScope;
  const matchedTicket = !loading && tickets.find(t => String(t.id) === deepLinkId);
  const selectedTicket = matchedTicket || (deepLinkId === String(linkedTicket?.id) ? linkedTicket : null);

  useEffect(() => {
    let cancelled = false;
    fetchTickets({ scope }).then(() => {
      if (!cancelled) setLoadedScope(queueScope);
    });
    return () => { cancelled = true; };
  }, [fetchTickets, queueScope, scope]);

  const clearDeepLink = useCallback(() => {
    setSearchParams(prev => {
      if (!prev.has('ticket')) return prev;
      const next = new URLSearchParams(prev);
      next.delete('ticket');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  useEffect(() => {
    if (!deepLinkId || selectedTicket || loading) return;
    if (!/^[1-9][0-9]{0,9}$/.test(deepLinkId)) {
      toast.error('Invalid ticket link');
      clearDeepLink();
      return;
    }
    let active = true;
    ticketsApi.getById(deepLinkId)
      .then(ticket => {
        if (active) setLinkedTicket(ticket);
      })
      .catch(err => {
        if (!active) return;
        toast.error(err.response?.status === 404
          ? `Ticket ${ticketRef({ id: deepLinkId })} was not found or is no longer visible to you.`
          : 'Could not load this ticket. Please try again.');
        clearDeepLink();
      });
    return () => { active = false; };
  }, [deepLinkId, selectedTicket, loading, clearDeepLink]);

  const isCreateModalOpen = canRaiseTicket && !deepLinkId && searchParams.get('new') === '1';
  const openCreate = () => setQuery({ new: 1 });

  const closeTicketDetails = useCallback(() => {
    setLinkedTicket(null);
    clearDeepLink();
  }, [clearDeepLink]);

  const scoped = filterTickets(tickets, { ...query, status: 'all' });
  const active = filterTickets(scoped, { status: 'active' });
  const totals = { all: scoped.length, active: active.length, done: scoped.length - active.length };
  const statusOptions = STATUS_FILTERS.map(option => ({
    ...option,
    label: option.value === 'active' ? <><span className="sm:hidden" aria-hidden="true">Active</span><span className="max-sm:sr-only">{option.label}</span></> : option.label,
    count: loading || error ? undefined : totals[option.value],
  }));
  const visibleTickets = sortTickets(query.status === 'all' ? scoped : query.status === 'active' ? active
    : filterTickets(scoped, { status: 'done' }), query.sort);
  const clearFilters = () => {
    // Also drop any text still waiting for the debounce timer.
    setSearchReset(n => n + 1);
    setQuery({ status: 'all', priority: undefined, q: undefined, queue: undefined });
  };
  const isFiltered = query.status !== 'all' || query.priority !== 'all' || Boolean(query.q) || Boolean(query.queue);
  const showEmployee = isAdminOrHr && queueScope !== 'my_tickets';

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <PageHeader
        title="Support Tickets"
        className="max-sm:[&>div:first-child]:basis-auto max-sm:[&_h1]:text-lg max-sm:gap-1"
        actions={canRaiseTicket && (
          <Button className="max-sm:px-2! max-sm:text-xs!" onClick={openCreate}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            Raise Ticket
          </Button>
        )}
      />

      <section aria-label="Ticket inbox" className="@container bg-surface border border-border rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-border px-3 sm:px-5">
          <SegmentedControl label="Ticket status" value={query.status} onChange={status => setQuery({ status })}
            underline className={`max-sm:[&_button]:px-0! ${isAdminOrHr ? 'max-sm:justify-between max-sm:w-full' : 'max-sm:gap-x-4'}`} options={statusOptions} />
          <div className={`flex items-center gap-1 ${isAdminOrHr ? 'max-sm:w-full' : 'ml-auto'}`}>
            {isAdminOrHr && (
              <FilterSelect label="Ticket queue" value={queueScope}
                onChange={view => setQuery({ view, queue: undefined, status: view === 'my_tickets' ? 'all' : 'active' })}
                options={[
                  ...(!isDirector ? [{ value: 'my_queue', label: user.adminType ? `My queue · ${queueLabel(user.adminType)}` : 'My queue', shortLabel: user.adminType ? `${queueLabel(user.adminType, { short: true })} queue` : 'My queue' }] : []),
                  ...(canSeeAll ? [{ value: 'all', label: 'All tickets' }] : []),
                  { value: 'my_tickets', label: 'Raised by me' },
                ]} />
            )}
            <span role="status" className="sr-only">{loading ? 'Loading tickets…' : error ? 'Queue unavailable' : `${visibleTickets.length} ticket${visibleTickets.length === 1 ? '' : 's'} shown`}</span>
            <div className="ml-auto flex items-center">
              {isFiltered && visibleTickets.length > 0 && (
                <Button variant="ghost" size="sm" className="px-2!" aria-label="Clear Filters" title="Clear filters" onClick={clearFilters}>
                  <X className="size-3.5" aria-hidden="true" />Clear
                </Button>
              )}
              <Button variant="ghost" size="sm" className="px-2!" aria-label="Refresh tickets" title="Refresh tickets" disabled={loading || refreshing} onClick={() => fetchTickets({ scope })}>
                <RefreshCw aria-hidden="true" className={`size-4 ${refreshing ? 'motion-safe:animate-spin' : ''}`} />
              </Button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 sm:px-5 py-2.5">
          <div className="flex-1 basis-48 min-w-0 [&_input]:shadow-none [&_input]:h-9 max-sm:[&_input]:h-11">
            <SearchBar key={searchReset} maxLength={100} initialValue={query.q} onSearch={handleSearch}
              label="Search tickets" placeholder="Search tickets" />
          </div>
          <div role="group" aria-label="Ticket filters" className="flex flex-wrap items-center gap-x-1 max-sm:w-full max-sm:justify-between">
            {(showTeams || query.queue) && (
              <FilterSelect label="Filter by team" value={query.queue} active={!!query.queue} options={teams} onChange={queue => setQuery({ queue })} />
            )}
            <FilterSelect label="Priority" value={query.priority} active={query.priority !== 'all'} options={PRIORITY_FILTERS}
              onChange={priority => setQuery({ priority })} />
            <FilterSelect label="Sort tickets" value={query.sort} icon={ArrowDownWideNarrow} options={SORTS} onChange={sort => setQuery({ sort })} />
          </div>
        </div>

        {error && (
          <div role="alert" className="bg-error/10 border border-error/20 text-error rounded-lg p-4 flex items-center gap-3">
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <p className="text-sm font-medium flex-1">{error}</p>
            <Button variant="secondary" size="sm" disabled={loading} onClick={() => fetchTickets({ scope })}>Retry</Button>
          </div>
        )}

        {loading ? (
          <div aria-hidden="true" className="p-4 space-y-2">{[1, 2, 3].map(i => <div key={i} className="h-16 bg-raised rounded-lg motion-safe:animate-pulse" />)}</div>
        ) : visibleTickets.length ? (
          <>
            <div aria-hidden="true" className={`${rowLayout} hidden! @2xl:grid! border-y border-border bg-base/60 px-5 py-2.5 text-xs font-medium text-secondary`}>
              <span>Ticket</span><span className="hidden @4xl:block">{showEmployee ? 'Requester · Team' : 'Team'}</span><span>Priority</span><span>Status</span><span className="text-right">Created</span>
            </div>
            <ul aria-label="Support tickets" aria-busy={refreshing} className="divide-y divide-border border-t border-border @2xl:border-0">
              {visibleTickets.map(ticket => <TicketRow key={ticket.id} ticket={ticket} userId={user?.id} showEmployee={showEmployee}
                onOpen={() => setQuery({ ticket: ticket.id })} />)}
            </ul>
          </>
        ) : !error && (
          <EmptyState icon={TicketIcon} title={isFiltered ? 'No matching tickets' : 'No tickets yet'}
            description={isFiltered ? 'Try another status, team or search.' : canRaiseTicket ? 'Raise a ticket to report a problem or request equipment.' : 'There are no tickets in this view.'}
            actionText={isFiltered ? 'Clear Filters' : canRaiseTicket ? 'Raise Ticket' : undefined}
            onAction={isFiltered ? clearFilters : canRaiseTicket ? openCreate : undefined} />
        )}
      </section>

      <CreateTicketModal
        isOpen={isCreateModalOpen}
        onClose={() => setQuery({ new: null })}
        onSubmit={createTicket}
        onCreated={created => setQuery({ new: null, ticket: created?.id })}
      />

      <TicketDetailsModal
        isOpen={!!selectedTicket}
        ticket={selectedTicket}
        onClose={closeTicketDetails}
        onUpdate={updateTicket}
        onTransfer={transferTicket}
        onConfirmClose={confirmCloseTicket}
        onReopen={(ticket) => {
          closeTicketDetails();
          setReopeningTicket(ticket);
        }}
      />

      <ReopenTicketModal ticket={reopeningTicket} onClose={() => setReopeningTicket(null)} onReopen={reopenTicket} />
    </div>
  );
};

export default Tickets;
