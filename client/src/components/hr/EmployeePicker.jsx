import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPeopleMatcher } from '../../utils/peopleSearch';
import { ChevronRight, Search, Users, X } from 'lucide-react';
import { getInitials } from '../../utils/initials';
import { controlClass } from '../ui/fieldStyles';

export function Identity({ person }) {
  return (
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-accent/10 text-xs font-semibold text-accent">
        {getInitials(person.name)}
      </span>
      <div className="min-w-0 text-left wrap-anywhere">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-semibold text-primary">{person.name}</span>
          {person.department && <span className="text-xs text-secondary">{person.department}</span>}
        </div>
        <div className="mt-0.5 text-xs text-secondary">{person.email}</div>
      </div>
    </div>
  );
}

const PAGE_SIZE = 50;

export default function EmployeePicker({ people, query, setQuery, choose, renderMeta, emptyHint, inputId, error, focusOnOpen = true }) {
  const generated = useId();
  const id = inputId || generated;
  const openFocused = useRef(focusOnOpen);
  const input = useRef(null);
  const list = useRef(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [active, setActive] = useState(0);
  const results = useMemo(() => {
    const matches = createPeopleMatcher(query);
    return people.filter(person => matches(person.name, person.email, person.department));
  }, [people, query]);

  useEffect(() => {
    if (openFocused.current && !window.matchMedia('(pointer: coarse)').matches) input.current?.focus();
  }, []);

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, query]);

  const search = value => {
    setQuery(value);
    setActive(0);
    setLimit(PAGE_SIZE);
  };
  const handleKey = e => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') e.preventDefault();
    if (!results[active]) return;
    if (e.key === 'Enter') {
      choose(results[active].id);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (active + 1 === limit && e.key === 'ArrowDown') setLimit(limit + PAGE_SIZE);
      setActive(Math.max(0, Math.min(results.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold text-primary">Choose an employee</label>
        <span role="status" className="text-xs text-secondary tabular-nums">
          {results.length} {results.length === 1 ? 'person' : 'people'}
        </span>
      </div>
      <div className="relative">
        <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />
        <input ref={input} id={id} role="combobox" autoComplete="off" aria-autocomplete="list"
          aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
          aria-controls={`${id}-list`} aria-expanded={results.length > 0}
          aria-activedescendant={results[active] ? `${id}-row-${active}` : undefined}
          placeholder="Name, email or department" value={query} onChange={e => search(e.target.value)}
          onKeyDown={handleKey} className={`${controlClass()} h-11 px-9! max-sm:text-[length:1rem]!`} />
        {query && (
          <button type="button" onClick={() => { search(''); input.current.focus(); }}
            aria-label="Clear search" className="absolute right-0 top-0 size-11 grid place-items-center text-secondary cursor-pointer">
            <X className="size-4" />
          </button>
        )}
      </div>
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-danger">{error}</p>}
      <div className="h-[clamp(8rem,42dvh,22rem)] overflow-y-auto overscroll-contain -mx-1 px-1"
        onScroll={e => {
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
          if (results.length > limit && scrollHeight - scrollTop - clientHeight < 150) setLimit(limit + PAGE_SIZE);
        }}>
        <ul id={`${id}-list`} role="listbox" ref={list} aria-label="Employees" className="space-y-1">
          {results.slice(0, limit).map((person, i) => {
            const meta = renderMeta?.(person);
            return (
              <li key={person.id} role="option" aria-setsize={results.length} aria-posinset={i + 1} aria-selected={i === active} id={`${id}-row-${i}`}
                onClick={() => choose(person.id)}
                className={`flex items-center gap-2 rounded-xl border p-2.5 cursor-pointer transition-colors ${i === active
                  ? 'bg-accent/5 border-accent/30' : 'border-transparent hover:bg-base hover:border-border'}`}>
                <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
                  <Identity person={person} />
                  {meta}
                </div>
                <ChevronRight aria-hidden="true" className={`size-4 shrink-0 ${i === active ? 'text-accent' : 'text-secondary'}`} />
              </li>
            );
          })}
        </ul>
        {!results.length && (
          <div className="text-center text-sm text-secondary py-6 space-y-2">
            <Users aria-hidden="true" className="mx-auto size-6" />
            <p className="font-medium text-primary">{people.length ? 'No matching employees' : 'No eligible employees'}</p>
            <p>{people.length ? 'Try a shorter name or a different department.' : emptyHint}</p>
          </div>
        )}
      </div>
    </div>
  );
}
