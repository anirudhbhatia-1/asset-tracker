import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import SegmentedControl from '../ui/SegmentedControl';
import LabelPages from '../labels/LabelPages';
import { buildLabelSheetHtml, closeAfterPrint } from '../../utils/qrLabels';
import { groupLabels, layoutLabelPages } from '../../utils/labelLayout';
import { resolveLabelSize } from '../../utils/labelSizes';
import { formatDate } from '../../utils/formatters';

const ORIENTATIONS = [
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
];

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * A4 print preview for QR labels: one asset, an inventory selection, an
 * audit, or a batch of employees.
 *
 * assets: { id, assetTag, name, serialNumber, categoryName, labelSettings,
 *   employeeId?, employeeName?, employeeEmail?, result?, printedAt? }
 * isSelected(asset): which start ticked (default: all).
 * validateLabels(assets, signal): last check before printing; false stops it.
 * onConfirm(assets): records the labels the user says came out.
 */
// Mounted fresh for each preview, so a reopened one starts from scratch.
export default function QrLabelsModal({ isOpen, ...props }) {
  return isOpen ? <LabelPreview {...props} /> : null;
}

function LabelPreview({ onClose, assets = [], isSelected, validateLabels, onConfirm }) {
  const printable = useMemo(() => assets.filter(asset =>
    asset.assetTag && typeof asset.serialNumber === 'string' && asset.serialNumber.trim()), [assets]);
  const skipped = assets.length - printable.length;
  const [excluded, setExcluded] = useState(() => new Set(
    isSelected ? printable.filter(asset => !isSelected(asset)).map(asset => asset.id) : []
  ));
  const [orientation, setOrientation] = useState('portrait');
  const [cutLines, setCutLines] = useState(true);
  const hasPeople = printable.some(asset => asset.employeeName);
  const [headings, setHeadings] = useState(hasPeople);
  const [printed, setPrinted] = useState(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [footer] = useState(() => `AssetTrack QR labels | ${formatDate(new Date())} | Print at 100%`);
  const listRef = useRef(null);
  const pagesRef = useRef(null);
  const pending = useRef(null);

  const selected = printable.filter(asset => !excluded.has(asset.id));
  const multiple = printable.length > 1;
  const people = new Set(selected.map(asset => asset.employeeId ?? asset.employeeName).filter(Boolean)).size;

  // Laying out hundreds of labels is worth skipping when nothing changed.
  const pages = useMemo(() => layoutLabelPages(groupLabels(
    printable.filter(asset => !excluded.has(asset.id))
      .map(asset => ({ ...asset, size: resolveLabelSize(asset.categoryName, asset.labelSettings) })),
    { headings }
  ), orientation), [printable, excluded, headings, orientation]);

  useEffect(() => () => pending.current?.abort(), []);

  const toggle = (ids, include) => {
    const next = new Set(excluded);
    for (const id of ids) {
      if (include) next.delete(id); else next.add(id);
    }
    setExcluded(next);
  };

  const handlePrint = async () => {
    if (pending.current || !selected.length) return;
    const markup = Array.from(pagesRef.current.querySelectorAll('.ls-page'), page => {
      const copy = page.cloneNode(true);
      copy.style.transform = '';
      return copy.outerHTML;
    }).join('');
    if ((markup.match(/<svg/g) || []).length !== selected.length) {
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
        popup.document.body.textContent = 'Checking assets…';
        if (!await validateLabels(selected, controller.signal) || controller.signal.aborted) {
          popup.close();
          return;
        }
      }
      if (popup.closed) return;
      popup.document.open();
      popup.document.write(buildLabelSheetHtml(markup, { title: `Asset QR labels (${selected.length})`, orientation }));
      popup.document.close();
      popup.focus();
      // Big batches take a while to set up in the print dialog.
      closeAfterPrint(popup, { timeoutMs: 10 * 60 * 1000 });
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

  const confirm = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onConfirm(printed.filter(item => !excluded.has(item.id)));
      toast.success('Print history updated');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'History was not saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const notPrinted = () => {
    // Labels unticked as failed go back into the batch for the next try.
    toggle(printed.map(item => item.id), true);
    setPrinted(null);
  };

  const busy = checking || saving;
  const checklist = groupLabels(printed || printable, { headings: hasPeople });

  return (
    <Modal
      isOpen fitViewport
      onClose={saving ? () => {} : onClose}
      title={printed ? 'Did the labels print?' : multiple ? `Print QR labels (${printable.length})` : 'Print QR label'}
      maxWidth={printed ? 'max-w-xl' : multiple ? 'max-w-6xl' : 'max-w-3xl'}
      footer={printed ? (
        <>
          <Button variant="secondary" disabled={saving} onClick={notPrinted}>Not printed</Button>
          <Button loading={saving} disabled={!selected.length} onClick={confirm}>Mark printed</Button>
        </>
      ) : (
        <>
          <span role="status" className="mr-auto text-sm text-secondary">
            {[plural(selected.length, 'label'), people > 0 && plural(people, 'employee'), `${plural(pages.length, 'A4 page')}`]
              .filter(Boolean).join(' · ')}
          </span>
          {multiple && <Button className="lg:hidden" variant="ghost" size="sm" onClick={() => {
            pagesRef.current?.focus({ preventScroll: true });
            pagesRef.current?.scrollIntoView({ block: 'start' });
          }}>Preview sheet</Button>}
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button onClick={handlePrint} loading={checking} disabled={!selected.length}>
            <Printer className="w-4 h-4" aria-hidden="true" />
            {checking ? 'Checking…' : multiple ? 'Print labels' : 'Print label'}
          </Button>
        </>
      )}
    >
      <div className="space-y-4">
        {!printed && skipped > 0 && (
          <p role="alert" className="text-sm text-warning">
            {skipped} {skipped === 1 ? 'asset needs' : 'assets need'} a serial number and asset ID before printing.
            {' '}{assets.filter(asset => !printable.includes(asset)).map(asset => asset.assetTag || asset.name).join(', ')}
          </p>
        )}
        {printed ? (
          <div role="status" className="rounded-xl bg-accent/5 p-4 text-sm">
            <p className="font-semibold">Confirm successful labels ({selected.length} of {printed.length})</p>
            <p className="mt-1 text-secondary">Uncheck any that failed. If you cancelled, choose Not printed.</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
            <SegmentedControl size="sm" label="Page orientation" value={orientation} options={ORIENTATIONS} onChange={setOrientation} />
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" className="size-4 accent-accent" checked={cutLines} onChange={e => setCutLines(e.target.checked)} />
              Cutting lines
            </label>
            {hasPeople && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" className="size-4 accent-accent" checked={headings} onChange={e => setHeadings(e.target.checked)} />
                Group by employee
              </label>
            )}
            <p className="text-xs text-secondary basis-full">
              In the print dialog choose A4 and 100% scale (not “Fit to page”){orientation === 'landscape' ? ', and Landscape if it isn’t already set' : ''}.
            </p>
          </div>
        )}

        <div className={multiple && !printed ? 'grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] items-start' : ''}>
          {(multiple || printed) && (
            <div ref={listRef} tabIndex={-1} className="space-y-3 lg:max-h-[60dvh] lg:overflow-y-auto">
              {multiple && !printed && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-primary" aria-live="polite">{selected.length} of {printable.length} selected</span>
                  <Button variant="ghost" size="sm" disabled={busy}
                    onClick={() => toggle(printable.map(a => a.id), selected.length !== printable.length)}>
                    {selected.length === printable.length ? 'Deselect all' : 'Select all'}
                  </Button>
                </div>
              )}
              {checklist.map(group => (
                <fieldset key={group.key} className="min-w-0 rounded-xl border border-border p-2">
                  {group.title && <legend className="px-1 text-xs font-semibold text-primary wrap-anywhere">{group.title}</legend>}
                  {group.labels.map(asset => (
                    <label key={asset.id} className="flex items-start gap-2 p-1.5 rounded-lg text-xs cursor-pointer hover:bg-raised">
                      <input type="checkbox" className="size-4 mt-0.5 accent-accent" disabled={busy}
                        aria-label={`Include ${asset.name} (${asset.assetTag})`}
                        checked={!excluded.has(asset.id)}
                        onChange={e => toggle([asset.id], e.target.checked)} />
                      <span className="min-w-0 wrap-anywhere">
                        <span className="block font-medium text-primary">{asset.name}</span>
                        <span className="text-secondary"><span className="font-mono">{asset.assetTag}</span>
                          {asset.result && asset.result !== 'verified' && ` · ${asset.result === 'pending' ? 'not checked' : asset.result}`}
                          {asset.printedAt && !printed && ' · printed before'}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          )}
          {!printed && (
            <div ref={pagesRef} tabIndex={-1} className="min-w-0 rounded-xl bg-raised p-3 sm:p-4">
              {multiple && <Button className="lg:hidden mb-2" size="sm" variant="secondary" onClick={() => {
                listRef.current?.focus({ preventScroll: true });
                listRef.current?.scrollIntoView({ block: 'start' });
              }}>Back to selection</Button>}
              {pages.length ? (
                <LabelPages pages={pages} orientation={orientation} cutLines={cutLines}
                  footer={footer} />
              ) : <p className="text-sm text-secondary text-center py-10">{printable.length ? 'Select at least one label.' : 'No printable labels.'}</p>}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
