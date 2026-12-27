import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, ChevronDown, ChevronRight, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import Button from '../ui/Button';
import { buildSkippedRowsCsv, downloadCsv } from '../../utils/csv';
import { todayLocalISO } from '../../utils/dates';
import { formatImportError, importProblemReasons } from '../../utils/importResults';

function Stat({ label, value, tone = 'text-primary' }) {
  return (
    <div className="bg-surface/70 border border-border/60 rounded-lg px-3 py-2 min-w-[96px]">
      <span className={`block text-lg font-bold leading-tight ${tone}`}>{value}</span>
      <span className="block text-[11px] text-secondary uppercase tracking-wider">{label}</span>
    </div>
  );
}

function ProblemList({ title, items, tone, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  if (items.length === 0) return null;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className={`inline-flex items-center gap-1 text-xs font-medium ${tone} hover:underline cursor-pointer`}
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        {open ? 'Hide' : 'Show'} {items.length} {title}
      </button>
      {open && (
        <ol className="mt-2 max-h-60 overflow-y-auto bg-surface/70 border border-border/60 rounded-lg divide-y divide-border/40 text-xs text-secondary">
          {items.map((text, i) => (
            <li key={i} className="px-3 py-1.5 wrap-anywhere">{text}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

// Summary of an Excel import. For a dry run (result.dryRun) it shows what
// would happen and asks for confirmation; after a real import it lists what
// was done. Errors, skipped rows and warnings can be downloaded as a CSV.
export default function ImportResultsPanel({ result, onDismiss, onConfirm, onCancel, onDownloadTemplate, confirming = false, format = 'Excel' }) {
  if (!result) return null;

  const skipped = Array.isArray(result.skipped) ? result.skipped : [];
  const errors = Array.isArray(result.errors) ? result.errors : [];
  const warnings = Array.isArray(result.warnings) ? result.warnings : [];
  const categoriesCreated = Array.isArray(result.categoriesCreated) ? result.categoriesCreated : [];
  const imported = result.imported ?? 0;
  // Assets already in inventory changed to match the sheet ("SERIAL: From → To").
  const updated = Array.isArray(result.updated) ? result.updated : [];
  const unchanged = result.unchanged ?? 0;
  const changes = imported + updated.length;
  const isCheck = Boolean(result.dryRun);
  const hasProblems = skipped.length > 0 || errors.length > 0 || warnings.length > 0;

  const handleDownload = () => {
    const stamp = todayLocalISO();
    downloadCsv(`AssetTrack_import_problems_${stamp}.csv`, buildSkippedRowsCsv(importProblemReasons(result)));
  };

  const title = isCheck
    ? `${format} file checked: ${imported} ${imported === 1 ? 'asset' : 'assets'} ready to import${
      updated.length ? `, ${updated.length} to update` : ''}. Nothing has been saved yet.`
    : `${format} import finished: ${imported} imported${updated.length ? `, ${updated.length} updated` : ''}`;

  return (
    <div className={`rounded-xl p-4 text-sm shadow-sm border ${
      errors.length > 0 ? 'bg-danger/5 border-danger/30' : hasProblems ? 'bg-warning/5 border-warning/30' : 'bg-success/10 border-success/20'
    }`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div role="status" className="flex flex-1 min-w-40 items-center gap-2 font-semibold text-primary">
          {errors.length > 0
            ? <XCircle className="w-4 h-4 text-danger shrink-0" />
            : hasProblems
              ? <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
              : <CheckCircle2 className="w-4 h-4 text-success shrink-0" />}
          <span>{title}</span>
        </div>
        {!isCheck && (
          <Button variant="ghost" size="sm" onClick={onDismiss}>
            Dismiss
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3">
        <Stat label={isCheck ? 'Ready to import' : 'Imported'} value={imported} tone="text-success" />
        {updated.length > 0 && <Stat label={isCheck ? 'To update' : 'Updated'} value={updated.length} tone={updated.length ? 'text-accent' : 'text-primary'} />}
        {unchanged > 0 && <Stat label="Already in inventory" value={unchanged} />}
        <Stat label="Errors" value={errors.length} tone={errors.length ? 'text-danger' : 'text-primary'} />
        <Stat label="Skipped" value={skipped.length} tone={skipped.length ? 'text-warning' : 'text-primary'} />
        {warnings.length > 0 && <Stat label="Warnings" value={warnings.length} tone={warnings.length ? 'text-warning' : 'text-primary'} />}
        {categoriesCreated.length > 0 && <Stat label={isCheck ? 'Categories to create' : 'Categories created'} value={categoriesCreated.length} />}
        {(result.generatedSerials ?? 0) > 0 && <Stat label="Serials generated" value={result.generatedSerials ?? 0} />}
        {(result.handovers ?? 0) > 0 && <Stat label="Handovers" value={result.handovers ?? 0} />}
      </div>

      {onDownloadTemplate && (result.legacyFormat || errors.length > 0) && (
        <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2.5">
          <p className="text-xs text-secondary sm:mr-auto">
            {result.legacyFormat
              ? 'This file uses the old free-text layout, so statuses and returns were guessed from Comments. '
                + 'Copy the rows into the template (dropdowns for Status, Category, Location and employee email) for an exact import.'
              : 'Fix the rows below in the template: its dropdowns and "How to fill" sheet prevent most of these errors.'}
          </p>
          <Button variant="secondary" size="sm" onClick={onDownloadTemplate} className="shrink-0">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Download template
          </Button>
        </div>
      )}

      {categoriesCreated.length > 0 && (
        <p className="text-xs text-secondary mt-2">
          {isCheck ? 'Categories that will be created' : 'New categories'}: {categoriesCreated.join(', ')}
        </p>
      )}

      {updated.length > 0 && (
        <div className="mt-3">
          <ProblemList
            title={isCheck
              ? `${updated.length === 1 ? 'asset' : 'assets'} already in inventory will change to match the sheet`
              : `${updated.length === 1 ? 'asset' : 'assets'} changed to match the sheet`}
            items={updated}
            tone="text-accent"
            defaultOpen={isCheck}
          />
        </div>
      )}

      {hasProblems && (
        <div className="mt-3 space-y-2">
          <ProblemList
            title={`${errors.length === 1 ? 'row' : 'rows'} with errors`}
            items={errors.map(formatImportError)}
            tone="text-danger"
            defaultOpen={isCheck}
          />
          <ProblemList
            title={`skipped ${skipped.length === 1 ? 'reason' : 'reasons'}`}
            items={skipped}
            tone="text-warning"
          />
          <ProblemList
            title={warnings.length === 1 ? 'warning' : 'warnings'}
            items={warnings}
            tone="text-warning"
            defaultOpen={isCheck}
          />
          <Button variant="secondary" size="sm" className="max-w-full h-auto! py-2" onClick={handleDownload}>
            <Download className="w-3.5 h-3.5" />
            Download problem rows (CSV)
          </Button>
        </div>
      )}

      {isCheck && (
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-end gap-3 mt-4">
          {errors.length > 0 && changes > 0 && (
            <p className="text-xs text-secondary sm:mr-auto">{format === 'CSV' ? 'Invalid rows are skipped. Check any accessory linking errors separately.' : 'Rows with errors will be left out.'}</p>
          )}
          <Button variant="secondary" size="sm" onClick={onCancel} disabled={confirming}>
            Cancel
          </Button>
          <Button size="sm" className="max-w-full h-auto! py-2" onClick={onConfirm} loading={confirming} disabled={changes === 0}>
            <Upload className="w-4 h-4" />
            {changes === 0
              ? 'Nothing to import'
              : imported === 0
                ? `Update ${updated.length} asset${updated.length === 1 ? '' : 's'}`
                : `Import ${imported} asset${imported === 1 ? '' : 's'}${updated.length ? `, update ${updated.length}` : ''}`}
          </Button>
        </div>
      )}
    </div>
  );
}
