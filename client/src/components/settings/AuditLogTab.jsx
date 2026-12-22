import React, { useId, useState } from 'react';
import { ArrowRight, ChevronDown, History, RefreshCw, Search, X } from 'lucide-react';
import useAuditLog from '../../hooks/useAuditLog';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { AUDIT_EVENT_GROUPS, auditChangeRows, auditGroupOf, describeAuditEvent } from '../../utils/auditText';
import { formatDateTime } from '../../utils/formatters';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Field, { Input, Select } from '../ui/Field';
import Pill from '../ui/Pill';
import { controlClass } from '../ui/fieldStyles';

const GROUP_STYLES = {
  roles: { label: 'Roles', tone: 'purple' },
  access: { label: 'Login access', tone: 'info' },
  passwords: { label: 'Password', tone: 'warning' },
  data: { label: 'Data', tone: 'success' },
  people: { label: 'People', tone: 'neutral' },
  other: { label: 'Other', tone: 'neutral' },
};

function GroupPill({ eventType }) {
  const style = GROUP_STYLES[auditGroupOf(eventType)] || GROUP_STYLES.other;
  return <Pill tone={style.tone}>{style.label}</Pill>;
}

// Old → new values for one event; nothing when the event carries none.
function ChangeDetails({ event, id }) {
  const rows = auditChangeRows(event);
  return (
    <div id={id} className="mt-3 rounded-xl border border-border bg-base/60 p-3 text-xs">
      {rows.length === 0 ? (
        <p className="text-secondary">No further details were recorded for this event.</p>
      ) : (
        <dl className="space-y-2">
          {rows.map((row) => (
            <div key={row.key} className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-1 sm:gap-3">
              <dt className="font-semibold text-secondary">{row.label}</dt>
              <dd className="text-primary flex flex-wrap items-center gap-1.5 break-all">
                {row.from !== null && (
                  <>
                    <span className="line-through decoration-danger/60 text-secondary">{row.from}</span>
                    <ArrowRight className="w-3 h-3 text-secondary shrink-0" aria-label="changed to" />
                  </>
                )}
                <span>{row.to ?? '—'}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-2 text-[11px] text-secondary">Event type: <code>{event.eventType}</code></p>
    </div>
  );
}

function DetailsToggle({ expanded, onToggle, controls, sentence }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      aria-label={`${expanded ? 'Hide' : 'Show'} details: ${sentence}`}
      className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline px-2 min-h-10 pointer-coarse:min-h-11 rounded-lg cursor-pointer whitespace-nowrap"
    >
      Details
      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );
}

export default function AuditLogTab() {
  const fieldId = useId();
  const [group, setGroup] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const pendingQuery = useDebouncedValue(search.trim(), 300);
  const q = search.trim() ? pendingQuery : '';
  const waiting = q !== search.trim();
  const [expanded, setExpanded] = useState(() => new Set());

  const dateRangeInvalid = Boolean(from && to && from > to);
  const { events, loading, refreshing, loadingMore, hasMore, error, refresh, loadMore } = useAuditLog({
    group, from, to, q, enabled: !dateRangeInvalid && !waiting,
  });

  const toggle = (id) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const filtered = group !== 'all' || from || to || search.trim();
  const resetFilters = () => {
    setGroup('all');
    setFrom('');
    setTo('');
    setSearch('');
    setExpanded(new Set());
  };

  return (
    <section className="@container bg-surface rounded-xl border border-border">
      <div className="flex items-center justify-between gap-3 px-3 @2xl:px-5 pt-3">
        <h2 className="text-base font-semibold text-primary">Access history</h2>
        <button type="button" disabled={loading || refreshing || dateRangeInvalid || waiting || loadingMore}
          aria-label="Refresh access history" title="Refresh" onClick={refresh}
          className="grid place-items-center size-11 rounded-lg text-secondary hover:bg-raised cursor-pointer disabled:opacity-60">
          <RefreshCw className={`size-4 ${!dateRangeInvalid && (loading || refreshing) ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>
      <div className="p-3 @2xl:px-5 grid grid-cols-1 @[340px]:grid-cols-2 @4xl:grid-cols-[1.4fr_1.2fr_1fr_1fr] gap-3">
        <div className="space-y-1.5 col-span-full @4xl:col-span-1">
          <label htmlFor={`${fieldId}-q`} className="block text-sm font-medium text-primary">Search people</label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />
            <input
              id={`${fieldId}-q`}
              type="search"
              maxLength={100}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Actor or affected person"
              className={`${controlClass(false)} min-w-0 pl-9!`}
            />
          </div>
        </div>
        <Field id={`${fieldId}-group`} label="Event type" className="col-span-full @4xl:col-span-1">
          <Select value={group} onChange={(e) => setGroup(e.target.value)} className="min-w-0 max-w-full">
            {AUDIT_EVENT_GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </Select>
        </Field>
        <Field id={`${fieldId}-from`} label="From" className="min-w-0">
          <Input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className="min-w-0 max-w-full"
          />
        </Field>
        <Field id={`${fieldId}-to`} label="To" className="min-w-0">
          <Input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="min-w-0 max-w-full"
          />
        </Field>
        {filtered && (
          <div className="col-span-full flex items-center justify-between gap-2">
            {dateRangeInvalid ? (
              <p role="alert" className="text-xs text-danger">The “From” date is after the “To” date.</p>
            ) : <span />}
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              <X className="w-3.5 h-3.5" aria-hidden="true" /> Clear filters
            </Button>
          </div>
        )}
      </div>

      {!dateRangeInvalid && (
        <>
          {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm text-danger">
            {events.length ? 'Refresh failed. Showing the last loaded history.' : error}
            <Button variant="secondary" size="sm" onClick={refresh}>Try again</Button>
          </div>}
          {waiting || loading ? (
            <p role="status" className="border-t border-border py-8 text-center text-sm text-secondary">Loading history…</p>
          ) : events.length === 0 ? !error && (
            <EmptyState icon={History} title={filtered ? 'No matching events' : 'No history yet'}
              description={filtered ? 'Try a different search or date range.' : 'Changes to roles and access will appear here.'} />
          ) : (
            <>
              <ul aria-label="Access history" aria-busy={refreshing} className="border-t border-border divide-y divide-border">
                {events.map(event => {
                  const sentence = describeAuditEvent(event);
                  const isOpen = expanded.has(event.id);
                  const detailsId = `${fieldId}-event-${event.id}`;
                  return (
                    <li key={event.id} className="px-3 py-3 @2xl:px-5 wrap-anywhere hover:bg-base/50 transition-colors">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] @2xl:grid-cols-[11rem_7rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
                        <time dateTime={event.createdAt} className="text-xs text-secondary tabular-nums">{formatDateTime(event.createdAt)}</time>
                        <div><GroupPill eventType={event.eventType} /></div>
                        <p className="text-sm text-primary @max-2xl:col-span-2">{sentence}</p>
                        <DetailsToggle expanded={isOpen} onToggle={() => toggle(event.id)} controls={detailsId} sentence={sentence} />
                      </div>
                      {isOpen && <ChangeDetails event={event} id={detailsId} />}
                    </li>
                  );
                })}
              </ul>
              <div className="flex items-center justify-between border-t border-border p-4 gap-2">
                <span role="status" className="text-xs text-secondary">{events.length} {events.length === 1 ? 'event' : 'events'} shown</span>
                {hasMore && <Button size="sm" variant="secondary" onClick={loadMore} disabled={refreshing} loading={loadingMore}>Load more</Button>}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
