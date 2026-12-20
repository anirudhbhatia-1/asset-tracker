import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import Card from '../ui/Card';

export default function FleetSummary({ metrics }) {
  const { total, inUse, available, retired } = metrics;
  const parts = [
    { label: 'In use', count: inUse, color: 'bg-accent', status: 'in-use' },
    { label: 'Available', count: available, color: 'bg-success', status: 'available' },
    { label: 'Retired', count: retired, color: 'bg-secondary/60', status: 'retired' },
  ];
  return (
    <Card aria-label="Company inventory" className="p-4 sm:p-5 gap-4">
      <div className="flex flex-wrap items-center gap-4 sm:gap-6">
        <Link to="/inventory" className="group flex-1 basis-40 rounded-lg">
          <h2 className="text-sm font-semibold flex items-center gap-1 group-hover:text-accent">
            Company assets <ArrowUpRight className="size-4 text-secondary" aria-hidden="true" />
          </h2>
          <div className="flex items-baseline flex-wrap gap-x-3 mt-1">
            <strong className="text-4xl font-bold tabular-nums tracking-tight">{total.toLocaleString()}</strong>
            {!!total && <span className="text-xs font-medium text-secondary">{Math.round(100 * inUse / total)}% in use</span>}
          </div>
        </Link>
        <div className="grid grid-cols-3 flex-[2_1_21rem] min-w-0 divide-x divide-border">
          {parts.map(({ label, count, color, status }) => (
            <Link key={status} to={`/inventory?status=${status}`}
              className="group flex flex-col items-center py-1 gap-1 hover:text-accent transition-colors">
              <span className="flex items-center gap-1.5 text-xs text-secondary group-hover:text-accent">
                <span aria-hidden="true" className={`size-2 rounded-full ${color}`} />{label}
              </span>
              <strong className="text-2xl tabular-nums font-semibold tracking-tight wrap-anywhere">{count.toLocaleString()}</strong>
            </Link>
          ))}
        </div>
      </div>
      <div aria-hidden="true" className="flex h-2.5 rounded-full overflow-hidden bg-raised">
        {parts.map(part => <div key={part.status} className={`${part.color} transition-[width] duration-300`}
          style={{ width: `${part.count * 100 / (total || 1)}%` }} />)}
      </div>
    </Card>
  );
}
