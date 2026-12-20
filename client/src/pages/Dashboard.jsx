import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import useMetrics from '../hooks/useMetrics';
import { useTickets } from '../hooks/useTickets';
import AttentionPanel from '../components/dashboard/AttentionPanel';
import FleetSummary from '../components/dashboard/FleetSummary';
import { SkeletonCard } from '../components/ui/Skeleton';
import { DashboardRefresh, LoadError, PanelHeading, QueueFilters } from '../components/dashboard/DashboardTools';
import Card, { CardBody } from '../components/ui/Card';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import { PackageCheck, Ticket, Archive, AlertTriangle, CheckCircle2, ArrowRight } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { PriorityBadge, TicketAgeBadge } from '../components/tickets/TicketStatusBadge';
import { filterTickets, sortTickets, ticketsLink } from '../utils/ticketQueue';
import { ticketRef } from '../utils/ticketMeta';

// `embedded` hides the page title when rendered inside another dashboard (Director view).
export default function Dashboard({ embedded = false }) {
  const [priority, setPriority] = useState('All');
  const { hasPermission } = useAuth();
  const canReadTickets = hasPermission('tickets:read');
  const { metrics, lowStockCategories, loading: metricsLoading, error: metricsError, refresh: refreshMetrics } = useMetrics();
  const { tickets, loading: rawTicketsLoading, error: ticketsError, fetchTickets } = useTickets();
  // Without tickets:read nothing is fetched, so the hook never leaves its loading state.
  const ticketsLoading = rawTicketsLoading && canReadTickets;

  useEffect(() => {
    if (canReadTickets) {
      fetchTickets({ scope: 'all' });
    }
  }, [fetchTickets, canReadTickets]);

  const filters = { status: 'active', view: 'all', sort: 'priority',
    ...(priority === 'Urgent & high' && { priority: 'urgent_high' }) };
  const matchingTickets = filterTickets(tickets, filters);
  const pendingTickets = sortTickets(matchingTickets, 'priority').slice(0, 5);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {!embedded && (
        <>
          <PageHeader title="IT Asset Dashboard" actions={<DashboardRefresh />} />
          <AttentionPanel />
        </>
      )}

      {metricsLoading ? <SkeletonCard /> : metricsError ? (
        <LoadError subject="company assets" retry={refreshMetrics} />
      ) : <FleetSummary metrics={metrics} />}

      <div className={`grid gap-4 items-start ${canReadTickets && !metricsError ? 'lg:grid-cols-[minmax(0,1.4fr)_minmax(19rem,1fr)]' : ''}`}>
        {canReadTickets && (
          <Card aria-labelledby="open-tickets">
            <PanelHeading id="open-tickets" icon={Ticket} title="Open tickets"
              count={!ticketsLoading && !ticketsError ? matchingTickets.length : null}
              actions={(
                <Link to={ticketsLink(filters)} className="text-xs font-medium text-accent hover:underline flex items-center gap-1 min-h-8">
                  View all <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              )}
            />
            {!ticketsError && (matchingTickets.length > 0 || priority !== 'All') && (
              <QueueFilters label="Filter open tickets" options={['All', 'Urgent & high']} value={priority} onChange={setPriority} />
            )}
            <CardBody>
              {ticketsLoading ? <SkeletonCard /> : ticketsError ? (
                <LoadError subject="tickets" retry={() => fetchTickets({ scope: 'all' })} />
              ) : pendingTickets.length === 0 ? (
                <EmptyState size="sm" icon={CheckCircle2} title={priority !== 'All' ? "No urgent or high priority tickets" : "No open tickets"} description={null} />
              ) : (
                <div className="divide-y divide-border">
                  {pendingTickets.map(ticket => (
                    <Link key={ticket.id} to={ticketsLink({ ...filters, ticket: ticket.id })} className="flex flex-wrap items-center gap-y-2 justify-between py-3 px-1 hover:bg-raised transition-colors cursor-pointer group">
                      <div className="flex-1 basis-36 min-w-0 pr-3">
                        <p className="text-sm font-semibold text-primary wrap-anywhere group-hover:text-accent">{ticket.title}</p>
                        <p className="text-xs text-secondary mt-0.5 truncate">
                          <span className="font-mono">{ticketRef(ticket)}</span>{ticket.employee_name ? ` · ${ticket.employee_name}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <PriorityBadge priority={ticket.priority} />
                        <TicketAgeBadge ticket={ticket} />
                        <ArrowRight className="w-4 h-4 text-secondary group-hover:text-accent transition-opacity" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        )}

        {!metricsError && <Card>
          <PanelHeading icon={AlertTriangle} title="Low stock" count={metricsLoading ? null : lowStockCategories.length} />
          <CardBody>
            {metricsLoading ? <SkeletonCard /> : !metrics.total ? (
              <EmptyState size="sm" icon={Archive} title="No company assets yet" description={null} />
            ) : lowStockCategories.length === 0 ? (
              <EmptyState size="sm" icon={PackageCheck} title="Stock levels healthy" description="Every recorded category has more than two available assets." />
            ) : (
              <div className="max-h-96 overflow-y-auto divide-y divide-border">
                <p className="pb-3 text-xs text-secondary">Two or fewer available per category</p>
                {lowStockCategories.map(cat => {
                  const Row = cat.id == null ? 'div' : Link;
                  return (
                    <Row key={cat.id ?? 'none'} {...(cat.id == null ? {} : { to: `/inventory?categoryId=${cat.id}` })}
                      className="flex flex-wrap gap-2 items-center justify-between px-1 py-3 text-sm hover:bg-raised transition-colors">
                      <span className="font-medium wrap-anywhere">{cat.name}</span>
                      <span className={`text-xs font-semibold tabular-nums rounded-md px-2 py-1 ${cat.available ? 'text-warning bg-warning/10' : 'text-danger bg-danger/10'}`}>
                        {cat.available} of {cat.total} available
                      </span>
                    </Row>
                  );
                })}
              </div>
            )}
          </CardBody>
        </Card>}
      </div>
    </div>
  );
}
