import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ImportResultsPanel from '../inventory/ImportResultsPanel';
import { formatImportError } from '../../utils/importResults';
import { Download, FileSpreadsheet, Upload, ArrowRight, Loader2 } from 'lucide-react';
import Button from '../ui/Button';
import { getImportErrorMessage, importAssetsCsv, importAssetsExcel } from '../../api/assetsApi';
import { downloadImportTemplate } from '../../utils/importTemplate';

const TEMPLATE_URL = '/asset-import-template.csv';

const COLUMN_GUIDE = [
  ['category', 'Required. Must match an existing category, e.g. Laptop, Monitor, Keyboard & Mouse, Audio & Headset, Adaptor.'],
  ['serial_number', 'Use a unique serial or leave it blank to generate one. Format long numbers as text to prevent rounding in Excel.'],
  ['name', 'Optional when brand and model are filled (name becomes "brand model").'],
  ['status', 'available, in-use, retired, or returned (client assets handed back to the client). Empty means in-use when assigned, otherwise available. Client-owned assets are never available: assigned (in-use) or returned.'],
  ['assigned_to_email', 'Use an existing employee’s email. Only for in-use assets. An item someone gave back is available with this column empty (put "Returned by … on …" in notes). To keep the return on their history, use the Excel template instead.'],
  ['location', 'Must match an office location, e.g. Bangalore, Mumbai, Delhi, Hyderabad.'],
  ['ownership', 'company (default) or client. Filling client_name implies client.'],
  ['cost', 'Purchase price in rupees with up to 2 decimals, e.g. 82950, 1,234.50 or Rs. 500. Negative or unreadable amounts are rejected.'],
  ['dates', 'Use DD/MM/YYYY or YYYY-MM-DD for assigned_date, purchase_date, warranty_expiry_date, received_on and return_date (1900–2100).'],
  ['parent_serial', 'Enter the parent device’s serial to link an accessory.'],
];

function prepareReport(data, excel) {
  if (excel) return data;
  return {
    ...data,
    skipped: (data.skipped || []).map(row => formatImportError({ ...row, messages: row.reason })),
    warnings: data.unknownColumns?.length ? [`Ignored columns — ${data.unknownColumns.join(', ')}`] : [],
  };
}

export default function BulkAssetUpload({ setWorking }) {
  const input = useRef(null);
  const lock = useRef(false);
  const [file, setFile] = useState(null);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const excel = /\.xlsx$/i.test(file?.name);
  const done = report && !report.dryRun;

  function reset() {
    setFile(null);
    setReport(null);
    setError('');
    input.current.value = '';
  }

  async function run(selected, dryRun) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setWorking(true);
    setError('');
    const workbook = /\.xlsx$/i.test(selected.name);
    try {
      const upload = workbook ? importAssetsExcel : importAssetsCsv;
      const response = await upload(selected, { dryRun });
      const data = response.data?.data;
      if (data?.dryRun !== dryRun || !Number.isInteger(data.imported)) {
        throw new Error('Unexpected import response');
      }
      setReport(prepareReport(data, workbook));
    } catch (err) {
      setReport(null);
      if (!dryRun) setError('Import could not be confirmed. Check Inventory before trying again. ' + getImportErrorMessage(err));
      else if (err.message === 'Unexpected import response') setError('Could not read the preview. Check the file again.');
      else setError(getImportErrorMessage(err));
    } finally {
      lock.current = false;
      setBusy(false);
      setWorking(false);
    }
  }

  function choose(files) {
    if (lock.current || !files?.length) return;
    const selected = files[0];
    const count = files.length;
    reset();
    if (count !== 1) return setError('Choose one file at a time.');
    const workbook = /\.xlsx$/i.test(selected.name);
    if (!workbook && !/\.csv$/i.test(selected.name)) return setError('Choose a CSV or Excel (.xlsx) file.');
    const limit = workbook ? 10 : 5;
    if (!selected.size || selected.size > limit * 1024 * 1024) {
      return setError(`Choose a non-empty ${workbook ? '.xlsx' : '.csv'} file up to ${limit} MB.`);
    }
    setFile(selected);
    run(selected, true);
  }

  return (
    <section className="bg-surface rounded-2xl border border-border p-4 sm:p-6 shadow-sm space-y-5 wrap-anywhere">
      <div>
        <h2 className="font-semibold text-lg text-primary">Import spreadsheet</h2>
        <p className="text-sm text-secondary mt-1">Review changes and row errors before saving anything to Inventory.</p>
      </div>
      <input ref={input} type="file" accept=".csv,.xlsx" className="hidden" onChange={e => choose(e.target.files)} />
      {!file ? (
        <button type="button" onClick={() => input.current.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); choose(e.dataTransfer.files); }}
          className={`w-full border-2 border-dashed rounded-xl py-9 px-3 flex flex-col items-center gap-2 text-sm cursor-pointer transition-colors hover:border-accent hover:bg-accent/5 ${dragging ? 'border-accent bg-accent/10' : 'border-border bg-base/60'}`}>
          <Upload className="size-10 p-2 rounded-xl bg-accent/10 text-accent mb-1" />
          <span className="font-semibold text-accent">Choose a file<span className="hidden sm:inline text-primary"> or drop it here</span></span>
          <span className="text-xs text-secondary">CSV · 5 MB max &nbsp; / &nbsp; XLSX · 10 MB max</span>
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-base/60 p-3">
          {busy ? <Loader2 className="size-5 text-accent animate-spin" /> : <FileSpreadsheet className="size-5 text-accent" />}
          <div className="flex-1 min-w-32">
            <p className="text-sm font-semibold text-primary">{file.name}</p>
            <p role="status" className="text-xs text-secondary">{busy ? report ? 'Importing…' : 'Checking rows…' : `${Math.ceil(file.size / 1024)} KB`}</p>
          </div>
          {error && <Button size="sm" onClick={() => run(file, true)}>Check again</Button>}
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current.click()}>Choose another file</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {report && <>
        {report.importedAssets?.length > 0 && <details>
          <summary className="text-sm text-accent font-medium cursor-pointer py-2">{done ? 'Imported assets' : 'Preview assets'} ({report.importedAssets.length})</summary>
          <ol className="divide-y divide-border max-h-56 overflow-auto text-sm">
            {report.importedAssets.map(row => <li key={row.row} className="py-2 grid sm:grid-cols-[5rem_1fr_1fr] gap-1">
              <span className="text-secondary">Row {row.row}</span><span>{row.name}</span><span className="font-mono text-xs">{row.serial}</span>
            </li>)}
          </ol>
        </details>}
        <ImportResultsPanel result={report} format={excel ? 'Excel' : 'CSV'} confirming={busy}
          onDismiss={reset} onCancel={reset} onConfirm={() => run(file, false)} />
        {done && <Link to="/inventory?ownership=all" className="inline-flex items-center gap-2 text-accent text-sm font-semibold">View Inventory <ArrowRight className="size-4" /></Link>}
      </>}
      {!report && !busy && <div className="grid sm:grid-cols-2 gap-3">
        <a href={TEMPLATE_URL} download className="rounded-xl border border-border hover:border-accent p-4 transition-colors">
          <span className="flex items-center justify-between font-semibold text-sm text-accent">CSV template <Download className="size-4" /></span>
          <p className="mt-1 text-xs text-secondary">Add new assets. Replace the sample rows. Existing serials are skipped.</p>
        </a>
        <button type="button" onClick={downloadImportTemplate} className="rounded-xl border border-border hover:border-accent p-4 text-left cursor-pointer transition-colors">
          <span className="flex items-center justify-between font-semibold text-sm text-accent">Excel template <Download className="size-4" /></span>
          <span className="block mt-1 text-xs text-secondary">Add or update assets with dropdowns, examples and handover history.</span>
        </button>
      </div>}
      <details className="border-t border-border pt-3">
        <summary className="py-2 cursor-pointer text-sm font-medium text-primary">CSV column guide</summary>
        <dl className="grid gap-3 text-sm mt-2">
          {COLUMN_GUIDE.map(([column, description]) => <div key={column} className="grid sm:grid-cols-[10rem_1fr] gap-1 sm:gap-3">
            <dt className="font-mono text-xs text-accent">{column}</dt><dd className="text-secondary">{description}</dd>
          </div>)}
        </dl>
      </details>
    </section>
  );
}
