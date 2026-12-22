import React from 'react';
import { Link } from 'react-router-dom';
import Badge from '../ui/Badge';
import StatusPill from '../ui/StatusPill';
import WarrantyBadge from '../ui/WarrantyBadge';
import Pill from '../ui/Pill';
import { ChevronRight, MapPin, Calendar, User } from 'lucide-react';
import { formatDate } from '../../utils/formatters';
import SelectCheckbox from './SelectCheckbox';

// With `onToggleSelect`, a checkbox sits over the card's top-left corner
// (beside the link, not inside it, so it never opens the asset).
export default function AssetCard({ asset, selectable = false, selected = false, onToggleSelect }) {
  const card = (
    <Link
      to={`/inventory/${asset.id}`}
      className={`group h-full bg-surface border rounded-2xl hover:border-accent hover:shadow-lg hover:shadow-accent/5 transition overflow-hidden flex flex-col ${selected ? 'border-accent ring-2 ring-accent/30' : 'border-border/80'}`}
    >
      <div className="p-4 flex-1 space-y-3">
        <div className={`flex items-start gap-2.5 ${selectable ? 'pl-9' : ''}`}>
          <Badge badgeChar={asset.categoryBadgeChar || asset.categoryName || '?'}
            color={asset.categoryColor} className="size-9! shrink-0 text-sm" />
          <div className="min-w-0">
            <h3 className="font-semibold text-primary mb-1 group-hover:text-accent transition-colors flex flex-wrap items-center gap-2">
              <span className="wrap-anywhere">{asset.name}</span>
              {asset.assetType === 'client' && (
                <Pill tone="accent" className="shrink-0 uppercase tracking-wider mt-0.5">
                  Client
                </Pill>
              )}
            </h3>
            <p className="text-xs text-secondary wrap-anywhere">{[asset.categoryName, asset.model, asset.assetType === 'client' && asset.clientName].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill status={asset.status} />
          <WarrantyBadge expiryDate={asset.warrantyExpiryDate} />
        </div>
        <div>
          {asset.assetTag && <div className="mb-1 wrap-anywhere text-xs font-mono font-semibold text-primary">{asset.assetTag}</div>}
          <div className="block wrap-anywhere text-xs font-mono text-secondary">
            {asset.serialNumber}
          </div>
        </div>

        {/* Purchase Date */}
        {asset.purchaseDate && <div className="flex items-center gap-1.5 text-xs text-secondary mt-2">
          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Purchased <time dateTime={asset.purchaseDate}>{formatDate(asset.purchaseDate)}</time></span>
        </div>}
      </div>

      {/* Footer: Location, Assignee, and Chevron */}
      <div className="px-4 py-2.5 bg-base/40 border-t border-border/40 flex items-center justify-between gap-3 text-xs">
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-secondary truncate">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{asset.location || 'No location'}</span>
          </div>
          
          {asset.status === 'in-use' && (asset.assignee?.name || asset.assigneeName) && (
            <div className="flex items-center gap-1.5 text-primary truncate">
              <User className="w-3.5 h-3.5 shrink-0 text-info-blue" />
              <span className="truncate">{asset.assignee?.name || asset.assigneeName}</span>
            </div>
          )}
          {asset.status === 'in-use' && asset.assignedDate && (
            <div className="text-secondary truncate">
              Assigned <time dateTime={asset.assignedDate}>{formatDate(asset.assignedDate)}</time>
            </div>
          )}
        </div>
        
        <div className="w-7 h-7 rounded-full bg-surface flex items-center justify-center shrink-0 text-secondary group-hover:text-accent group-hover:bg-accent/10 transition-colors">
          <ChevronRight className="w-4 h-4" />
        </div>
      </div>
    </Link>
  );

  if (!selectable) return card;
  return (
    <div className="relative min-w-0">
      {card}
      <SelectCheckbox
        checked={selected}
        onChange={() => onToggleSelect(asset.id)}
        label={`Select ${asset.name}${asset.serialNumber ? ` (${asset.serialNumber})` : ''}`}
        className="absolute top-2 left-2 md:top-4 md:left-4 bg-surface/80"
      />
    </div>
  );
}
