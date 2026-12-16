import React, { useEffect, useRef } from 'react';

/**
 * One style for every switch / filter-tab row in the app.
 *
 *   <SegmentedControl
 *     label="Inventory view"                       // accessible name
 *     value={view}
 *     onChange={setView}
 *     options={[{ value: 'assets', label: 'Assets' }, { value: 'bulk', label: 'Bulk items', count: 3 }]}
 *   />
 *
 * Renders a tablist with roving focus (arrow keys move between options).
 * It never wraps; on narrow screens it scrolls sideways without a visible
 * scrollbar.
 */
export default function SegmentedControl({ options, value, onChange, label, size = 'md', className = '' }) {
  const buttonsRef = useRef([]);
  const pad = size === 'sm' ? 'px-3 py-1 text-xs' : 'px-3.5 py-1.5 text-sm';

  const strip = useRef(null);
  const selectedIndex = options.findIndex(option => option.value === value);
  // Reveal deep-linked and keyboard-selected pills without scrolling the page.
  useEffect(() => {
    const row = strip.current;
    const button = buttonsRef.current[selectedIndex];
    if (!row || !button) return;
    const reveal = () => {
      if (row.scrollWidth <= row.clientWidth) return;
      const bounds = row.getBoundingClientRect();
      const item = button.getBoundingClientRect();
      if (item.left < bounds.left + 4 || item.right > bounds.right - 4) {
        row.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
      }
    };
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    return () => observer.disconnect();
  }, [selectedIndex, options.length]);

  const handleKeyDown = (event, index) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
      : (index + step + options.length) % options.length;
    onChange(options[next].value);
    buttonsRef.current[next]?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={strip}
      role="tablist"
      aria-label={label}
      className={`inline-flex min-w-0 max-w-full overflow-x-auto overscroll-x-contain scrollbar-none bg-surface/85 border border-border shadow-xs rounded-2xl p-1 gap-1 ${className}`}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => { buttonsRef.current[index] = el; }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`${pad} shrink-0 font-medium rounded-full focus-visible:-outline-offset-4 whitespace-nowrap transition-[color,background-color,transform] duration-150 active:scale-[0.97] cursor-pointer inline-flex items-center gap-1.5 ${
              selected
                ? 'bg-accent text-on-accent shadow-sm focus-visible:outline-on-accent'
                : 'text-secondary hover:text-primary hover:bg-raised active:bg-raised'
            }`}
          >
            {option.icon ? <option.icon className="w-4 h-4" aria-hidden="true" /> : null}
            {option.label}
            {option.count != null && (
              <span className={`text-[11px] px-1.5 rounded-full ${selected ? 'bg-on-accent/15' : 'bg-raised'}`}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
