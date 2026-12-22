import React, { useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import { controlClass } from '../ui/fieldStyles';

export function ConfirmDelete({ item, kind, onClose, onDelete }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      await onDelete(item);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not delete this ' + kind + '. Try again.');
      setBusy(false);
    }
  }
  return (
    <Modal isOpen fitViewport title={`Delete ${kind}?`} maxWidth="max-w-md" onClose={() => { if (!busy) onClose(); }}
      footer={<>
        <Button data-autofocus variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="danger" loading={busy} onClick={remove}>Delete {kind}</Button>
      </>}>
      <p className="text-sm wrap-anywhere">Deleting <strong>{item.name}</strong> is permanent.</p>
      {error && <p role="alert" className="text-sm text-danger mt-3 wrap-anywhere">{error}</p>}
    </Modal>
  );
}

export default function SettingsList({ items, title, label, searchText, failed, retry, loading, action, onAdd, children }) {
  const [query, setQuery] = useState('');
  const search = useRef(null);
  const words = query.trim().toLowerCase().split(/\s+/);
  const results = items.filter(item => {
    const text = searchText(item).toLowerCase();
    return words.every(word => text.includes(word));
  });
  const clear = () => {
    setQuery('');
    search.current?.focus();
  };

  return (
    <section className="@container bg-surface rounded-xl border border-border">
      <div className="grid grid-cols-[1fr_auto] items-center gap-3 p-3 @2xl:grid-cols-[1fr_minmax(12rem,21rem)_auto] @2xl:p-5">
        <div className="min-w-0">
          <h2 className="font-semibold text-primary text-base">{title}</h2>
          <p role="status" className="text-xs text-secondary tabular-nums mt-0.5">
            {loading ? 'Loading…' : failed && !items.length ? '' : `${results.length} of ${items.length} ${label}`}
          </p>
        </div>
        <div className="relative col-span-2 row-start-2 @2xl:col-span-1 @2xl:row-start-auto">
          <Search aria-hidden="true" className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-secondary" />
          <input ref={search} type="search" aria-label={`Search ${label}`} placeholder={`Search ${label}`}
            value={query} onChange={event => setQuery(event.target.value)}
            className={`${controlClass()} pl-9! h-10 pointer-coarse:h-11 max-sm:text-base!`} />
        </div>
        {onAdd && <Button onClick={onAdd} disabled={loading || !!failed} className="max-sm:px-2!">
          <Plus className="size-4" aria-hidden="true" />{action}
        </Button>}
      </div>
      {failed && <div role="alert" className="flex items-center justify-between gap-3 p-4 text-danger text-sm">
        Could not load {label}. {items.length > 0 && 'Showing the last available list.'}
        <Button variant="secondary" size="sm" onClick={() => retry()}>Retry</Button>
      </div>}
      {results.length ? (
        <ul aria-label={title} className="divide-y divide-border border-t border-border text-sm wrap-anywhere">
          {children(results)}
        </ul>
      ) : !failed && !loading && (
        <div className="border-t border-border text-center space-y-3 py-10 text-sm text-secondary">
          {query.trim() ? <><p>No matching {label}</p>
            <Button size="sm" variant="secondary" onClick={clear}>Clear search</Button></> : <p>No {label} yet.</p>}
        </div>
      )}
    </section>
  );
}
