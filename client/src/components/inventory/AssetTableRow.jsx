import React, { memo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Badge from '../ui/Badge';
import StatusPill from '../ui/StatusPill';
import WarrantyBadge from '../ui/WarrantyBadge';
import Pill from '../ui/Pill';
import { ChevronRight, MapPin, User } from 'lucide-react';
import { formatDate } from '../../utils/formatters';
import { onActivateKey } from '../../utils/a11y';
import SelectCheckbox from './SelectCheckbox';

// Columns that only appear on wider screens (kept in sync with AssetTable's
// header) so the table fits beside the sidebar without sideways scrolling.
const WIDE_ONLY = 'hidden 2xl:table-cell';
const FROM_XL = 'hidden xl:table-cell';
const FROM_LG = 'hidden lg:table-cell';

const stop = (e) => e.stopPropagation();

const AssetTableRow = memo(function AssetTableRow({ asset, selectable = false, selected = false, onToggleSelect }) {
  const navigate = useNavigate();
  const href = `/inventory/${asset.id}`;

  // The whole row opens the asset, except when the user is selecting text
  // (e.g. copying the serial number).
  const openAsset = () => {
    const selection = typeof window !== 'undefined' ? window.getSelection?.()?.toString() : '';
    if (selection) return;
    navigate(href);
  };

  return (
    <tr
      onClick={openAsset}
      onKeyDown={onActivateKey(() => navigate(href))}
      tabIndex={0}
      className={`${selected ? 'bg-accent/[0.06] hover:bg-accent/10' : 'hover:bg-accent/[0.035]'} transition-colors group cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2`}
    >
      {selectable && (
        // Clicking around the box selects too, never opens the asset.
        <td className="pl-2 pr-0 py-1.5 w-10" onClick={stop}>
          <SelectCheckbox
            checked={selected}
            onChange={() => onToggleSelect(asset.id)}
            label={`Select ${asset.name}${asset.serialNumber ? ` (${asset.serialNumber})` : ''}`}
          />
        </td>
      )}
      {/* Asset Name & Model */}
      <td className="px-2.5 py-3 max-w-[16rem] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Badge
            badgeChar={asset.categoryBadgeChar || asset.categoryName || '?'}
            color={asset.categoryColor}
            title={asset.categoryName || 'Category'}
            className="hidden sm:inline-flex"
          />
          <div className="min-w-0">
            <Link
              to={href}
              tabIndex={-1}
              onClick={stop}
              className="font-semibold text-primary group-hover:text-accent transition-colors block text-sm wrap-anywhere"
            >
              {asset.name}
              {asset.assetType === 'client' && (
                <Pill tone="accent" className="ml-2 uppercase tracking-wider align-middle">
                  Client
                </Pill>
              )}
            </Link>
            <span className="text-xs text-secondary block wrap-anywhere">{[asset.categoryName, asset.model, asset.assetType === 'client' && asset.clientName].filter(Boolean).join(' · ')}</span>
            <span className="block md:hidden text-xs font-mono wrap-anywhere mt-1 text-secondary select-all">
              {[asset.assetTag, asset.serialNumber].filter(Boolean).join(' · ')}
            </span>
            {/* Below lg the Assigned To column is hidden; the name shows here. */}
            <div className="sm:hidden mt-2"><StatusPill status={asset.status} /></div>
            {asset.status === 'in-use' && asset.assigneeName && (
              <span className="lg:hidden text-xs text-secondary flex items-center gap-1 min-w-0">
                <User className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{asset.assigneeName}</span>
              </span>
            )}
          </div>
        </div>
      </td>

      <td className="hidden md:table-cell px-2.5 py-3 max-w-48 text-xs font-mono wrap-anywhere">
        {asset.assetTag && <span className="block mb-1 font-semibold select-all">{asset.assetTag}</span>}
        <span className="text-secondary select-all">{asset.serialNumber || '—'}</span>
      </td>

      {/* Status Pill */}
      <td className="hidden sm:table-cell px-2.5 py-3 whitespace-nowrap">
        <StatusPill status={asset.status} />
      </td>

      {/* Warranty countdown */}
      <td className={`${FROM_XL} px-2.5 py-3 whitespace-nowrap`}>
        <WarrantyBadge expiryDate={asset.warrantyExpiryDate} />
      </td>

      {/* Location */}
      <td className={`${WIDE_ONLY} px-2.5 py-3 whitespace-nowrap text-sm text-secondary`}>
        {asset.location ? (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-secondary shrink-0" />
            <span className="whitespace-normal wrap-anywhere max-w-32">{asset.location}</span>
          </span>
        ) : (
          <span className="text-secondary italic">—</span>
        )}
      </td>

      {/* Assigned To */}
      <td className={`${FROM_LG} px-2.5 py-3 whitespace-nowrap text-sm text-secondary`}>
        {asset.status === 'in-use' && asset.assigneeName ? (
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-raised border border-border flex items-center justify-center text-secondary shrink-0">
              <User className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <span className="font-medium text-primary block truncate max-w-[130px]">{asset.assigneeName}</span>
              {asset.assigneeDepartment && (
                <span className="text-[11px] text-secondary block truncate max-w-[130px]">{asset.assigneeDepartment}</span>
              )}
            </div>
          </div>
        ) : (
          <span className="text-secondary italic">—</span>
        )}
      </td>

      {/* Assigned Date */}
      <td className={`${WIDE_ONLY} px-2.5 py-3 whitespace-nowrap text-xs text-secondary`}>
        {asset.status === 'in-use' && asset.assignedDate
          ? <time dateTime={asset.assignedDate}>{formatDate(asset.assignedDate)}</time>
          : <span className="text-secondary italic">—</span>}
      </td>

      {/* Actions */}
      <td className="hidden md:table-cell pr-3 py-3 text-right">
        <Link
          to={href}
          tabIndex={-1}
          onClick={stop}
          aria-label={`Open ${asset.name}`}
          title="Open details"
          className="inline-flex p-1.5 rounded-lg text-secondary group-hover:text-accent group-hover:bg-accent/10 transition"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </Link>
      </td>
    </tr>
  );
});

export default AssetTableRow;
