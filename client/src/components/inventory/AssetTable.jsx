import React from 'react';
import AssetTableRow from './AssetTableRow';
import { SkeletonTable } from '../ui/Skeleton';
import EmptyState from '../ui/EmptyState';
import { ChevronUp, ChevronDown, ArrowUpDown } from 'lucide-react';
import { selectionState } from '../../utils/assetSelection';
import SelectCheckbox from './SelectCheckbox';

// Lower-priority columns drop out on narrower screens so the table fits
// beside the sidebar without sideways scrolling (see AssetTableRow): below
// lg the category badge and assignee move into the name cell.
const WIDE_ONLY = 'hidden 2xl:table-cell';
const FROM_XL = 'hidden xl:table-cell';
const FROM_LG = 'hidden lg:table-cell';

// With `selectedIds` (a Set) and `onToggleSelect(id)` / `onSelectMany(ids,
// checked)`, rows get selection checkboxes and the header a "select all on
// this page" box.
export default function AssetTable({ assets = [], loading = false, sortField, sortDirection, onSort, onClearFilters, selectedIds = null, onToggleSelect, onSelectMany }) {
  const selectable = Boolean(selectedIds && onToggleSelect);
  const renderSortIcon = (field) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-secondary opacity-50 group-hover/th:opacity-100 transition-opacity" />;
    }
    return sortDirection === 'asc' ? (
      <ChevronUp className="w-3.5 h-3.5 text-accent" />
    ) : (
      <ChevronDown className="w-3.5 h-3.5 text-accent" />
    );
  };

  // Sortable column header: the button carries the keyboard interaction and
  // aria-sort announces the current order to screen readers.
  const renderSortableHeader = (field, label, extraClass = '') => (
    <th
      key={field}
      scope="col"
      aria-sort={sortField === field ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`${extraClass} px-2.5 py-3 hover:text-primary transition-colors`}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className="group/th flex items-center gap-1.5 font-semibold cursor-pointer rounded whitespace-nowrap"
      >
        <span>{label}</span>
        {renderSortIcon(field)}
      </button>
    </th>
  );

  const visibleIds = assets.map(a => a.id);
  const headerState = selectable ? selectionState(selectedIds, visibleIds) : 'none';

  // The skeleton is only for the first load; a reload keeps the rows.
  if (loading && assets.length === 0) {
    return <SkeletonTable rows={8} />;
  }

  if (assets.length === 0) {
    return (
      <EmptyState
        title="No assets matching criteria"
        description="We couldn't find any hardware inventory items with the selected search terms or filters."
        actionText="Clear All Filters"
        onAction={onClearFilters}
      />
    );
  }

  return (
    <div className="w-full bg-surface rounded-2xl border border-border overflow-hidden shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <caption className="sr-only">Hardware assets. Select a row to open the asset. Column headers with sort buttons reorder the list.</caption>
          <thead>
            <tr className="bg-raised border-b border-border text-xs font-semibold text-secondary select-none">
              {selectable && (
                <th scope="col" className="pl-2 pr-0 py-1.5 w-10">
                  <SelectCheckbox
                    checked={headerState === 'all'}
                    indeterminate={headerState === 'some'}
                    onChange={(checked) => onSelectMany?.(visibleIds, checked)}
                    label={`Select all ${visibleIds.length} assets on this page`}
                  />
                </th>
              )}
              {renderSortableHeader('name', 'Asset')}
              {renderSortableHeader('assetTag', 'Asset ID / Serial', 'hidden md:table-cell')}
              {renderSortableHeader('status', 'Status', 'hidden sm:table-cell')}
              {renderSortableHeader('warrantyExpiryDate', 'Warranty', FROM_XL)}
              {renderSortableHeader('location', 'Location', WIDE_ONLY)}
              {renderSortableHeader('assigneeName', 'Assigned To', FROM_LG)}
              {renderSortableHeader('assignedDate', 'Assigned Date', WIDE_ONLY)}

              <th scope="col" className="hidden md:table-cell px-2 py-3 text-right"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60 bg-surface/40">
            {assets.map((asset) => (
              <AssetTableRow
                key={asset.id}
                asset={asset}
                selectable={selectable}
                selected={selectable && selectedIds.has(asset.id)}
                onToggleSelect={onToggleSelect}
              />
            ))}
          </tbody>
        </table>
      </div>

    </div>
  );
}
