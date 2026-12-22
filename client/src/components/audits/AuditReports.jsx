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
  employees: 'Current holdings and the latest audit for each employee. Set a date range to see the last completed checklist per employee in that period.',
  assets: 'One finding per item per audit. Open an audit to see earlier edits. Cancelled audits are excluded.',
  missing: 'Assets whose most recent check was Missing. A later check that finds one takes it off this report.',
  damaged: 'Assets whose most recent check was Damaged.',
};

const showCell = (column, value) => {
  if (value === null || value === undefined || value === '') return '—';
  return column.type === 'datetime' ? formatDateTime(value) : String(value);
};

/** Audit reports on screen, with the same rows as Excel or PDF. */
export default function AuditReports({ type, revision, from, onFromChange, onTypeChange, onOpenAudit }) {
  const [filters, setFilters] = useState({ to: '', q: '' });
  const [loaded, setLoaded] = useState(null); // { key, report } or { key, error }
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(null);
  const q = useDebouncedValue(filters.q.trim(), 300);
  const { to } = filters;
  const invalid = from && to && from > to;
  const key = JSON.stringify([type, from, to, q, attempt, revision]);

  useEffect(() => {
    if (invalid) return undefined;
    const controller = new AbortController();
    assetAuditsApi.report(type, { from, to, q }, controller.signal)
      .then(report => { if (!controller.signal.aborted) setLoaded({ key, report }); })
      .catch(err => { if (!controller.signal.aborted) setLoaded({ key, error: err.response?.data?.message || 'Could not load the report' }); });
    return () => controller.abort();
  }, [key, type, from, to, q, invalid]);

  const current = !invalid && q === filters.q.trim() && loaded?.key === key ? loaded : null;
  const report = current?.report;

  const download = async format => {
    setBusy(format);
    try {
      const res = await assetAuditsApi.reportFile(type, { from, to, q }, format);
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
        <SegmentedControl className="max-sm:grid! max-sm:grid-cols-2 max-sm:w-full" size="sm" label="Report" value={type} options={AUDIT_REPORTS} onChange={onTypeChange} />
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
      <div className="flex flex-wrap items-end gap-3 max-sm:grid max-sm:grid-cols-2 max-sm:[&_label]:min-w-0 max-sm:[&_input]:min-w-0 text-xs text-secondary">
        <label className="flex-1 min-w-48 max-sm:col-span-2">Search
          <input type="search" className={`${controlClass()} bg-surface! mt-1`} maxLength={100} value={filters.q} onChange={set('q')}
            placeholder={type === 'employees' ? 'Name, email or department' : 'Asset, Asset ID, serial, employee or department'} />
        </label>
        <label>From<input type="date" className={`${controlClass(invalid)} bg-surface! mt-1`} max={to || undefined} value={from} onChange={e => onFromChange(e.target.value)} /></label>
        <label>To<input type="date" className={`${controlClass(invalid)} bg-surface! mt-1`} min={from || undefined} value={to} onChange={set('to')} /></label>
        {(from || to || filters.q) && <Button variant="ghost" onClick={() => { onFromChange(''); setFilters({ to: '', q: '' }); }}>Clear</Button>}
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
            {from || to || q ? 'No results match these filters.' : type === 'missing' ? 'No missing assets.' : type === 'damaged' ? 'No damaged assets.' : 'Nothing to report.'}
          </p>
        ) : (
          <>
            <p className="text-xs text-secondary" role="status">
              {report.total > report.rows.length
                ? `Showing the first ${report.rows.length} of ${report.total} rows. Excel and PDF include all of them.`
                : `${report.total} row${report.total === 1 ? '' : 's'}`}
            </p>
            <div className="relative overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm" tabIndex={0} role="region" aria-label={report.title}>
              <table role="table" className="w-full text-sm max-sm:block">
                <thead role="rowgroup" className="max-sm:sr-only bg-raised/60 text-left text-xs text-secondary">
                  <tr>{report.columns.map(column => <th key={column.key} scope="col" className="px-3 py-2.5 font-semibold whitespace-nowrap">{column.header}</th>)}
                    <th scope="col" className="px-3 py-2.5"><span className="sr-only">Audit</span></th></tr>
                </thead>
                <tbody role="rowgroup" className="max-sm:block divide-y divide-border">
                  {report.rows.map((row, index) => (
                    <tr role="row" key={index} className="align-top max-sm:grid max-sm:grid-cols-2 max-sm:gap-3 max-sm:p-4 hover:bg-raised/40">
                      {report.columns.map(column => (
                        <td role="cell" key={column.key} style={{ '--column-width': `${column.width * 0.4}rem` }}
                          className={`min-w-0 sm:min-w-[var(--column-width)] sm:px-3 sm:py-2.5 sm:max-w-72 wrap-anywhere ${column.width > 28 ? 'max-sm:col-span-2' : ''} ${['assetTag', 'serial'].includes(column.key) ? 'font-mono text-xs' : ''} ${column.type ? 'sm:whitespace-nowrap tabular-nums' : ''}`}>
                          <span aria-hidden="true" className="block sm:hidden text-secondary text-xs font-sans mb-1">{column.header}</span>
                          {showCell(column, row[column.key])}
                        </td>
                      ))}
                      <td role="cell" className="sm:sticky sm:right-0 bg-surface sm:px-3 sm:py-1.5 max-sm:col-span-2 empty:hidden">
                        {row.auditId && <Button size="sm" variant="ghost" aria-label={`Open audit for ${row.employee || row.name} (#${row.auditId})`} onClick={() => onOpenAudit(row.auditId)}>Open</Button>}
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
