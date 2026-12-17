import React, { useState, useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { controlClass } from '../ui/fieldStyles';

export default function SearchBar({ initialValue = '', onSearch, placeholder = 'Search by name, model, Asset ID or serial number…', label = 'Search', maxLength }) {
  const input = useRef(null);
  const [searchTerm, setSearchTerm] = useState(initialValue);
  const [previousValue, setPreviousValue] = useState(initialValue);

  // Keep a trailing space while typing multiple words. Reset the draft for
  // external URL changes, but don't move the cursor on our own updates.
  if (previousValue !== initialValue) {
    setPreviousValue(initialValue);
    if (searchTerm.trim() !== initialValue) setSearchTerm(initialValue);
  }

  // Debounce 300ms per PRD 6.2.1
  useEffect(() => {
    if (searchTerm.trim() === initialValue.trim()) return;
    const handler = setTimeout(() => {
      onSearch(searchTerm.trim());
    }, 300);

    return () => clearTimeout(handler);
  }, [searchTerm, initialValue, onSearch]);

  const handleClear = () => {
    setSearchTerm('');
    if (initialValue) onSearch('');
    input.current?.focus();
  };

  return (
    <div className="relative w-full">
      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-secondary">
        <Search className="w-4.5 h-4.5" />
      </div>
      <input
        ref={input}
        maxLength={maxLength}
        type="text"
        role="searchbox"
        aria-label={label}
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        placeholder={placeholder}
        className={`${controlClass()} px-10! h-11 bg-surface! shadow-xs`}
      />
      {searchTerm && (
        <button
          type="button"
          onClick={handleClear}
          className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-secondary hover:text-primary transition-colors cursor-pointer"
          aria-label="Clear search"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
