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

export default function SegmentedControl({ options, value, onChange, label, panelId, size = 'md', underline = false, className = '' }) {
  const buttonsRef = useRef([]);
  const pad = size === 'sm' ? 'px-3 py-1 text-xs' : 'px-3 py-1.5 text-sm';

  const frame = underline ? 'gap-x-4 sm:gap-x-6' : 'bg-base border border-border rounded-lg p-0.5 gap-0.5';
  const shape = underline ? 'py-3 text-[13px] border-b-2' : `${pad} grow rounded-md`;
  const selectedStyle = underline ? 'text-accent border-accent' : 'bg-surface text-primary shadow-xs ring-1 ring-border';
  const idleStyle = underline ? 'border-transparent text-secondary hover:text-primary' : 'text-secondary hover:text-primary hover:bg-surface/60';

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
      className={`segments inline-flex flex-wrap min-w-0 max-w-full ${frame} ${className}`}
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
            className={`${shape} justify-center min-w-0 font-medium focus-visible:-outline-offset-2 transition-colors duration-150 cursor-pointer inline-flex items-center gap-1.5 ${selected ? selectedStyle : idleStyle}`}
          >
            {option.icon ? <option.icon className="w-4 h-4" aria-hidden="true" /> : null}
            {option.label}
            {option.count != null && (
              <span className={`text-xs tabular-nums ${selected ? 'text-accent' : 'text-secondary'}`}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
