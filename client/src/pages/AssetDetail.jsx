import React, { useState, useEffect } from 'react';
import { useParams, Link, useLocation } from 'react-router-dom';
import { getReferrer } from '../utils/navHistory';
import useAsset from '../hooks/useAsset';
import { useAuth } from '../context/AuthContext';
import SpecsProfile from '../components/asset-detail/SpecsProfile';
import HistoryTimeline from '../components/asset-detail/HistoryTimeline';
import AssigneeCard from '../components/asset-detail/AssigneeCard';
import LifecycleActions from '../components/asset-detail/LifecycleActions';
import HoldersCard from '../components/asset-detail/HoldersCard';
import AuditFindingsCard from '../components/asset-detail/AuditFindingsCard';
import LinkedAccessoriesCard from '../components/asset-detail/LinkedAccessoriesCard';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import { ArrowLeft, RefreshCw, PackageX } from 'lucide-react';
import { getChildAssets, getAssetTickets } from '../api/assetsApi';

export default function AssetDetail() {
  const { id } = useParams();
  const location = useLocation();
  // "Back to Hardware Inventory" returns to the inventory with the filters
  // the user had (passed as state.from by a link, or the page they came
  // from); otherwise the plain inventory.
  const [inventoryBackTo] = useState(() => {
    const from = location.state?.from;
    if (typeof from === 'string' && from.startsWith('/inventory') && !/^\/inventory\/./.test(from)) return from;
    const referrer = getReferrer(location);
    return referrer?.pathname === '/inventory' ? `/inventory${referrer.search}` : '/inventory';
  });
  const {
    asset,
    loading,
    refreshing,
    error,
    refresh,
    updateAssetData,
    assignToEmployee,
    returnToStock,
    retireAsset,
    deleteAsset,
  } = useAsset(id);
  
  const { hasPermission } = useAuth();
  const canUpdateAsset = hasPermission('assets:update');
  const canAssignAsset = hasPermission('assets:assign');
  const canDeleteAsset = hasPermission('assets:delete');
  const isReadOnly = !canUpdateAsset;
  // The linked-tickets endpoint needs both permissions; it also decides
  // whether ticket entries link through to the Tickets page.
  const canReadTickets = hasPermission('tickets:read');
  // Other people's tickets about this device: only for those who work tickets.
  const canViewAssetTickets = hasPermission('assets:read') && hasPermission('tickets:resolve');

  const [childAssets, setChildAssets] = useState([]);
  const [assetTickets, setAssetTickets] = useState([]);

  // Keyed on the asset object so Refresh and assign/return/retire (which
  // cascade to accessories) reload the linked accessories too.
  useEffect(() => {
    if (!asset?.id) {
      setChildAssets([]);
      return undefined;
    }
    let cancelled = false;
    getChildAssets(asset.id)
      .then(res => { if (!cancelled) setChildAssets(res.data?.data || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [asset]);

  // Linked tickets are a nice-to-have on this page: a failed request just
  // leaves the timeline showing audit history alone. Keyed on the asset
  // object (not just its id) so Refresh and lifecycle actions reload them too.
  useEffect(() => {
    if (!asset?.id || !canViewAssetTickets) {
      setAssetTickets([]);
      return undefined;
    }
    let cancelled = false;
    getAssetTickets(asset.id)
      .then(res => { if (!cancelled) setAssetTickets(res.data?.data || []); })
      .catch(() => { if (!cancelled) setAssetTickets([]); });
    return () => { cancelled = true; };
  }, [asset, canViewAssetTickets]);

  if (loading) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto animate-pulse">
        <div className="h-4 w-32 bg-surface rounded" />
        {/* Same columns as the loaded page so nothing jumps when data arrives. */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="h-72 bg-surface rounded-xl border border-border/60" />
            <div className="h-40 bg-surface rounded-xl border border-border/60" />
          </div>
          <div>
            <div className="h-96 bg-surface rounded-xl border border-border/60" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !asset) {
    return (
      <div className="max-w-4xl mx-auto py-12">
        <EmptyState
          icon={PackageX}
          title="Asset Record Not Found"
          description={error || `We couldn't find any hardware device matching ID #${id}. It may have been deleted.`}
          actionText="Return to Inventory"
          onAction={() => window.location.assign('/inventory')}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Breadcrumb & Actions */}
      <div className="flex items-center justify-between gap-4">
        {!isReadOnly ? (
          <Link
            to={inventoryBackTo}
            className="inline-flex items-center gap-2 min-h-[40px] text-xs font-semibold text-secondary hover:text-accent transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Hardware Inventory</span>
          </Link>
        ) : (
          <Link
            to="/"
            className="inline-flex items-center gap-2 min-h-[40px] text-xs font-semibold text-secondary hover:text-accent transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Dashboard</span>
          </Link>
        )}

        <Button
          variant="secondary"
          size="sm"
          onClick={refresh}
          disabled={refreshing}
          title="Refresh asset state"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-accent' : ''}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Main Grid Layout: Specs/Lifecycle on Left (2 cols), Timeline on Right (1 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {/* 1. Technical & Financial Specs Profile */}
          <SpecsProfile asset={asset} onUpdateAssetData={updateAssetData} readOnly={isReadOnly} />

          {/* 2. Assignee Profile Card (Only shown when in-use) */}
          <AssigneeCard asset={asset} readOnly={isReadOnly} />

          {/* Linked Accessories / Parent Asset Card */}
          {asset?.parentId && (
            <LinkedAccessoriesCard parentAsset={{ id: asset.parentId, name: asset.parentAssetName }} />
          )}
          {childAssets.length > 0 && (
            <LinkedAccessoriesCard childAssets={childAssets} />
          )}

          {/* Who has had it, and what audits found */}
          <HoldersCard asset={asset} />
          {hasPermission('asset_audits:read') && <AuditFindingsCard assetId={asset.id} />}

          {/* 3. Lifecycle & Operational Controls */}
          {(canAssignAsset || canDeleteAsset) && (
            <LifecycleActions
              asset={asset}
              canAssign={canAssignAsset}
              canDelete={canDeleteAsset}
              onAssign={canAssignAsset ? assignToEmployee : undefined}
              onReturn={canAssignAsset ? returnToStock : undefined}
              onRetire={canDeleteAsset ? retireAsset : undefined}
              onDelete={canDeleteAsset ? deleteAsset : undefined}
            />
          )}
        </div>

        {/* 4. Chronological Audit Timeline */}
        <div className="lg:sticky lg:top-24">
          <HistoryTimeline
            history={asset.history || []}
            tickets={assetTickets}
            assetId={asset.id}
            canOpenTickets={canReadTickets}
            loading={loading}
          />
        </div>
      </div>
    </div>
  );
}
