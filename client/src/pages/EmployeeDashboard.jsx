import AssignedAssets from '../components/dashboard/AssignedAssets';
import { DashboardRefresh, LoadError, PanelHeading, QueueFilters } from '../components/dashboard/DashboardTools';
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTickets } from '../hooks/useTickets';
import AttentionPanel from '../components/dashboard/AttentionPanel';
import { Ticket as TicketIcon, Plus, ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import CreateTicketModal from '../components/forms/CreateTicketModal';
import TicketDetailsModal from '../components/tickets/TicketDetailsModal';
import ReopenTicketModal from '../components/tickets/ReopenTicketModal';
import { formatDate } from '../utils/formatters';
import { queueLabel, ticketRef, TICKET_TYPE_LABELS } from '../utils/ticketMeta';
import { ticketsLink } from '../utils/ticketQueue';
import TicketStatusBadge, { PriorityBadge } from '../components/tickets/TicketStatusBadge';
import Card, { CardBody } from '../components/ui/Card';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';

// Dashboard ticket order: waiting for your confirmation, then still open.
const TICKET_ORDER = { resolved: 0, open: 1, in_progress: 1 };

// `embedded` hides the page title when rendered inside another dashboard (Director view).
export default function EmployeeDashboard({ embedded = false }) {
  const { user, hasPermission } = useAuth();
  const canReadTickets = hasPermission('tickets:read');
  const canRaiseTicket = hasPermission('tickets:create');
  const {
    tickets, error: ticketsError, loading: ticketsLoading, fetchTickets, createTicket, updateTicket,
    transferTicket, confirmCloseTicket, reopenTicket,
  } = useTickets();
  // null closes the form. An empty ID starts a ticket without a preselected device.
  const [ticketAssetId, setTicketAssetId] = useState(null);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [reopeningTicket, setReopeningTicket] = useState(null);
  // Ticket whose Confirm & Close is in flight; its buttons stay disabled meanwhile.
  const [closingTicketId, setClosingTicketId] = useState(null);
  const [ticketFilter, setTicketFilter] = useState('All');

  const reportIssue = asset => setTicketAssetId(asset.id);
  const raiseTicket = () => setTicketAssetId('');

  useEffect(() => {
    if (canReadTickets) {
      // "My Tickets": for ticket resolvers the default scope is their queue.
      fetchTickets({ scope: 'my_tickets' });
    }
  }, [fetchTickets, canReadTickets]);

  const handleConfirmClose = async (ticketId) => {
    if (closingTicketId) return;
    setClosingTicketId(ticketId);
    try {
      await confirmCloseTicket(ticketId);
    } catch {
      // useTickets already showed the error toast.
    } finally {
      setClosingTicketId(null);
    }
  };

  // Resolved tickets waiting for the person's confirmation come first, then
  // open ones, newest first within each.
  const filtered = tickets.filter(ticket => {
    if (ticketFilter === 'To review') return ticket.status === 'resolved';
    if (ticketFilter === 'Active') return ['open', 'in_progress'].includes(ticket.status);
    return true;
  });
  const recentTickets = filtered
    .sort((a, b) => (TICKET_ORDER[a.status] ?? 3) - (TICKET_ORDER[b.status] ?? 3)
      || new Date(b.created_at) - new Date(a.created_at))
    .slice(0, ticketFilter === 'To review' ? filtered.length : 5);
  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {!embedded && (
        <PageHeader
          title={`Welcome, ${user?.name || user?.roleName || 'Employee'}`}
          actions={<>
            {canRaiseTicket && !canReadTickets && <Button size="sm" onClick={raiseTicket}>Raise Ticket</Button>}
            <DashboardRefresh />
          </>}
        />
      )}

      {!embedded && <AttentionPanel />}

      <div className={`grid items-start gap-4 ${canReadTickets ? 'lg:grid-cols-[minmax(0,1.35fr)_minmax(20rem,1fr)]' : ''}`}>
        {canReadTickets && (
          <Card aria-labelledby="my-tickets-title">
            <PanelHeading id="my-tickets-title" icon={TicketIcon} title="My Tickets"
              count={ticketsLoading || ticketsError ? null : filtered.length}
              actions={canRaiseTicket && (
                <Button size="sm" className="max-[360px]:px-2!" onClick={raiseTicket}>
                  <Plus className="size-4" aria-hidden="true" /> Raise Ticket
                </Button>
              )}
            />
            {!ticketsError && tickets.length > 0 && (
              <QueueFilters label="Filter my tickets" options={['All', 'Active', 'To review']}
                value={ticketFilter} onChange={setTicketFilter} />
            )}
            <CardBody key={ticketFilter} className="max-h-[34rem] overflow-y-auto">
               {ticketsLoading ? (
                 <div className="animate-pulse space-y-3">
                   {[1,2,3].map(i => <div key={i} className="h-14 bg-base rounded-xl border border-border" />)}
                 </div>
               ) : ticketsError ? (
                 <LoadError subject="your tickets" retry={() => fetchTickets({ scope: 'my_tickets' })} />
               ) : filtered.length === 0 ? (
                 <EmptyState
                   size="sm"
                   icon={TicketIcon}
                   title={!tickets.length ? 'No tickets yet' : ticketFilter === 'Active' ? 'No active tickets' : 'Nothing to review'}
                   description={ticketFilter !== 'All' ? null : canRaiseTicket ? "Report a problem or request equipment." : "Your support requests will appear here."}
                 />
               ) : (
                 <ul className="divide-y divide-border">
                   {recentTickets.map(ticket => (
                      <li key={ticket.id} className="py-2 first:pt-0 last:pb-0">
                        <button type="button"
                          className="flex w-full flex-col gap-2 px-2 py-3 rounded-xl text-left group hover:bg-raised transition-colors"
                          aria-label={`Open ticket ${ticketRef(ticket)}: ${ticket.title}`}
                          onClick={() => setSelectedTicket(ticket)}>
                          <span className="flex flex-wrap w-full items-center gap-x-2 gap-y-1 text-xs text-secondary">
                            <span className="font-mono">{ticketRef(ticket)}</span>
                            {[TICKET_TYPE_LABELS[ticket.type], queueLabel(ticket.current_admin_type)].filter(Boolean).join(' · ')}
                            <span className="ml-auto">{formatDate(ticket.created_at)}</span>
                          </span>
                          <span className="text-sm font-semibold group-hover:text-accent wrap-anywhere">{ticket.title}</span>
                          <span className="flex flex-wrap gap-2 items-center">
                            <TicketStatusBadge status={ticket.status} />
                            {['high', 'urgent'].includes(ticket.priority) && <PriorityBadge priority={ticket.priority} />}
                          </span>
                          {ticket.resolution_notes && (
                            <span className="text-xs text-secondary wrap-anywhere line-clamp-3">
                              <strong>Resolution</strong> · {ticket.resolution_notes}
                            </span>
                          )}
                        </button>
                        {ticket.status === 'resolved' && (
                          <div className="flex flex-wrap items-center justify-end gap-2 px-2 pb-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setReopeningTicket(ticket)}
                              disabled={closingTicketId != null}
                            >
                              Reopen
                            </Button>
                            <Button
                              variant="success"
                              size="sm"
                              onClick={() => handleConfirmClose(ticket.id)}
                              loading={closingTicketId === ticket.id}
                              disabled={closingTicketId != null}
                            >
                              {closingTicketId === ticket.id ? 'Closing…' : 'Confirm & Close'}
                            </Button>
                          </div>
                        )}
                      </li>
                   ))}
                 </ul>
               )}
            </CardBody>
            {!ticketsError && filtered.length > recentTickets.length && (
              <Link to={ticketsLink({ view: 'my_tickets', status: ticketFilter === 'Active' ? 'active' : 'all' })}
                className="flex items-center justify-center gap-1 py-3 text-sm font-medium text-accent hover:bg-raised border-t border-border">
                View all {filtered.length} tickets <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            )}
          </Card>
        )}
        <AssignedAssets showStock onReportIssue={canRaiseTicket ? reportIssue : undefined} />
      </div>
      <CreateTicketModal
        isOpen={ticketAssetId !== null}
        onClose={() => setTicketAssetId(null)}
        onSubmit={async payload => {
          await createTicket(payload);
          setTicketFilter('Active');
        }}
        initialAssetId={ticketAssetId ?? ''}
      />
      <TicketDetailsModal
        isOpen={!!selectedTicket}
        ticket={selectedTicket}
        onClose={() => setSelectedTicket(null)}
        onUpdate={updateTicket}
        onTransfer={transferTicket}
        onConfirmClose={confirmCloseTicket}
        onReopen={(ticket) => {
          setSelectedTicket(null);
          setReopeningTicket(ticket);
        }}
      />

      <ReopenTicketModal ticket={reopeningTicket} onClose={() => setReopeningTicket(null)} onReopen={reopenTicket} />
    </div>
  );
}
