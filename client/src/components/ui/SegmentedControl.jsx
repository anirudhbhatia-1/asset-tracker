import React, { useRef } from 'react';

// Tabs switch panels. Filters and mutually exclusive settings use radio semantics.
export function SegmentPanel({ id, value, children, className = '' }) {
  return (
    <div id={id} role={id ? 'tabpanel' : undefined} aria-labelledby={id ? `${id}-${value}` : undefined}
      tabIndex={id ? 0 : undefined} className={className}>
      {children}
    </div>
  );
}

export default function SegmentedControl({ options, value, onChange, label, panelId, size = 'md', className = '' }) {
  const buttonsRef = useRef([]);
  const pad = size === 'sm' ? 'px-3 py-1 text-xs' : 'px-3 py-1.5 text-sm';

  const handleKeyDown = (event, index) => {
    const vertical = ['ArrowUp', 'ArrowDown'].includes(event.key);
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key) && (panelId || !vertical)) return;
    event.preventDefault();
    const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
      : (index + step + options.length) % options.length;
    onChange(options[next].value);
    buttonsRef.current[next]?.focus({ preventScroll: true });
  };

  return (
    <div
      role={panelId ? 'tablist' : 'radiogroup'}
      aria-label={label}
      className={`segments inline-flex flex-wrap min-w-0 max-w-full bg-surface/85 border border-border shadow-xs rounded-2xl p-1 gap-1 ${className}`}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => { buttonsRef.current[index] = el; }}
            type="button"
            id={panelId ? `${panelId}-${option.value}` : undefined}
            role={panelId ? 'tab' : 'radio'}
            aria-controls={panelId}
            aria-checked={panelId ? undefined : selected}
            aria-selected={panelId ? selected : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`${pad} grow justify-center min-w-0 font-medium rounded-xl focus-visible:-outline-offset-4 text-center transition-[color,background-color,transform] duration-150 active:scale-[0.97] cursor-pointer inline-flex items-center gap-1.5 ${
              selected
                ? 'bg-accent text-on-accent shadow-sm shadow-accent/20 focus-visible:outline-on-accent'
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
