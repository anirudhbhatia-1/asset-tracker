import React from 'react';
import { ChevronDown } from 'lucide-react';

// Size toolbar controls to their current label. The native select owns the
// entire hit area, keyboard interaction and the platform's option picker.
export default function FilterSelect({ label, value, options, onChange, active, icon: Icon }) {
  const selected = options.find(option => option.value === value);
  return (
    <label className={`relative inline-flex items-center justify-center min-w-0 max-w-full gap-1.5 max-sm:gap-1 min-h-9 max-sm:min-h-11 pointer-coarse:min-h-11 px-2.5 max-sm:px-1 rounded-lg text-[13px] max-sm:text-xs font-medium transition-colors focus-within:ring-2 focus-within:ring-accent ${active ? 'text-accent bg-accent/7' : 'text-primary hover:bg-base'}`}>
      {Icon && <Icon aria-hidden="true" className="size-4 shrink-0 text-secondary max-sm:hidden" />}
      <span aria-hidden="true" className="truncate">{selected?.shortLabel ? <><span className="hidden sm:inline">{selected.label}</span><span className="sm:hidden">{selected.shortLabel}</span></> : selected?.label}</span>
      <ChevronDown aria-hidden="true" className="size-3.5 max-sm:size-3 text-secondary shrink-0" />
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}
