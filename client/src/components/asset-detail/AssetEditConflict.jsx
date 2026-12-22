import React, { useEffect, useState } from 'react';
import { getAsset } from '../../api/assetsApi';
import Modal from '../ui/Modal';
import Button from '../ui/Button';

const label = key => ({
  costCents: 'Purchase cost (INR)', categoryId: 'Category ID', assetType: 'Ownership',
  serialNumber: 'Serial number', warrantyExpiryDate: 'Warranty expiry',
}[key] || key.replace(/[A-Z]/g, c => ' ' + c.toLowerCase()));
const display = (key, value) => {
  if (value == null || value === '') return 'Blank';
  return key === 'costCents' ? (value / 100).toFixed(2) : String(value);
};

// The caller keeps the original form mounted. Only the proposed fields are
// resubmitted, against the exact version shown in this comparison.
export default function AssetEditConflict({ id, changes, close, apply, busy }) {
  const [record, setRecord] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    getAsset(id).then(res => {
      if (active) setRecord(res.data.data);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, attempt]);

  return (
    <Modal isOpen fitViewport title="This asset changed" onClose={() => !busy && close()}
      footer={<>
        <Button variant="secondary" disabled={busy} onClick={close}>Back to draft</Button>
        {record?.revision && record.status !== 'retired' && (
          <Button loading={busy} onClick={() => apply(record.revision)}>Apply my changes</Button>
        )}
      </>}>
      {failed ? <div role="alert" className="space-y-2 text-sm">
        <p>Couldn’t load the latest details. Your draft is still here.</p>
        <Button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</Button>
      </div> : !record ? <p role="status">Loading latest details…</p> : (
        <div className="space-y-3 text-sm wrap-anywhere">
          <p className="font-semibold">{record.name} · {record.assetTag || record.serialNumber}</p>
          <p className="text-secondary">{record.status === 'retired'
            ? 'This asset was retired. You can copy your draft, but edits are locked.'
            : 'Review each field below. Applying your draft keeps all other saved fields.'}</p>
          <dl className="divide-y divide-border">
            {Object.entries(changes).map(([key, value]) => (
              <div key={key} className="py-3 space-y-1">
                <dt className="font-semibold first-letter:uppercase">{label(key)}</dt>
                <dd className="whitespace-pre-wrap"><span className="text-secondary">Saved · </span>{display(key, record[key])}</dd>
                <dd className="whitespace-pre-wrap"><span className="text-accent">Your draft · </span>{display(key, value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Modal>
  );
}
