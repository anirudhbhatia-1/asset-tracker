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
  return <AssetRecord key={id} id={id} />;
}

function AssetRecord({ id }) {
  const location = useLocation();
  // "Back to Hardware Inventory" returns to the inventory with the filters
  // the user had (passed as state.from by a link, or the page they came
  // from); otherwise the plain inventory.
  const [inventoryBackTo] = useState(() => {
    const from = location.state?.from;
    if (typeof from === 'string' && /^\/inventory(?:\?|$)/.test(from)) return from;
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

  const [linked, setLinked] = useState({});
  useEffect(() => {
    if (!asset?.id) return;
    let cancelled = false;
    const requests = [getChildAssets(asset.id)];
    if (canViewAssetTickets) requests.push(getAssetTickets(asset.id));
    Promise.allSettled(requests).then(([children, tickets]) => {
      if (cancelled) return;
      setLinked({
        children: children.value?.data?.data || [],
        tickets: tickets?.value?.data?.data || [],
        failed: [children.status === 'rejected' && 'accessories', tickets?.status === 'rejected' && 'tickets'].filter(Boolean),
      });
    });
    return () => { cancelled = true; };
  }, [asset, canViewAssetTickets]);

  const back = (
    <Link to={inventoryBackTo} className="inline-flex items-center gap-2 min-h-11 text-sm font-medium text-secondary hover:text-accent transition-colors">
      <ArrowLeft className="size-4" />Back to Inventory
    </Link>
  );

  if (loading) {
    return (
      <div className="space-y-3 max-w-7xl mx-auto animate-pulse">
        <div className="h-4 w-32 bg-surface rounded" />
        {/* Same columns as the loaded page so nothing jumps when data arrives. */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 min-w-0 space-y-4">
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
          title="Couldn’t load this asset"
          description={error || `We couldn't find any hardware device matching ID #${id}. It may have been deleted.`}
          actionText="Try again"
          onAction={refresh}
        />
        {back}
      </div>
    );
  }

  return (
    <div className="space-y-3 max-w-7xl mx-auto">
      {/* Top Breadcrumb & Actions */}
      <div className="flex items-center justify-between gap-4">
        {back}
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
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        <div className="xl:col-span-2 min-w-0 space-y-4">
          {/* 1. Technical & Financial Specs Profile */}
          <SpecsProfile refresh={refresh} backTo={inventoryBackTo} asset={asset} onUpdateAssetData={updateAssetData} readOnly={isReadOnly} />

          {/* 2. Assignee Profile Card (Only shown when in-use) */}
          <AssigneeCard asset={asset} />

          {linked.failed?.length > 0 && (
            <p role="alert" className="text-sm text-warning">Couldn’t load {linked.failed.join(' and ')}. Use Refresh to retry.</p>
          )}
          {asset?.parentId && (
            <LinkedAccessoriesCard backTo={inventoryBackTo} parentAsset={{ id: asset.parentId, name: asset.parentAssetName, status: asset.parentStatus }} />
          )}
          {linked.children?.length > 0 && (
            <LinkedAccessoriesCard backTo={inventoryBackTo} childAssets={linked.children} />
          )}

          {/* 3. Lifecycle & Operational Controls */}
          {(canAssignAsset || canDeleteAsset) && (
            <LifecycleActions
              asset={asset}
              backTo={inventoryBackTo}
              canAssign={canAssignAsset}
              canDelete={canDeleteAsset}
              // Choosing a person needs the employee list; returning doesn't.
              onAssign={canAssignAsset && hasPermission('employees:read') ? assignToEmployee : undefined}
              onReturn={canAssignAsset ? returnToStock : undefined}
              onRetire={canDeleteAsset ? retireAsset : undefined}
              onDelete={canDeleteAsset ? deleteAsset : undefined}
            />
          )}
          {/* Who has had it, and what audits found */}
          <HoldersCard asset={asset} />
          {hasPermission('asset_audits:read') && <AuditFindingsCard assetId={asset.id} revision={asset} />}
        </div>

        {/* 4. Chronological Audit Timeline */}
        <div className="min-w-0 wrap-anywhere">
          <HistoryTimeline
            history={asset.history || []}
            tickets={canViewAssetTickets ? linked.tickets : []}
            assetId={asset.id}
            returnedToClient={asset.status === 'returned'}
            canOpenTickets={canReadTickets}
            loading={canViewAssetTickets && !linked.tickets}
          />
        </div>
      </div>
    </div>
  );
}
