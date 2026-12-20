import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStock } from '../../hooks/useStock';
import Button from '../ui/Button';
import { controlClass } from '../ui/fieldStyles';
import EmptyState from '../ui/EmptyState';
import { SkeletonTable } from '../ui/Skeleton';
import StockItemModal from './StockItemModal';
import StockAssignModal from './StockAssignModal';
import StockDetailsModal from './StockDetailsModal';
import BulkItemsList from './BulkItemsList';
import { filterStockItems } from '../../utils/stock';
import { Package, Plus, Search } from 'lucide-react';

/**
 * Inventory's "Bulk items" view: things without serial numbers kept as a
 * count. `createOpen` / `onCreateClose` are driven by the page header's
 * "Add bulk item" button; `search` / `onSearchChange` filter by name.
 */
export default function BulkItemsView({ createOpen, onCreateOpen, onCreateClose, search, onSearchChange }) {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('assets:create');
  const canAssign = hasPermission('assets:assign');
  const stock = useStock({ initialLoad: true });
  const { items, loading, loaded, error, fetchItems, createItem, assignStock } = stock;

  const [openedId, setDetailsId] = useState(null);

  // Deep link (e.g. from global search): ?view=bulk&item=<id> opens that
  // item's details; closing them drops the parameter.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedItemId = searchParams.get('item');
  const detailsId = linkedItemId && /^\d+$/.test(linkedItemId) ? Number(linkedItemId) : openedId;
  const closeDetails = () => {
    setDetailsId(null);
    if (searchParams.has('item')) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('item');
        return next;
      }, { replace: true });
    }
  };
  const [assignItem, setAssignItem] = useState(null);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const [availability, setAvailability] = useState('all');
  const visibleItems = useMemo(() => filterStockItems(items, search, availability), [items, search, availability]);
  const noItemsYet = loaded && !loading && !error && items.length === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2 p-3 bg-surface border border-border rounded-2xl shadow-xs">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4.5 h-4.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search bulk items by name"
            placeholder="Search bulk items by name…"
            className={`${controlClass()} pl-10! pr-4! h-11`}
          />
        </div>
        <select aria-label="Stock availability" className={`${controlClass()} sm:w-auto! h-11`}
          value={availability} onChange={event => setAvailability(event.target.value)}>
          <option value="all">All stock levels</option>
          <option value="available">In stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
        </select>
      </div>

      {loaded && !error && <p role="status" className="text-xs text-secondary tabular-nums">{visibleItems.length} of {items.length} bulk item types</p>}
      {error && (
        <div role="alert" className="bg-danger/10 border border-danger/30 rounded-xl p-4 text-sm text-danger flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => fetchItems()} className="underline text-xs hover:text-primary cursor-pointer">Retry</button>
        </div>
      )}

      {(!loaded || loading) && items.length === 0 && !error ? (
        <SkeletonTable rows={4} />
      ) : noItemsYet ? (
        <EmptyState
          icon={Package}
          title="No bulk items yet"
          description="Items without serial numbers, like bags or cables, kept as a count. Assigning an item reduces the available quantity. Returning it increases the quantity."
        >
          {canCreate && (
            <Button onClick={onCreateOpen}>
              <Plus className="w-4 h-4" />
              <span>Add bulk item</span>
            </Button>
          )}
        </EmptyState>
      ) : !error && visibleItems.length === 0 ? (
        <EmptyState
          title="No bulk items match"
          description="Try another name or stock level."
          actionText="Clear filters"
          onAction={() => { onSearchChange(''); setAvailability('all'); }}
        />
      ) : !error && (
        <BulkItemsList
          items={visibleItems}
          canAssign={canAssign}
          onOpen={(item) => setDetailsId(item.id)}
          onAssign={setAssignItem}
        />
      )}

      <StockItemModal
        isOpen={createOpen}
        onClose={onCreateClose}
        onSave={createItem}
      />

      <StockAssignModal
        isOpen={Boolean(assignItem)}
        item={assignItem}
        onClose={() => setAssignItem(null)}
        onAssign={(payload, name) => assignStock(assignItem.id, payload, name)}
      />

      <StockDetailsModal
        isOpen={Boolean(detailsId)}
        itemId={detailsId}
        onClose={closeDetails}
        actions={stock}
      />
    </div>
  );
}
