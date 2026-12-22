import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { parseLocationAddresses } from '../../utils/locationAddresses';
import { Copy, Edit2, QrCode, ChevronDown } from 'lucide-react';
import toast from 'react-hot-toast';
import Badge from '../ui/Badge';
import StatusPill from '../ui/StatusPill';
import WarrantyBadge from '../ui/WarrantyBadge';
import Button from '../ui/Button';
import DraftModal from '../ui/DraftModal';
import Field, { Input, Select, Textarea } from '../ui/Field';
import { formatDate } from '../../utils/formatters';
import useLocations from '../../hooks/useLocations';
import { useAuth } from '../../context/AuthContext';
import AssetEditConflict from './AssetEditConflict';
import { getAsset } from '../../api/assetsApi';
import { samePrintDetails } from '../../utils/labelSelection';
import QrLabelsModal from '../inventory/QrLabelsModal';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const specifications = {
  brand: 'Brand', hardwareType: 'Type', processor: 'Processor', ram: 'Memory',
  storage: 'Storage', screenSize: 'Display', graphicsCard: 'Graphics', color: 'Colour',
  os: 'Operating system', msOffice: 'Office', antiVirus: 'Antivirus', vendor: 'Vendor',
  warrantyPlan: 'Warranty plan', warrantyUpgrade: 'Warranty upgrade',
};

function Identifier({ label, value }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error('Clipboard unavailable. Select the text to copy it manually.');
    }
  }
  return (
    <div className="min-w-0 flex items-center justify-between gap-2 px-3 py-2.5">
      <div className="min-w-0">
        <dt className="text-xs text-secondary">{label}</dt>
        <dd className="font-mono text-sm font-semibold select-all whitespace-pre-wrap wrap-anywhere">{value || 'Not recorded'}</dd>
      </div>
      {value && <button type="button" onClick={copy} aria-label={`Copy ${label}`} title={`Copy ${label}`}
        className="grid place-items-center shrink-0 size-10 rounded-lg text-secondary hover:bg-surface hover:text-accent transition-colors">
        <Copy className="size-4" />
      </button>}
    </div>
  );
}

function EditDetails({ asset, save, close }) {
  const { hasPermission } = useAuth();
  const canList = hasPermission('locations:read');
  const { locations, error, refresh, loading } = useLocations(canList);
  const [initial] = useState(() => ({
    assetType: asset.assetType || 'company', location: asset.location || '', address: asset.address || '',
    notes: asset.notes || '', warrantyExpiryDate: asset.warrantyExpiryDate?.slice(0, 10) || '',
  }));
  const addresses = location => parseLocationAddresses(locations.find(loc => loc.name === location));
  const [draft, setDraft] = useState(initial);
  const [conflict, setConflict] = useState(null);
  const [saving, setSaving] = useState(false);
  const changes = {};
  for (const [key, value] of Object.entries(draft)) {
    if (value.trim() !== initial[key].trim()) changes[key] = value.trim() || null;
  }
  const dirty = Object.keys(changes).length > 0;
  const field = key => ({ value: draft[key], onChange: e => setDraft({ ...draft, [key]: e.target.value }) });
  async function submit(revision) {
    if (saving || !dirty) return;
    setSaving(true);
    try {
      await save({ ...changes, revision });
      close();
    } catch (err) {
      setConflict(err.response?.data?.reason === 'ASSET_CHANGED' ? { revision } : null);
      // useAsset reports the server message. Keep the draft for another attempt.
      setSaving(false);
    }
  }
  return (
    <DraftModal isOpen onClose={close} title="Edit asset details" dirty={dirty} busy={saving}
      footer={cancel => <>
        <Button variant="ghost" onClick={cancel} disabled={saving}>Cancel</Button>
        <Button type="submit" form="edit-asset-details" loading={saving} disabled={!dirty}>Save changes</Button>
      </>}>
      {conflict && <AssetEditConflict id={asset.id} key={conflict.revision} changes={changes} busy={saving}
        close={() => setConflict(null)} apply={submit} />}
      <form id="edit-asset-details" onSubmit={event => { event.preventDefault(); submit(asset.revision); }}>
        <fieldset disabled={saving} className="space-y-4 min-w-0">
          <legend className="text-sm font-semibold wrap-anywhere mb-3">{asset.name}</legend>
          {initial.assetType === 'company' && (
            <Field id="asset-owner" label="Ownership" hint={draft.assetType !== 'client' ? undefined
              : asset.status === 'available' ? 'No employee has this asset, so saving marks it as returned to the client. This cannot be undone.'
                : 'Once saved, client ownership cannot be changed back.'}>
              <Select {...field('assetType')}>
                <option value="company">Company</option>
                <option value="client">Client</option>
              </Select>
            </Field>
          )}
          {canList && <Field id="edit-location-select" label="Office location">
            <Select value={draft.location} disabled={loading || Boolean(error)} onChange={event => {
              const location = event.target.value;
              setDraft({ ...draft, location, address: addresses(location).length === 1 ? addresses(location)[0] : '' });
            }}>
              <option value="">No location</option>
              {initial.location && !locations.some(l => l.name === initial.location) && <option>{initial.location}</option>}
              {locations.map(loc => <option key={loc.id}>{loc.name}</option>)}
            </Select>
          </Field>}
          {canList && error && <button type="button" onClick={refresh} className="text-xs text-accent underline">Retry loading locations</button>}
          <Field id="edit-address-input" label="Address or room"><Input list="office-addresses" {...field('address')} /></Field>
          <datalist id="office-addresses">{addresses(draft.location).map(address => <option key={address} value={address} />)}</datalist>
          <Field id="edit-warranty-input" label="Warranty expiry"><Input type="date" min={asset.purchaseDate || undefined} {...field('warrantyExpiryDate')} /></Field>
          <Field id="edit-notes-input" label="Operational and audit notes"><Textarea rows={4} {...field('notes')} /></Field>
        </fieldset>
      </form>
    </DraftModal>
  );
}

export default function SpecsProfile({ asset, onUpdateAssetData, readOnly, backTo, refresh }) {
  const [editing, setEditing] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const client = asset.assetType === 'client';
  const fields = Object.entries(specifications).filter(([key]) => asset[key]);
  const name = asset.name?.trim() || asset.model || 'Unnamed asset';
  const model = asset.model?.trim();
  const displayName = model && name.toLowerCase() === (model.split(' ')[0] + ' ' + model).toLowerCase() ? model : name;
  const showModel = model && !displayName.toLowerCase().includes(model.toLowerCase());
  const cost = asset.costCents;
  return (
    <section aria-labelledby="asset-name" className="bg-surface border border-border rounded-2xl shadow-sm text-primary p-4 sm:p-5 space-y-4 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1 basis-72">
          <Badge badgeChar={asset.categoryBadgeChar || asset.categoryName || '?'} color={asset.categoryColor} className="size-11! shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-secondary">{asset.categoryName || 'Uncategorized'} · {client ? asset.clientName || 'Client asset' : 'Company asset'}</p>
            <h1 id="asset-name" className="text-xl sm:text-2xl font-bold tracking-tight">{displayName}</h1>
            {showModel && <p className="text-sm text-secondary">{model}</p>}
          </div>
        </div>
        <StatusPill status={asset.status} />
      </div>
      <dl className="grid sm:grid-cols-2 rounded-xl bg-base/80 border border-border divide-y sm:divide-y-0 sm:divide-x divide-border">
        <Identifier label="Asset ID" value={asset.assetTag} />
        <Identifier label="Serial number" value={asset.serialNumber} />
      </dl>
      <div className="flex flex-wrap gap-2">
        {asset.assetTag && <Button size="sm" onClick={() => setQrOpen(true)}><QrCode className="size-4" />QR label</Button>}
        {!readOnly && asset.status !== 'retired' && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          <Edit2 className="size-4" />Edit details
        </Button>}
        {!readOnly && asset.status !== 'retired' && (
          <Link to={`/inventory/${asset.id}/edit`} state={{ from: backTo }}
            className="inline-flex min-h-11 sm:min-h-8 items-center px-2 text-sm font-medium text-accent hover:underline">
            Edit all fields
          </Link>
        )}
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-border text-sm [&_dt]:text-xs [&_dt]:mb-1 [&_dt]:text-secondary [&_dd]:font-medium">
        <div><dt>Office location</dt><dd>{[asset.location, asset.address].filter(Boolean).join(' · ') || 'Not recorded'}</dd></div>
        <div><dt>Warranty expiry</dt><dd className="flex flex-wrap gap-2 items-center">{asset.warrantyExpiryDate
          ? <>{formatDate(asset.warrantyExpiryDate)}<WarrantyBadge expiryDate={asset.warrantyExpiryDate} /></> : 'Not recorded'}</dd></div>
        <div><dt>Purchase cost</dt><dd>{cost == null || cost === '' || !Number.isFinite(Number(cost)) ? 'Not recorded' : currency.format(cost / 100)}</dd></div>
        <div><dt>Purchase date</dt><dd>{asset.purchaseDate ? formatDate(asset.purchaseDate) : 'Not recorded'}</dd></div>
        {client && asset.receivedOn && <div><dt>Received</dt><dd>{formatDate(asset.receivedOn)}</dd></div>}
        {asset.returnDate && <div><dt>Last return date</dt><dd>{formatDate(asset.returnDate)}</dd></div>}
        {asset.notes && <div className="sm:col-span-2"><dt>Operational and audit notes</dt><dd className="whitespace-pre-wrap">{asset.notes}</dd></div>}
      </dl>
      {fields.length > 0 && <details className="border-t border-border pt-3 group">
        <summary className="flex items-center justify-between cursor-pointer text-sm font-semibold min-h-9">
          Specifications <ChevronDown className="size-4 group-open:rotate-180 transition-transform" />
        </summary>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-3">
          {fields.map(([key, label]) => <div key={key}><dt className="text-xs text-secondary">{label}</dt><dd className="text-sm">{asset[key]}</dd></div>)}
        </dl>
      </details>}
      {editing && !readOnly && asset.status !== 'retired' && <EditDetails asset={asset} save={onUpdateAssetData} close={() => setEditing(false)} />}
      <QrLabelsModal isOpen={qrOpen} onClose={() => setQrOpen(false)} assets={[asset]}
        validateLabels={async ([preview], signal) => {
          const fresh = (await getAsset(asset.id)).data.data;
          if (signal.aborted) return false;
          if (samePrintDetails(fresh, preview) && fresh.serialNumber === preview.serialNumber) return true;
          setQrOpen(false);
          refresh();
          toast.error('The label changed. Review the updated asset before printing.');
          return false;
        }} />
    </section>
  );
}
