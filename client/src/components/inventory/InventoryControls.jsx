import React from 'react';
import { ArrowDownWideNarrow, ChevronLeft, ChevronRight, List, LayoutGrid } from 'lucide-react';
import { SORT_FIELDS, sortLabel } from '../../utils/inventoryView';

export function LayoutSwitch({ value, onChange }) {
  return (
    <div role="group" aria-label="Asset layout" className="inline-flex rounded-xl border border-border p-1 bg-base/60 gap-1">
      {[[List, 'list', 'List view'], [LayoutGrid, 'grid', 'Grid view']].map(([Icon, mode, label]) => (
        <button key={mode} type="button" title={label} aria-label={label} aria-pressed={value === mode}
          onClick={() => onChange(mode)}
          className={`grid place-items-center size-8 rounded-lg transition-colors ${value === mode ? 'bg-surface text-accent ring-1 ring-border shadow-sm' : 'text-secondary hover:text-primary'}`}>
          <Icon className="size-[18px]" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

export function SortControl({ field, direction, onSort }) {
  return (
    <label className="relative inline-flex min-w-11 justify-center items-center gap-1.5 min-h-9 rounded-lg px-2 hover:bg-raised focus-within:ring-2 focus-within:ring-accent text-secondary text-xs">
      <ArrowDownWideNarrow className="size-4" aria-hidden="true" />
      <span className="hidden sm:inline">{sortLabel(field, direction)}</span>
      <span className="hidden min-[440px]:inline sm:hidden">Sort</span>
      <select className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" value={`${field}:${direction}`}
        aria-label="Sort assets" onChange={e => onSort(...e.target.value.split(':'))}>
        {SORT_FIELDS.flatMap(key => ['asc', 'desc'].map(order => (
          <option key={key + order} value={`${key}:${order}`}>{sortLabel(key, order)}</option>
        )))}
      </select>
    </label>
  );
}

export function Pagination({ page, pages, onPage }) {
  if (pages <= 1) return null;
  const style = 'grid size-9 place-items-center rounded-lg border border-border bg-surface text-primary hover:bg-raised disabled:opacity-40';
  return (
    <div role="group" aria-label="Inventory pages" className="flex items-center justify-center gap-1 sm:gap-2 text-xs font-medium text-secondary tabular-nums">
      <button type="button" className={style} disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
        <ChevronLeft className="size-4" />
      </button>
      <label className="relative text-center min-w-11 rounded-lg hover:bg-raised focus-within:ring-2 focus-within:ring-accent py-2 px-1">
        {page} / {pages}
        <select className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" aria-label="Go to page"
          value={page} onChange={event => onPage(Number(event.target.value))}>
          {Array.from({length: pages}, (_, i) => <option key={i} value={i+1}>Page {i+1}</option>)}
        </select>
      </label>
      <button type="button" className={style} disabled={page === pages} onClick={() => onPage(page + 1)} aria-label="Next page">
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}
