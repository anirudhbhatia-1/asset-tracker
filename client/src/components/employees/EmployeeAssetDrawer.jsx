import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Modal from '../ui/Modal';
import Badge from '../ui/Badge';
import StatusPill from '../ui/StatusPill';
import Button from '../ui/Button';
import Pill from '../ui/Pill';
import toast from 'react-hot-toast';
import { roleLabel } from '../../utils/roleLabel';
import { Input } from '../ui/Field';
import { getEmployeeAssets } from '../../api/employeesApi';
import { useAuth } from '../../context/AuthContext';
import { useStock, useStockHoldings } from '../../hooks/useStock';
import { formatDate } from '../../utils/formatters';
import { getInitials } from '../../utils/initials';
import { validateQuantity, parseQuantity, holdingLabel } from '../../utils/stock';
import { workModeLabel } from '../../utils/workMode';
import { Laptop, Copy, ShieldCheck, Package, Undo2 } from 'lucide-react';

/** One bulk item the employee holds, with an inline "Return" form. */
function HoldingRow({ holding, employeeName, canReturn, onReturn }) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState('1');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const idBase = `drawer-return-${holding.stockItemId}`;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const qtyError = validateQuantity(quantity, { min: 1, max: holding.quantity });
    setError(qtyError);
    if (qtyError) return;
    setSubmitting(true);
    try {
      await onReturn(holding.stockItemId, parseQuantity(quantity));
      setOpen(false);
    } catch {
      // The hook already showed the error toast.
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-primary break-words">{holdingLabel(holding)}</p>
          <p className="text-[11px] text-secondary">
            {[holding.categoryName, holding.location].filter(Boolean).join(' · ')}
            {holding.firstAssignedAt && `${holding.categoryName || holding.location ? ' · ' : ''}since ${formatDate(holding.firstAssignedAt)}`}
          </p>
        </div>
        {canReturn && !open && (
          <Button size="sm" variant="secondary" onClick={() => { setQuantity('1'); setError(null); setOpen(true); }}>
            <Undo2 className="w-3.5 h-3.5" />
            <span>Return</span>
          </Button>
        )}
      </div>
      {open && (
        <form onSubmit={handleSubmit} noValidate className="mt-3 flex flex-wrap items-end gap-2">
          <div className="w-28">
            <label htmlFor={`${idBase}-qty`} className="block text-[11px] font-semibold text-secondary uppercase tracking-wider mb-1">
              Quantity
            </label>
            <Input
              id={`${idBase}-qty`}
              type="number"
              inputMode="numeric"
              min="1"
              max={holding.quantity}
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              invalid={Boolean(error)}
              aria-describedby={error ? `${idBase}-error` : undefined}
              className="font-mono"
            />
          </div>
          <Button size="sm" variant="secondary" onClick={() => setOpen(false)} disabled={submitting}>Cancel</Button>
          <Button size="sm" type="submit" loading={submitting}>Return to stock</Button>
          {error
            ? <p id={`${idBase}-error`} role="alert" className="w-full text-xs text-danger">{error}</p>
            : <p className="w-full text-xs text-secondary">{employeeName} has {holding.quantity}. Returned units go back on the shelf.</p>}
        </form>
      )}
    </li>
  );
}

export default function EmployeeAssetDrawer(props) {
  return props.isOpen && props.employee ? <Profile key={props.employee.id} {...props} /> : null;
}

function Profile({ employee, onClose, onEdit }) {
  const { hasPermission } = useAuth();
  const { returnStock } = useStock();
  const { holdings, loading: holdingsLoading, error: holdingsError, refresh: refreshHoldings } = useStockHoldings(employee.id);
  const [assets, setAssets] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getEmployeeAssets(employee.id).then(res => {
      const data = res.data?.data ?? res.data;
      if (!Array.isArray(data)) throw new Error('Invalid asset list');
      if (active) setAssets(data);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [employee.id, attempt]);

  async function handleReturnStock(stockItemId, quantity) {
    await returnStock(stockItemId, { employeeId: employee.id, quantity });
    await refreshHoldings();
  }

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(employee.email);
      toast.success('Email copied');
    } catch {
      toast.error('Could not copy. Select the email address to copy it manually.');
    }
  }

  return (
    <Modal isOpen fitViewport onClose={onClose} title="Employee profile" maxWidth="max-w-xl"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Close</Button>
        {onEdit && <Button onClick={onEdit}>Edit details</Button>}
      </>}>
      <div className="space-y-6 text-sm text-secondary wrap-anywhere">
        <div className="flex items-center gap-3">
          <span className="grid place-items-center size-12 shrink-0 rounded-full bg-accent/10 text-accent font-semibold">
            {employee.avatarUrl ? <img alt="" src={employee.avatarUrl} className="size-12 rounded-full object-cover" /> : getInitials(employee.name)}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold text-primary">{employee.name}</h3>
            {employee.email && <a href={`mailto:${employee.email}`} className="hover:underline text-accent">{employee.email}</a>}
          </div>
          {employee.email && <button type="button" aria-label="Copy email" title="Copy email" className="p-3 rounded-lg hover:bg-base cursor-pointer" onClick={copyEmail}><Copy className="size-4" /></button>}
        </div>
        <dl className="grid grid-cols-2 gap-4">
          {[
            ['Department', employee.department || 'Not specified'],
            ['Login access', employee.hasLogin ? roleLabel(employee, 'Has access') : 'No access'],
            ['Office', [employee.location, employee.address].filter(Boolean).join(' · ') || 'Not specified'],
            ['Work mode', workModeLabel(employee.workMode)],
          ].map(([key, value]) => <div key={key}><dt className="text-xs">{key}</dt><dd className="font-medium text-primary mt-1">{value}</dd></div>)}
        </dl>
        {!!employee.isGoogleSynced && <Pill tone="success" icon={ShieldCheck}>Google synced</Pill>}
        <section>
          <h4 className="flex items-center gap-2 font-semibold text-primary border-b border-border pb-3">
            <Laptop className="size-4 text-accent" />Assigned hardware {assets && `(${assets.length})`}
          </h4>
          {failed ? <div role="alert" className="pt-3">Could not load hardware. <Button size="sm" variant="ghost" onClick={() => {
            setFailed(false);
            setAttempt(n => n + 1);
          }}>Retry</Button></div> : !assets ? <p role="status" className="pt-3">Loading hardware…</p>
            : !assets.length ? <p className="pt-3">No hardware assigned.</p> : (
              <ul className="divide-y divide-border">
                {assets.map(asset => (
                  <li key={asset.id} className="flex items-start gap-3 py-3">
                    <Badge badgeChar={asset.categoryBadgeChar || asset.categoryName || '?'} color={asset.categoryColor} title={asset.categoryName} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-primary">
                        {hasPermission('assets:read') ? <Link className="text-accent hover:underline" to={`/inventory/${asset.id}`}>{asset.name}</Link> : asset.name}
                        {asset.status && <StatusPill status={asset.status} />}
                      </div>
                      <p className="text-xs">{[asset.model, asset.assetTag, asset.serialNumber].filter(Boolean).join(' · ')}</p>
                      {asset.assignedDate && <p className="text-xs">Assigned {formatDate(asset.assignedDate)}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
        </section>
        <section>
          <h4 className="flex items-center gap-2 font-semibold text-primary border-b border-border pb-3">
            <Package className="size-4 text-accent" />Bulk items {!holdingsLoading && !holdingsError && `(${holdings.length})`}
          </h4>
          {holdingsError ? <div role="alert" className="pt-3">Could not load bulk items. <Button size="sm" variant="ghost" onClick={refreshHoldings}>Retry</Button></div>
            : holdingsLoading ? <p className="pt-3" role="status">Loading bulk items…</p>
              : !holdings.length ? <p className="pt-3">No bulk items assigned.</p> : (
                <ul className="divide-y divide-border">
                  {holdings.map(holding => (
                    <HoldingRow key={holding.stockItemId} holding={holding} employeeName={employee.name}
                      canReturn={hasPermission('assets:assign')} onReturn={handleReturnStock} />
                  ))}
                </ul>
              )}
        </section>
      </div>
    </Modal>
  );
}
