import React from 'react';
import { Users } from 'lucide-react';
import Card, { CardHeader, CardBody } from '../ui/Card';
import Pill from '../ui/Pill';
import { holderPeriods } from '../../utils/assetTimeline';
import { formatDate, formatDateTime } from '../../utils/formatters';

/** Everyone who has had this asset: from when, until when, recorded by whom. */
export default function HoldersCard({ asset }) {
  const periods = holderPeriods(asset.history);
  const { assignedDate } = asset;
  // Accessories imported with their laptop have a holder but no event for it.
  if (asset.status === 'in-use' && asset.assigneeName && !periods.some((period) => !period.to)) {
    periods.unshift({ key: 'current', name: asset.assigneeName, from: null, to: null });
  }
  if (!periods.length) return null;
  return (
    <Card>
      <CardHeader icon={Users} level={3} title="Assignment History"
        actions={<span className="text-xs text-secondary">{periods.length} {periods.length === 1 ? 'assignment' : 'assignments'}</span>} />
      <CardBody>
        <ol className="divide-y divide-border/60">
          {periods.map((period) => (
            <li key={period.key} className="py-3 first:pt-0 last:pb-0 text-sm wrap-anywhere">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-primary">{period.name}</span>
                {!period.to && <Pill tone="success">Has it now</Pill>}
                {period.how === 'retired' && <Pill tone="neutral">Retired</Pill>}
              </div>
              <p className="text-xs text-secondary mt-1">
                {period.from ? `Assigned ${formatDateTime(period.from)}${period.assignedBy ? ` by ${period.assignedBy}` : ''}` : 'Assignment not recorded'}
                {!period.to && assignedDate && ` (in use from ${formatDate(assignedDate)})`}
              </p>
              {period.to && (
                <p className="text-xs text-secondary">Ended {formatDateTime(period.to)}{period.returnedBy && ` by ${period.returnedBy}`}</p>
              )}
              {period.note && <p className="text-xs text-secondary mt-1">{period.note}</p>}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}
