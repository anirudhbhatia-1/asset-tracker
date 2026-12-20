import React, { useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import Button from '../ui/Button';
import { refreshMountedQueries } from '../../utils/queryCache';

export function DashboardRefresh() {
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setBusy(true);
    try {
      await refreshMountedQueries(key => /^(dashboard\/|assets\?|onboarding(?:$|\/)|tickets\?)/.test(key));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant="secondary" size="sm" disabled={busy} aria-busy={busy}
      aria-label="Refresh dashboard" title="Refresh dashboard" onClick={refresh}>
      <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
      <span className="hidden sm:inline">{busy ? 'Refreshing…' : 'Refresh'}</span>
    </Button>
  );
}

export function LoadError({ subject, retry }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-danger/5 px-3 py-2 text-sm text-primary">
      <AlertCircle className="size-4 text-danger shrink-0" aria-hidden="true" />
      <span className="flex-1 basis-32">Couldn’t load {subject}.</span>
      <Button variant="secondary" size="sm" onClick={retry}>Retry</Button>
    </div>
  );
}

export function PanelHeading({ id, icon: Icon, title, actions, count }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-4">
      <h2 id={id} className="flex items-center gap-2 font-semibold tracking-tight text-primary max-[360px]:text-sm">
        <Icon className="size-[18px] text-accent" aria-hidden="true" />
        {title}
        {count != null && <span className="text-xs font-medium tabular-nums rounded-md px-2 py-0.5 bg-accent/10 text-accent">{count}</span>}
      </h2>
      {actions}
    </div>
  );
}

export function QueueFilters({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-x-4 px-4 sm:px-5 border-b border-border">
      {options.map(option => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}
          className={`min-h-10 px-0.5 text-xs font-semibold border-b-2 transition-colors focus-visible:-outline-offset-2 ${option === value
            ? 'border-accent text-accent' : 'border-transparent text-secondary hover:text-primary hover:border-border'}`}>
          {option}
        </button>
      ))}
    </div>
  );
}
