import React from 'react';
import FilterStrip from '../ui/FilterStrip';
import Badge from '../ui/Badge';
import useLocations from '../../hooks/useLocations';
import { STATUS_OPTIONS, WARRANTY_OPTIONS } from './filterOptions';

export default function FilterToolbar({
  categories = [],
  selectedCategoryId = 'all',
  onSelectCategory,
  selectedStatus = 'all',
  onSelectStatus,
  selectedLocation = 'all',
  onSelectLocation,
  selectedWarranty = 'all',
  onSelectWarranty,
}) {
  const { locations } = useLocations();
  const safeCategories = Array.isArray(categories) ? categories : [];

  return (
    <div className="bg-surface border border-border rounded-2xl p-3 sm:px-4 space-y-2 shadow-xs">
      <FilterStrip label="Asset categories" value={selectedCategoryId}>
        <button
          type="button"
          aria-pressed={selectedCategoryId === 'all'}
          onClick={() => onSelectCategory('all')}
          className={`px-3 py-2 rounded-full text-xs font-medium transition duration-150 active:scale-[0.97] shrink-0 cursor-pointer ${
            selectedCategoryId === 'all'
              ? 'bg-accent text-on-accent shadow-sm ring-2 ring-accent/30 font-semibold'
              : 'bg-surface text-secondary border border-border hover:bg-raised/70 hover:text-primary active:bg-raised'
          }`}
        >
          All Categories
        </button>

        {safeCategories.map((cat) => {
          const isActive = String(selectedCategoryId) === String(cat.id);
          return (
            <button
              key={cat.id}
              aria-pressed={isActive}
              type="button"
              onClick={() => onSelectCategory(cat.id)}
              className={`px-3 py-2 rounded-full text-xs font-medium transition duration-150 active:scale-[0.97] shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'bg-accent text-on-accent shadow-sm ring-2 ring-accent/30 font-semibold'
                  : 'bg-surface text-secondary border border-border hover:bg-raised/70 hover:text-primary active:bg-raised'
              }`}
            >
              <Badge badgeChar={cat.badgeChar || cat.name} color={cat.color} className="!w-4 !h-4 !text-[9px]" />
              <span>{cat.name}</span>
            </button>
          );
        })}
      </FilterStrip>

      {/* Bottom row: Status, Location, Warranty dropdowns (clearing lives in the active-filters row) */}
      <div className="pt-2 border-t border-border/50 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Status Dropdown */}
          <div className="grid min-w-0 grid-cols-[4rem_1fr] sm:grid-cols-1 xl:grid-cols-[auto_1fr] items-center gap-1.5">
            <label htmlFor="status-filter" className="text-secondary font-medium">
              Status
            </label>
            <select
              id="status-filter"
              value={selectedStatus}
              onChange={(e) => onSelectStatus(e.target.value)}
              className="min-w-0 w-full bg-base border border-border rounded-lg px-2.5 py-1.5 text-primary focus:outline-none focus:ring-1 focus:ring-accent text-xs cursor-pointer"
            >
              <option value="all">All Statuses</option>
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          {/* Location Dropdown */}
          <div className="grid min-w-0 grid-cols-[4rem_1fr] sm:grid-cols-1 xl:grid-cols-[auto_1fr] items-center gap-1.5">
            <label htmlFor="location-filter" className="text-secondary font-medium">
              Location
            </label>
            <select
              id="location-filter"
              value={selectedLocation}
              onChange={(e) => onSelectLocation(e.target.value)}
              className="min-w-0 w-full bg-base border border-border rounded-lg px-2.5 py-1.5 text-primary focus:outline-none focus:ring-1 focus:ring-accent text-xs cursor-pointer"
            >
              <option value="all">All Locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.name}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          {/* Warranty Dropdown */}
          <div className="grid min-w-0 grid-cols-[4rem_1fr] sm:grid-cols-1 xl:grid-cols-[auto_1fr] items-center gap-1.5">
            <label htmlFor="warranty-filter" className="text-secondary font-medium">
              Warranty
            </label>
            <select
              id="warranty-filter"
              value={selectedWarranty}
              onChange={(e) => onSelectWarranty(e.target.value)}
              className="min-w-0 w-full bg-base border border-border rounded-lg px-2.5 py-1.5 text-primary focus:outline-none focus:ring-1 focus:ring-accent text-xs cursor-pointer"
            >
              <option value="all">All Warranty</option>
              {WARRANTY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
