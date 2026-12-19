import React, { useState } from 'react';
import { Search } from 'lucide-react';
import Button from '../ui/Button';
import { controlClass } from '../ui/fieldStyles';

export default function SettingsList({ items, label, searchText, failed, retry, children }) {
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/);
  const results = items.filter(item => {
    const text = searchText(item).toLowerCase();
    return words.every(word => text.includes(word));
  });
  return (
    <div className="space-y-4">
      {failed && (
        <div role="alert" className="flex items-center justify-between gap-3 p-3 rounded-xl bg-danger/10 text-danger text-sm">
          Could not load {label}. {items.length > 0 && 'Showing the last available list.'}
          <Button variant="secondary" size="sm" onClick={() => retry()}>Retry</Button>
        </div>
      )}
      {items.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-0 flex-1 basis-48 max-w-md">
            <Search aria-hidden="true" className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" />
            <input type="search" aria-label={`Search ${label}`} placeholder={`Search ${label}`}
              value={query} onChange={event => setQuery(event.target.value)}
              className={`${controlClass()} pl-10! h-11 bg-surface! max-sm:text-[length:1rem]!`} />
          </div>
          <span role="status" className="text-xs text-secondary tabular-nums">{results.length} of {items.length} {label}</span>
        </div>
      ) : !failed && <p className="text-sm text-secondary">No {label} yet.</p>}
      {results.length ? children(results) : items.length > 0 && (
        <div className="text-center space-y-3 p-6 rounded-xl border border-dashed border-border text-sm">
          <p>No matching {label}</p>
          <Button size="sm" variant="secondary" onClick={() => setQuery('')}>Clear search</Button>
        </div>
      )}
    </div>
  );
}
