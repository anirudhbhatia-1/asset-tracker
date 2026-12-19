import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertCircle, FileSpreadsheet, FileText } from 'lucide-react';
import { assetAuditsApi } from '../../api/assetAuditsApi';
import { blobErrorMessage, downloadBlob } from '../../utils/download';
import { toLocalISODate } from '../../utils/dates';
import { AUDIT_REPORTS } from '../../utils/assetAudits';
import { formatDateTime } from '../../utils/formatters';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import Button from '../ui/Button';
import SegmentedControl from '../ui/SegmentedControl';
import { controlClass } from '../ui/fieldStyles';

const HINTS = {
  employees: 'Each employee’s latest audit. Dates pick audits completed in that period.',
  assets: 'Every check recorded for every asset, from all audits.',
  missing: 'Assets whose most recent check was Missing. A later check that finds one takes it off this report.',
  damaged: 'Assets whose most recent check was Damaged.',
};

const showCell = (column, value) => {
  if (value === null || value === undefined || value === '') return '—';
  return column.type === 'datetime' ? formatDateTime(value) : String(value);
};

/** Audit reports on screen, with the same rows as Excel or PDF. */
export default function AuditReports({ type, onTypeChange, onOpenAudit }) {
  const [filters, setFilters] = useState({ from: '', to: '', q: '' });
  const [loaded, setLoaded] = useState(null); // { key, report } or { key, error }
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(null);
  const q = useDebouncedValue(filters.q.trim(), 300);
  const { from, to } = filters;
  const invalid = from && to && from > to;
  const key = JSON.stringify([type, from, to, q, attempt]);

  useEffect(() => {
    if (invalid) return undefined;
    const controller = new AbortController();
    assetAuditsApi.report(type, { from, to, q }, controller.signal)
      .then(report => { if (!controller.signal.aborted) setLoaded({ key, report }); })
      .catch(err => { if (!controller.signal.aborted) setLoaded({ key, error: err.response?.data?.message || 'Could not load the report' }); });
    return () => controller.abort();
  }, [key, type, from, to, q, invalid]);

  const current = !invalid && loaded?.key === key ? loaded : null;
  const report = current?.report;

  const download = async format => {
    setBusy(format);
    try {
      const res = await assetAuditsApi.reportFile(type, { from, to, q: filters.q.trim() }, format);
      downloadBlob(res.data, `AssetTrack_${report?.fileName || 'Audit_Report'}_${toLocalISODate(new Date())}.${format}`);
    } catch (err) {
      toast.error(await blobErrorMessage(err, 'Could not create the file'));
    } finally {
      setBusy(null);
    }
  };
  const set = field => e => setFilters({ ...filters, [field]: e.target.value });

  return (
    <section aria-label="Audit reports" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl label="Report" value={type} options={AUDIT_REPORTS} onChange={onTypeChange} />
        <div className="flex gap-2">
          <Button variant="secondary" disabled={!report || !!busy} loading={busy === 'xlsx'} onClick={() => download('xlsx')}>
            <FileSpreadsheet className="size-4" aria-hidden="true" />Excel
          </Button>
          <Button variant="secondary" disabled={!report || !!busy} loading={busy === 'pdf'} onClick={() => download('pdf')}>
            <FileText className="size-4" aria-hidden="true" />PDF
          </Button>
        </div>
      </div>
      <p className="text-sm text-secondary">{HINTS[type]}</p>
      <div className="flex flex-wrap items-end gap-3 text-xs text-secondary">
        <label className="flex-1 min-w-48">Search
          <input type="search" className={`${controlClass()} bg-surface! mt-1`} maxLength={100} value={filters.q} onChange={set('q')}
            placeholder={type === 'employees' ? 'Name, email or department' : 'Asset, Asset ID, serial, employee or department'} />
        </label>
        <label>From<input type="date" className={`${controlClass(invalid)} bg-surface! mt-1`} max={to || undefined} value={from} onChange={set('from')} /></label>
        <label>To<input type="date" className={`${controlClass(invalid)} bg-surface! mt-1`} min={from || undefined} value={to} onChange={set('to')} /></label>
        {(from || to || filters.q) && <Button variant="ghost" onClick={() => setFilters({ from: '', to: '', q: '' })}>Clear</Button>}
      </div>

      {invalid ? <p role="alert" className="text-sm text-error">The start date is after the end date.</p>
        : current?.error ? (
          <div role="alert" className="bg-error/10 text-error rounded-lg p-4 flex flex-wrap items-center gap-3 text-sm">
            <AlertCircle className="size-5 shrink-0" aria-hidden="true" />{current.error}
            <Button variant="secondary" onClick={() => setAttempt(n => n + 1)}>Retry</Button>
          </div>
        ) : !report ? (
          <div role="status" className="space-y-2 text-sm text-secondary">Loading report…
            {[1, 2, 3].map(i => <div key={i} className="h-10 rounded-lg bg-raised animate-pulse" />)}
          </div>
        ) : !report.rows.length ? (
          <p className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-secondary">
            {type === 'missing' ? 'No missing assets.' : type === 'damaged' ? 'No damaged assets.' : 'Nothing to report.'}
          </p>
        ) : (
          <>
            <p className="text-xs text-secondary" role="status">
              {report.total > report.rows.length
                ? `Showing the first ${report.rows.length} of ${report.total} rows. Excel and PDF include all of them.`
                : `${report.total} row${report.total === 1 ? '' : 's'}`}
            </p>
            <div className="relative overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm" tabIndex={0} role="region" aria-label={report.title}>
              <table className="w-full text-sm">
                <thead className="bg-raised/60 text-left text-xs text-secondary">
                  <tr>{report.columns.map(column => <th key={column.key} scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">{column.header}</th>)}
                    <th scope="col" className="px-3 py-2.5"><span className="sr-only">Audit</span></th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {report.rows.map((row, index) => (
                    <tr key={index} className="align-top">
                      {report.columns.map(column => (
                        <td key={column.key} style={{ minWidth: `${column.width * 0.4}rem` }} className={`px-3 py-2.5 max-w-72 break-words ${['assetTag', 'serial'].includes(column.key) ? 'font-mono text-xs whitespace-nowrap' : ''} ${column.type ? 'whitespace-nowrap tabular-nums' : ''}`}>
                          {showCell(column, row[column.key])}
                        </td>
                      ))}
                      <td className="px-3 py-1.5">
                        {row.auditId && <Button size="sm" variant="ghost" onClick={() => onOpenAudit(row.auditId)}>Open</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
    </section>
  );
}
