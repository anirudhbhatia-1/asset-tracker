import React from 'react';
import { Link } from 'react-router-dom';
import { Package, ExternalLink } from 'lucide-react';
import StatusPill from '../ui/StatusPill';
import Card, { CardHeader } from '../ui/Card';

export default function LinkedAccessoriesCard({ childAssets: items, parentAsset, backTo }) {
  // parentAsset = the parent this asset belongs to (if this IS a sub-asset)
  if (parentAsset && parentAsset.id) {
    return (
      <div className="bg-surface border border-accent/30 rounded-xl p-5 shadow-sm flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent shrink-0">
          <Package className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-secondary uppercase tracking-wider">Belongs to Parent Asset</p>
          <Link
            state={{ from: backTo }} to={`/inventory/${parentAsset.id}`}
            className="text-sm wrap-anywhere font-semibold text-accent hover:underline inline-flex items-center gap-1 mt-1"
          >
            <span>{parentAsset.name || 'Open parent asset'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
          <p className="text-xs text-secondary mt-1">
            {['retired', 'returned'].includes(parentAsset.status)
              ? 'The parent device is no longer in service. Manage this accessory here.'
              : 'Manage assignments and returns from the parent device.'}
          </p>
        </div>
      </div>
    );
  }

  if (!items || items.length === 0) return null;

  return (
    <Card>
      <CardHeader
        icon={Package}
        level={3}
        title={`Linked Accessories (${items.length})`}
        actions={<span className="text-xs text-secondary font-medium">Sub-assets</span>}
      />

      <div className="divide-y divide-border/60">
        {items.map((sub) => (
          <Link
            key={sub.id}
            state={{ from: backTo }} to={`/inventory/${sub.id}`}
            className="flex items-center gap-3 px-4 sm:px-6 py-3.5 hover:bg-raised/30 transition-colors group"
          >
            <div className="w-8 h-8 rounded-lg bg-base border border-border flex items-center justify-center text-secondary group-hover:text-accent group-hover:border-accent/40 transition-colors shrink-0">
              <Package className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-primary group-hover:text-accent transition-colors wrap-anywhere">
                {sub.name}
              </div>
              <div className="text-xs wrap-anywhere text-secondary font-mono mt-0.5">
                {[sub.assetTag, sub.serialNumber, sub.model].filter(Boolean).join(' · ')}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-secondary wrap-anywhere">
                <StatusPill status={sub.status} />
                <span>{sub.assetType === 'client' ? sub.clientName || 'Client' : 'Company'}</span>
                {sub.assigneeName && <span>{sub.assigneeName}</span>}
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-secondary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
          </Link>
        ))}
      </div>
    </Card>
  );
}
