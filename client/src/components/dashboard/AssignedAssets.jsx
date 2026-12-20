import React, { useState } from 'react';
import { Laptop, PackageX, Package, ChevronRight, Copy } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getEmployeeAssets } from '../../api/employeesApi';
import { stockApi } from '../../api/stockApi';
import useQuery from '../../hooks/useQuery';
import { holdingLabel } from '../../utils/stock';
import { formatDate } from '../../utils/formatters';
import Card, { CardBody } from '../ui/Card';
import toast from 'react-hot-toast';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import StatusPill from '../ui/StatusPill';
import MyAssetModal from '../asset-detail/MyAssetModal';
import { LoadError, PanelHeading } from './DashboardTools';

async function copySerial(serial) {
  try {
    await navigator.clipboard.writeText(serial);
    toast.success('Serial number copied');
  } catch {
    toast.error('Select the serial number and copy it manually.');
  }
}

export default function AssignedAssets({ onReportIssue, showStock = false }) {
  const { user, hasPermission } = useAuth();
  const [selected, setSelected] = useState(null);
  const id = user?.id;
  const devices = useQuery(id ? `dashboard/assets/${id}` : null, async () => {
    const response = await getEmployeeAssets(id);
    return response.data.data;
  });
  const stock = useQuery(id && showStock ? `dashboard/stock/${id}` : null, stockApi.getMine);
  const assets = Array.isArray(devices.data) ? devices.data : [];
  const holdings = Array.isArray(stock.data) ? stock.data : [];
  const report = onReportIssue && (asset => {
    setSelected(null);
    onReportIssue(asset);
  });

  return (
    <Card aria-labelledby="my-assets-title">
      <PanelHeading id="my-assets-title" icon={Laptop} title="My Assets"
        actions={!devices.loading && !devices.error && <span className="text-xs font-medium text-secondary">{assets.length} assigned</span>} />
      <CardBody className="border-t border-border lg:max-h-[34rem] lg:overflow-y-auto">
        {devices.loading ? (
          <div aria-busy="true" className="h-24 animate-pulse bg-raised rounded-xl" />
        ) : devices.error ? (
          <LoadError subject="your assets" retry={devices.refetch} />
        ) : !assets.length ? (
          <EmptyState size="sm" icon={PackageX} title="No devices assigned" description="Devices assigned by IT will appear here." />
        ) : (
          <ul className="divide-y divide-border">
            {assets.map(asset => (
              <li key={asset.id} className="py-3 first:pt-0 last:pb-0">
                <button type="button" onClick={() => setSelected(asset)} aria-label={`View details of ${asset.name}`}
                  className="group flex w-full gap-3 items-center text-left rounded-xl p-1.5 hover:bg-raised transition-colors">
                  <span className="grid place-items-center size-10 rounded-xl text-accent bg-accent/10 shrink-0">
                    <Package className="size-5" aria-hidden="true" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold wrap-anywhere group-hover:text-accent">{asset.name}</span>
                    <span className="block text-xs text-secondary wrap-anywhere mt-1">
                      {[asset.categoryName, asset.model].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-secondary" aria-hidden="true" />
                </button>
                {(asset.assetTag || asset.serialNumber) && (
                  <div className="my-2 px-3 py-2 rounded-xl bg-base text-xs flex items-center gap-1">
                    <dl className="flex-1 min-w-0 space-y-1">
                      {asset.assetTag && <div><dt className="text-secondary inline">Asset ID </dt><dd className="inline font-mono select-all wrap-anywhere">{asset.assetTag}</dd></div>}
                      {asset.serialNumber && <div><dt className="text-secondary inline">Serial </dt><dd className="inline font-mono select-all wrap-anywhere">{asset.serialNumber}</dd></div>}
                    </dl>
                    {asset.serialNumber && (
                      <button type="button" onClick={() => copySerial(asset.serialNumber)}
                        className="grid place-items-center size-9 rounded-lg text-secondary hover:bg-surface hover:text-accent"
                        aria-label={`Copy serial number for ${asset.name}`} title="Copy serial number">
                        <Copy className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-2 px-1.5">
                  <StatusPill status={asset.status} />
                  {asset.assignedDate && <span className="text-xs text-secondary">Since {formatDate(asset.assignedDate)}</span>}
                  {report && <Button className="ml-auto" variant="secondary" size="sm" onClick={() => report(asset)}>Report Issue</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {showStock && stock.error && <LoadError subject="other items" retry={stock.refetch} />}
        {showStock && !stock.error && holdings.length > 0 && (
          <section className="mt-4 pt-4 border-t border-border">
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-2">
              <Package className="size-4 text-accent" aria-hidden="true" /> Other items
            </h3>
            <ul>
              {holdings.map(item => (
                <li key={item.stockItemId} className="flex flex-wrap justify-between gap-2 py-2 text-sm wrap-anywhere">
                  {holdingLabel(item)}
                  {item.firstAssignedAt && <span className="text-xs text-secondary">Since {formatDate(item.firstAssignedAt)}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </CardBody>
      <MyAssetModal asset={selected} onClose={() => setSelected(null)} canOpenFullPage={hasPermission('assets:read')} onReportIssue={report} />
    </Card>
  );
}
