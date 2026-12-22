import React from 'react';
import { Link } from 'react-router-dom';
import { Archive, Ticket, UserPlus, Briefcase, ArrowUpRight } from 'lucide-react';
import { ticketsApi } from '../../api/ticketsApi';
import { useAuth } from '../../context/AuthContext';
import { QUEUES, ticketsLink } from '../../utils/ticketQueue';
import { queueLabel } from '../../utils/ticketMeta';
import { ticketsQueryKey } from '../../hooks/useTickets';
import { useHrMetrics } from '../../hooks/useOnboarding';
import { assetsQueryKey, fetchAssetsList } from '../../hooks/useAssets';
import useQuery from '../../hooks/useQuery';
import Card, { CardBody } from '../ui/Card';
import { LoadError } from './DashboardTools';

function Widget({ title, icon: Icon, to, query, children }) {
  return (
    <Card className="min-w-0">
      <h2>
        <Link to={to} className="group flex gap-2.5 items-center px-5 pt-5 pb-1 text-sm font-semibold hover:text-accent focus-visible:-outline-offset-4">
          <Icon className="size-[18px] text-accent" aria-hidden="true" />
          {title}
          <ArrowUpRight aria-hidden="true" className="size-4 ml-auto text-secondary group-hover:text-accent transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </Link>
      </h2>
      <CardBody className="flex flex-col justify-center">
        {query.loading ? (
          <div aria-busy="true" aria-label={`Loading ${title}`} className="h-32 animate-pulse rounded-xl bg-raised" />
        ) : query.error ? (
          <LoadError subject={title.toLowerCase()} retry={query.refetch} />
        ) : children}
      </CardBody>
    </Card>
  );
}

function Fleet({ client = false }) {
  const filters = { assetType: client ? 'client' : 'company' };
  const query = useQuery(assetsQueryKey(filters), () => fetchAssetsList(filters));
  const rows = query.data || [];
  const total = rows.length;
  const inUse = rows.filter(asset => asset.status === 'in-use').length;
  const finalStatus = client ? 'returned' : 'retired';
  const inactive = rows.filter(asset => asset.status === finalStatus).length;
  const available = rows.filter(asset => asset.status === 'available').length;
  const to = client ? '/inventory?ownership=client' : '/inventory';
  const statusUrl = status => to + (client ? '&' : '?') + 'status=' + status;
  const segments = [
    { name: 'In use', value: inUse, color: 'bg-accent', to: statusUrl('in-use') },
    // Client assets are with an employee or with the client, never in stock.
    ...(client ? [] : [{ name: 'Available', value: available, color: 'bg-success', to: statusUrl('available') }]),
    total === inUse + available + inactive
      ? { name: client ? 'Returned' : 'Retired', value: inactive, color: 'bg-secondary/50', to: statusUrl(finalStatus) }
      : { name: 'Other', value: total - inUse - available, color: 'bg-secondary/50' },
  ];
  return (
    <Widget title={client ? 'Client-owned assets' : 'Company assets'} icon={client ? Briefcase : Archive} to={to} query={query}>
      <div className="px-1">
        <div className="flex items-baseline gap-3">
          <span className="text-4xl tracking-tight font-bold tabular-nums">{total.toLocaleString()}</span>
          <span className="text-sm text-secondary">{total ? `${Math.round(inUse * 100 / total)}% in use` : 'No assets recorded'}</span>
        </div>
        <div aria-hidden="true" className="flex h-3 mt-4 mb-2 rounded-full bg-raised overflow-hidden">
          {segments.map(part => (
            <span key={part.name} className={`${part.color} transition-[width] duration-300`}
              style={{ width: total ? `${part.value * 100 / total}%` : '0%' }} />
          ))}
        </div>
      </div>
      <div className={`grid gap-1 ${client ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {segments.map(part => {
          const Tag = part.to ? Link : 'div';
          return (
            <Tag key={part.name} {...(part.to ? { to: part.to } : {})}
              className={`flex flex-col p-1 rounded-lg min-w-0 ${part.to ? 'hover:bg-raised hover:text-accent' : ''}`}>
              <span className="flex items-center gap-1 text-xs text-secondary">
                <span className={`hidden min-[375px]:block size-2 rounded-full shrink-0 ${part.color}`} />{part.name}
              </span>
              <span className="font-semibold text-lg tabular-nums wrap-anywhere">{part.value.toLocaleString()}</span>
            </Tag>
          );
        })}
      </div>
    </Widget>
  );
}

const scope = { scope: 'all' };
function OpenTickets() {
  const query = useQuery(ticketsQueryKey(scope), () => ticketsApi.getAll(scope));
  const active = (query.data || []).filter(t => ['open', 'in_progress'].includes(t.status));
  const queues = QUEUES.map(key => ({
    key, label: queueLabel(key, { short: true }), count: active.filter(ticket => ticket.current_admin_type === key).length,
  }));
  const other = active.length - queues.reduce((sum, queue) => sum + queue.count, 0);
  if (other) queues.push({ key: '', label: 'Other', count: other });
  const to = ticketsLink({ status: 'active', view: 'all' });
  return (
    <Widget title="Open tickets" icon={Ticket} to={to} query={query}>
      <p className="text-sm text-secondary px-1 mb-2">
        {active.length ? `${active.length} open or in progress` : 'No open tickets'}
      </p>
      {queues.map(({ key, label, count }) => (
        <Link key={key} to={ticketsLink({ status: 'active', view: 'all', queue: key })}
          className="grid grid-cols-[4rem_1fr_auto] items-center gap-3 px-1 min-h-11 text-sm rounded-lg hover:bg-raised hover:text-accent">
          {label}
          <span className="rounded-full bg-raised h-2 overflow-hidden">
            <span className="block h-full bg-accent rounded-full transition-[width] duration-300"
              style={{ width: `${100 * count / (active.length || 1)}%` }} />
          </span>
          <strong className="tabular-nums min-w-6 text-right">{count}</strong>
        </Link>
      ))}
    </Widget>
  );
}

function Onboarding() {
  const query = useHrMetrics();
  return (
    <Widget title="Onboarding" icon={UserPlus} to="/onboarding" query={query}>
      <div className="divide-y divide-border text-sm px-1">
        {[
          ['Pending requests', query.data?.pending_onboardings],
          ['Arranged this month', query.data?.arranged_this_month],
          ['Company assets allocated', query.data?.assets_allocated],
        ].map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 py-3 text-secondary">
            {label}<strong className="text-lg text-primary tabular-nums">{value ?? '—'}</strong>
          </div>
        ))}
      </div>
    </Widget>
  );
}

export default function ExecutiveOverview() {
  const { hasPermission } = useAuth();
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] xl:grid-cols-2 gap-4">
      {hasPermission('assets:read') && <><Fleet /><Fleet client /></>}
      {hasPermission('tickets:read') && <OpenTickets />}
      {hasPermission('onboarding:read') && <Onboarding />}
    </div>
  );
}
