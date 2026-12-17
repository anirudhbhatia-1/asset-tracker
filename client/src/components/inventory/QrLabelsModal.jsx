import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { buildLabelSheetHtml, closeAfterPrint, LABEL_COMPANY } from '../../utils/qrLabels';

// Mount a fresh selection for each preview, including when the same audit is reopened.
export default function QrLabelsModal({ isOpen, ...props }) {
  return isOpen ? <LabelPreview {...props} /> : null;
}

function LabelPreview({ onClose, assets = [], validateLabels, onConfirm }) {
  const [printed, setPrinted] = useState(null);
  const [saving, setSaving] = useState(false);
  const confirm = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onConfirm(printed.filter(item => !excluded.has(item.id)));
      toast.success('Print history updated');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'History was not saved. Try again.');
    } finally { setSaving(false); }
  };
  const previewRef = useRef(null);
  const pending = useRef(null);
  const [checking, setChecking] = useState(false);
  const [excluded, setExcluded] = useState(new Set());
  const printable = assets.filter(asset => asset.serialNumber?.trim());
  const selected = printable.filter(asset => !excluded.has(asset.id));
  const multiple = printable.length > 1;

  useEffect(() => () => pending.current?.abort(), []);

  const handlePrint = async () => {
    if (pending.current || !selected.length) return;
    const svgs = new Map(Array.from(previewRef.current.querySelectorAll('[data-qr-for]'), el => [
      el.dataset.qrFor, el.querySelector('svg')?.outerHTML,
    ]));
    const labels = selected.map(asset => ({
      name: asset.name, serial: asset.serialNumber, model: asset.model, svg: svgs.get(String(asset.id)),
    }));
    if (labels.some(label => !label.svg)) {
      toast.error('A QR code could not be rendered. Reopen the preview and try again.');
      return;
    }

    // Open during the click so popup blockers don't reject an asynchronous print.
    const popup = window.open('', '_blank', 'width=900,height=700');
    if (!popup) {
      toast.error('Allow pop-ups for this site to print the labels.');
      return;
    }
    popup.opener = null;
    const controller = new AbortController();
    pending.current = controller;
    controller.signal.addEventListener('abort', () => popup.close());
    try {
      if (validateLabels) {
        setChecking(true);
        popup.document.body.textContent = 'Checking device serial numbers…';
        if (!await validateLabels(selected, controller.signal) || controller.signal.aborted) {
          popup.close();
          return;
        }
      }
      if (popup.closed) return;
      popup.document.open();
      popup.document.write(buildLabelSheetHtml(labels, { title: `Asset QR labels (${labels.length})` }));
      popup.document.close();
      popup.focus();
      closeAfterPrint(popup);
      popup.print();
      if (onConfirm) setPrinted(selected);
    } catch {
      popup.close();
      if (!controller.signal.aborted) toast.error('Could not prepare the labels. Please try again.');
    } finally {
      pending.current = null;
      setChecking(false);
    }
  };

  return (
    <Modal
      isOpen fitViewport
      onClose={saving ? () => {} : onClose}
      title={multiple ? `QR labels (${printable.length})` : 'QR label'}
      maxWidth={multiple ? 'max-w-2xl' : 'max-w-sm'}
      footer={printed ? (
        <>
          <Button variant="secondary" disabled={saving} onClick={() => setPrinted(null)}>Not printed</Button>
          <Button loading={saving} disabled={!selected.length} onClick={confirm}>Mark printed</Button>
        </>
      ) : (
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button onClick={handlePrint} loading={checking} disabled={!selected.length}>
            <Printer className="w-4 h-4" aria-hidden="true" />
            {checking ? 'Checking…' : multiple ? 'Print labels' : 'Print label'}
          </Button>
        </>
      )}
    >
      <div className="space-y-4">
        {printed ? (
          <div role="status" className="rounded-xl bg-accent/5 p-4 text-sm">
            <p className="font-semibold">Confirm successful labels ({selected.length} of {printed.length})</p>
            <p className="mt-1 text-secondary">Uncheck any failed labels. If you cancelled, choose Not printed.</p>
          </div>
        ) : multiple && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-primary" aria-live="polite">{selected.length} of {printable.length} selected</span>
            <Button variant="ghost" size="sm" disabled={checking || saving}
              onClick={() => setExcluded(new Set(selected.length === printable.length ? printable.map(a => a.id) : []))}>
              {selected.length === printable.length ? 'Clear all' : 'Select all'}
            </Button>
          </div>
        )}
        {printable.length < assets.length && (
          <p className="text-xs text-secondary">Devices without a serial number cannot be printed.</p>
        )}
        <div ref={previewRef} className="flex flex-wrap justify-center gap-3">
          {(printed || printable).map(asset => {
            const included = !excluded.has(asset.id);
            const Card = multiple ? 'label' : 'div';
            return (
              <Card key={asset.id} data-qr-for={String(asset.id)}
                className={`relative w-[184px] max-w-full rounded-xl border bg-white p-3 text-center text-gray-900
                  ${multiple ? 'cursor-pointer focus-within:ring-2 focus-within:ring-accent' : ''}
                  ${included ? 'border-gray-300' : 'border-dashed border-gray-400 opacity-60'}`}>
                {multiple && (
                  <input type="checkbox" checked={included} disabled={checking || saving}
                    aria-label={`Include ${asset.name} (${asset.serialNumber})`}
                    className="absolute top-2 right-2 size-4 accent-accent cursor-pointer"
                    onChange={() => {
                      const next = new Set(excluded);
                      if (included) next.add(asset.id); else next.delete(asset.id);
                      setExcluded(next);
                    }} />
                )}
                {asset.employeeName && <span className="block mx-4 mb-1 text-xs font-semibold wrap-anywhere">{asset.employeeName}</span>}
                {asset.printedAt && <span className="block text-xs text-green-800">Previously printed</span>}
                <span className="block text-[9px] font-bold tracking-wide uppercase text-gray-600 mx-3">{LABEL_COMPANY}</span>
                <QRCodeSVG value={asset.serialNumber} size={120} level="H" marginSize={4} className="mx-auto" />
                <span className="block text-xs font-bold wrap-anywhere">{asset.name}</span>
                <span className="block mt-1 text-xs font-mono break-all">{asset.serialNumber}</span>
                {asset.model && <span className="block text-[10px] text-gray-600 wrap-anywhere">{asset.model}</span>}
              </Card>
            );
          })}
        </div>
        <p className="text-xs text-secondary leading-relaxed">
          Print at 100% scale for 44 mm wide labels. Cut along the dashed lines and scan with the Asset Scanner.
        </p>
      </div>
    </Modal>
  );
}
