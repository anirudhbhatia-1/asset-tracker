import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import useAssets, { fetchAssetsList } from '../hooks/useAssets';
import { samePrintDetails } from '../utils/labelSelection';
import useCategories from '../hooks/useCategories';
import { useAuth } from '../context/AuthContext';
import { exportAssetsExcel, getImportErrorMessage, importAssetsExcel } from '../api/assetsApi';
import useBulkAssetActions from '../hooks/useBulkAssetActions';
import { downloadBlob, exportFilename } from '../utils/download';
import { downloadImportTemplate } from '../utils/importTemplate';
import { BULK_SELECTION_LIMIT, focusSelectionAnchor, selectedAssetsOf, setManySelected, toggleSelected } from '../utils/assetSelection';
import BulkActionBar from '../components/inventory/BulkActionBar';
import BulkAssignSelectedModal from '../components/inventory/BulkAssignSelectedModal';
import BulkReturnModal from '../components/inventory/BulkReturnModal';
import BulkEditModal from '../components/inventory/BulkEditModal';
import QrLabelsModal from '../components/inventory/QrLabelsModal';
import toast from 'react-hot-toast';
import { LayoutSwitch, Pagination, SortControl } from '../components/inventory/InventoryControls';
import SearchBar from '../components/inventory/SearchBar';
import FilterToolbar from '../components/inventory/FilterToolbar';
import ActiveFilters from '../components/inventory/ActiveFilters';
import AssetTable from '../components/inventory/AssetTable';
import AssetGrid from '../components/inventory/AssetGrid';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import ImportResultsPanel from '../components/inventory/ImportResultsPanel';
import BulkItemsView from '../components/stock/BulkItemsView';
import Button from '../components/ui/Button';
import SegmentedControl, { SegmentPanel } from '../components/ui/SegmentedControl';
import { Package, Plus, RefreshCw, Boxes, Download, Upload, Loader2, SlidersHorizontal, ChevronDown, FileSpreadsheet } from 'lucide-react';
import { SORT_FIELDS, sortAssets, viewFromParams, withViewParam, countActiveFilters, initialViewMode } from '../utils/inventoryView';

// Serialized assets (default) or bulk items kept as a count (?view=bulk).
const INVENTORY_VIEWS = [
  { value: 'assets', label: 'Assets', icon: Package },
  { value: 'bulk', label: 'Bulk items', icon: Boxes },
];

const OWNERSHIP_OPTIONS = [
  { value: 'company', label: 'Company' },
  { value: 'client', label: 'Client' },
  { value: 'all', label: 'All' },
];

const VIEW_MODE_KEY = 'inventoryViewMode';
// Set once the user picks list/grid themselves; until then phones get cards.
const VIEW_MODE_CHOSEN_KEY = 'inventoryViewModeChosen';

const readStorage = (key) => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const writeStorage = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
};
const isPhoneWidth = () => {
  try { return window.matchMedia('(max-width: 767px)').matches; } catch { return false; }
};

// Icon buttons in the header toolbar: 40px tap targets on phones.
const TOOLBAR_TEXT_BUTTON = 'inline-flex items-center justify-center gap-2 min-w-10 min-h-10 md:min-w-0 md:min-h-0 p-2.5 md:px-2.5 md:py-1.5 rounded-lg text-xs font-medium text-secondary hover:text-primary hover:bg-raised transition-colors cursor-pointer';

export default function Inventory() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasPermission } = useAuth();
  const inventoryView = viewFromParams(searchParams);
  const isBulk = inventoryView === 'bulk';
  const canCategories = hasPermission('categories:read');
  const { categories, error: categoryError, refresh: retryCategories } = useCategories(!isBulk && canCategories);
  const [searchReset, setSearchReset] = useState(0);
  const searchQuery = searchParams.get('q') || '';
  const selectedCategoryId = searchParams.get('categoryId') || 'all';
  const selectedStatus = searchParams.get('status') || 'all';
  const selectedLocation = searchParams.get('location') || 'all';
  const selectedWarranty = searchParams.get('warranty') || 'all';
  const ownership = OWNERSHIP_OPTIONS.find(option => option.value === searchParams.get('ownership'))?.value || 'company';
  const sortField = SORT_FIELDS.includes(searchParams.get('sort')) ? searchParams.get('sort') : 'updatedAt';
  const sortDirection = searchParams.get('order') === 'asc' ? 'asc' : 'desc';
  const [perPage, setPerPage] = useState(() => {
    const size = Number(readStorage('inventoryPageSize'));
    return [25, 50, 100].includes(size) ? size : 25;
  });
  const [exporting, setExporting] = useState(false);
  const canCreateAssets = hasPermission('assets:create');
  const canImportAssets = hasPermission('assets:import');
  const canExportAssets = hasPermission('assets:export');
  const canAssignAssets = hasPermission('assets:assign');
  const canUpdateAssets = hasPermission('assets:update') && (canCategories || hasPermission('locations:read'));
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  // The checked (dry-run) file waiting for the user to confirm the import.
  const [pendingImportFile, setPendingImportFile] = useState(null);
  const fileInputRef = useRef(null);

  const [bulkCreateOpen, setBulkCreateOpen] = useState(false);

  const handleSelectView = (value) => {
    setSearchParams((current) => withViewParam(current, value), { replace: true });
  };

  // Keep advanced filters out of the way until requested.
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Bulk items are filtered by name on the page (kept out of the URL's `q`,
  // which drives the asset search).
  const [bulkSearch, setBulkSearch] = useState('');

  const [viewMode, setViewModeState] = useState(() => {
    const stored = readStorage(VIEW_MODE_KEY);
    // A stored 'grid' predates the flag and could only have been picked by hand.
    const userChosen = readStorage(VIEW_MODE_CHOSEN_KEY) === '1' || stored === 'grid';
    return initialViewMode({ stored, userChosen, isPhone: isPhoneWidth() });
  });

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const adapt = () => {
      if (readStorage(VIEW_MODE_CHOSEN_KEY) !== '1' && readStorage(VIEW_MODE_KEY) !== 'grid') {
        setViewModeState(media.matches ? 'grid' : 'list');
      }
    };
    media.addEventListener('change', adapt);
    return () => media.removeEventListener('change', adapt);
  }, []);

  // Only an explicit pick is remembered (so phones keep defaulting to cards).
  const setViewMode = (mode) => {
    setViewModeState(mode);
    writeStorage(VIEW_MODE_KEY, mode);
    writeStorage(VIEW_MODE_CHOSEN_KEY, '1');
  };

  // Keep the URL as the single source of truth so Back and deep links
  // restore the same search, page and order in either layout.
  const updateParams = useCallback((changes) => {
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    for (const [key, value] of Object.entries(changes)) {
      if (value == null || value === '') next.delete(key);
      else next.set(key, value);
    }
    // Commit before the next control can build a URL from stale filters.
    setSearchParams(next, { replace: true, flushSync: true });
  }, [searchParams, setSearchParams]);

  const handleSearchChange = useCallback(q => updateParams({ q }), [updateParams]);
  const choose = key => value => updateParams({ [key]: value === 'all' ? null : value });
  const handleSelectOwnership = value => {
    const incompatible = (value === 'client' && ['available', 'retired'].includes(selectedStatus)) ||
      (value === 'company' && selectedStatus === 'returned');
    updateParams({ ownership: value === 'company' ? null : value, ...(incompatible && { status: null }) });
  };
  const handleSort = (field, direction) => updateParams({
    sort: field, order: direction || (sortField === field && sortDirection === 'asc' ? 'desc' : 'asc'),
  });

  // Construct query filters object for API
  const filters = useMemo(() => {
    const obj = {};
    if (searchQuery) obj.q = searchQuery;
    if (selectedCategoryId !== 'all') obj.categoryId = selectedCategoryId;
    if (selectedStatus !== 'all') obj.status = selectedStatus;
    if (selectedLocation !== 'all') obj.location = selectedLocation;
    if (selectedWarranty !== 'all') obj.warranty = selectedWarranty;
    if (ownership !== 'all') obj.assetType = ownership;
    return obj;
  }, [searchQuery, selectedCategoryId, selectedStatus, selectedLocation, selectedWarranty, ownership]);

  // Assets aren't loaded while Bulk items is shown; switching back renders
  // the cached list at once and refreshes it.
  const { assets, loading: assetsLoading, refreshing: assetsRefreshing, showingPrevious, error, refresh } = useAssets(filters, { enabled: !isBulk });

  const sorted = useMemo(() => sortAssets(assets, sortField, sortDirection), [assets, sortField, sortDirection]);
  const pages = Math.max(1, Math.ceil(sorted.length / perPage));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(searchParams.get('page')) || 1)));
  const start = (page - 1) * perPage;
  const visibleAssets = sorted.slice(start, start + perPage);
  const changePage = value => {
    updateParams({ page: value > 1 ? value : null });
    resultsRegionRef.current?.focus({ preventScroll: true });
    resultsRegionRef.current?.scrollIntoView({ block: 'start' });
  };
  const pagination = <Pagination page={page} pages={pages} onPage={changePage} />;

  // Bulk selection (Assets view). Cleared whenever the filters or the view
  // change; otherwise only ids still in the list count.
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkDialog, setBulkDialog] = useState(null); // 'assign' | 'return' | 'edit' | 'qr'
  const [bulkExporting, setBulkExporting] = useState(false);
  const selectionScope = `${inventoryView}|${JSON.stringify(filters)}`;
  const [lastSelectionScope, setLastSelectionScope] = useState(selectionScope);
  if (selectionScope !== lastSelectionScope) {
    setLastSelectionScope(selectionScope);
    if (selectedIds.size) setSelectedIds(new Set());
    if (bulkDialog) setBulkDialog(null);
  }
  const selectedAssets = useMemo(() => selectedAssetsOf(assets, selectedIds), [assets, selectedIds]);
  // The label sheet can group by whoever has each asset.
  const labelAssets = useMemo(() => selectedAssets.map((a) => (a.status === 'in-use' && a.assigneeName
    ? { ...a, employeeId: a.assignedTo, employeeName: a.assigneeName, employeeEmail: a.assigneeEmail } : a)), [selectedAssets]);
  const selectedIdList = useMemo(() => selectedAssets.map((a) => a.id), [selectedAssets]);
  const revisions = selectedAssets.every(asset => asset.revision)
    ? Object.fromEntries(selectedAssets.map(asset => [asset.id, asset.revision])) : undefined;
  const validateLabels = async (items, signal) => {
    const current = new Map((await fetchAssetsList(filters)).map(asset => [asset.id, asset]));
    if (signal.aborted) return false;
    const unchanged = items.every(item => {
      const fresh = current.get(item.id);
      return samePrintDetails(fresh, item) && fresh.serialNumber === item.serialNumber
        && fresh.assignedTo === item.assignedTo && fresh.assigneeName === item.assigneeName
        && fresh.assigneeEmail === item.assigneeEmail;
    });
    if (!unchanged) {
      setBulkDialog(null);
      refresh();
      toast.error('Label details changed. Review the updated selection before printing.');
    }
    return unchanged;
  };
  const applySelection = useCallback(next => {
    if (next.size > BULK_SELECTION_LIMIT) {
      toast.error(`Select up to ${BULK_SELECTION_LIMIT} assets at once. Choose fewer or clear your selection.`, { id: 'selection-limit' });
      return;
    }
    setSelectedIds(next);
  }, []);
  const toggleSelect = useCallback(id => applySelection(toggleSelected(selectedIds, id)), [applySelection, selectedIds]);
  const selectMany = (ids, checked) => applySelection(setManySelected(selectedIds, ids, checked));
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  const bulk = useBulkAssetActions();
  const closeBulkDialog = () => setBulkDialog(null);

  // Where focus lands after a successful bulk action: clearing the selection
  // unmounts the action bar (which held focus), so it moves to the results
  // region's select-all checkbox instead of falling to <body>.
  const resultsRegionRef = useRef(null);
  const settleFocusAfterBulk = () => focusSelectionAnchor(resultsRegionRef.current);

  const handleBulkAssign = async (employeeId, note, employeeName) => {
    await bulk.assign(selectedIdList, employeeId, note, employeeName, revisions);
    // Closed before clearing, so the dialog fades out with its own text.
    closeBulkDialog();
    clearSelection();
    settleFocusAfterBulk();
  };
  const handleBulkReturn = async (note) => {
    await bulk.returnAssets(selectedIdList, note, revisions);
    closeBulkDialog();
    clearSelection();
    settleFocusAfterBulk();
  };
  const handleBulkEdit = async (changes) => {
    await bulk.update(selectedIdList, changes, revisions);
    closeBulkDialog();
    clearSelection();
    settleFocusAfterBulk();
  };
  const handleBulkExport = async () => {
    setBulkExporting(true);
    try {
      await bulk.exportSelected(selectedIdList);
    } catch {
      // Toasted by the hook.
    } finally {
      setBulkExporting(false);
    }
  };

  const hasActiveFilters = Boolean(searchQuery) || selectedCategoryId !== 'all' || selectedStatus !== 'all'
    || selectedLocation !== 'all' || selectedWarranty !== 'all';
  // With no filters, an empty list means nothing is registered yet — offer to
  // add assets rather than to clear filters.
  const showNoAssetsYet = !assetsLoading && !showingPrevious && !error && !hasActiveFilters && !assets.length;
  const handleClearFilters = () => {
    setSearchReset(n => n + 1);
    updateParams({ q: null, categoryId: null, status: null, location: null, warranty: null });
  };
  const handleRemoveFilter = key => updateParams({ [key]: null });

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await exportAssetsExcel();
      downloadBlob(res.data, exportFilename());
      toast.success('Export downloaded successfully');
    } catch {
      toast.error('Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleImportClick = () => fileInputRef.current?.click();

  // Import is check → confirm: the chosen file is first run as a dry run
  // (nothing saved), the panel shows what would happen, and only "Import N
  // assets" uploads it again for real.
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || importing) return;
    // A replacement selection invalidates the old preview even when rejected locally.
    setImportResult(null);
    setPendingImportFile(null);
    if (!file.size || file.size > 10 * 1024 * 1024 || !/\.xlsx$/i.test(file.name)) {
      toast.error('Choose a non-empty .xlsx workbook up to 10 MB.');
      return;
    }
    setImporting(true);
    try {
      const res = await importAssetsExcel(file, { dryRun: true });
      setImportResult(res.data?.data);
      setPendingImportFile(file);
    } catch (err) {
      toast.error(getImportErrorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmImport = async () => {
    if (importing || !pendingImportFile) return;
    setImporting(true);
    try {
      const res = await importAssetsExcel(pendingImportFile);
      const result = res.data?.data;
      setImportResult(result);
      setPendingImportFile(null);
      const updatedCount = result.updated?.length ?? 0;
      toast.success(`Imported ${result.imported} assets${updatedCount ? `, updated ${updatedCount}` : ''}`);
      refresh();
    } catch (err) {
      toast.error(getImportErrorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const handleCancelImport = () => {
    setPendingImportFile(null);
    setImportResult(null);
  };

  const activeFilterCount = countActiveFilters({
    categoryId: selectedCategoryId,
    status: selectedStatus,
    location: selectedLocation,
    warranty: selectedWarranty,
  });

  const assetActions = (
    <div role="group" aria-label="Inventory actions" className="flex items-center gap-1">
      <button
        type="button"
        onClick={refresh}
        disabled={assetsRefreshing || assetsLoading}
        className={TOOLBAR_TEXT_BUTTON}
        title="Refresh list"
        aria-label="Refresh list"
      >
        <RefreshCw className={`size-4 ${assetsLoading || assetsRefreshing ? 'animate-spin text-accent' : ''}`} />
        <span className="hidden sm:inline">Refresh</span>
      </button>

      {canImportAssets && (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={downloadImportTemplate}
            className={TOOLBAR_TEXT_BUTTON}
            title="Download the Excel import template (with dropdowns and examples)"
            aria-label="Download import template"
          >
            <FileSpreadsheet className="size-4" />
            <span className="hidden sm:inline">Template</span>
          </button>
          <button
            type="button"
            onClick={handleImportClick}
            disabled={importing}
            className={`${TOOLBAR_TEXT_BUTTON} disabled:opacity-50`}
            title="Import Excel"
            aria-label="Import Excel"
          >
            {importing
              ? <Loader2 className="size-4 animate-spin text-accent" />
              : <Upload className="size-4" />}
            <span className="hidden sm:inline">
              {importing ? (pendingImportFile ? 'Importing…' : 'Checking…') : 'Import Excel'}
            </span>
          </button>
        </>
      )}

      {canExportAssets && (
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          className={TOOLBAR_TEXT_BUTTON}
          title="Export all assets to Excel"
          aria-label="Export all assets to Excel"
        >
          {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          <span className="hidden sm:inline">Export all</span>
        </button>
      )}
    </div>
  );

  const bulkActions = canCreateAssets && (
    <Button onClick={() => setBulkCreateOpen(true)}>
      <Plus className="w-4 h-4" />
      <span>Add bulk item</span>
    </Button>
  );

  const Results = viewMode === 'list' ? AssetTable : AssetGrid;
  const assetsBody = (
    <>
      {importResult && (
        <ImportResultsPanel
          result={importResult}
          onDismiss={handleCancelImport}
          onConfirm={handleConfirmImport}
          onCancel={handleCancelImport}
          onDownloadTemplate={downloadImportTemplate}
          confirming={importing}
        />
      )}

      <section aria-label="Find assets" className="rounded-2xl border border-border bg-surface p-3 sm:p-4 shadow-xs flex flex-col gap-3">
        <div className="flex flex-col md:flex-row md:items-center gap-2 sm:gap-3">
          <SegmentedControl className="shrink-0" label="Asset ownership" options={OWNERSHIP_OPTIONS}
            value={ownership} onChange={handleSelectOwnership} size="sm" />
          <div className="flex flex-1 min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <SearchBar key={searchReset} label="Search assets by name, model, asset ID, serial number, category, brand, client or employee"
                placeholder="Asset, serial, employee or client…" initialValue={searchQuery} onSearch={handleSearchChange} />
            </div>
            <Button variant="secondary" onClick={() => setFiltersOpen(open => !open)}
              aria-expanded={filtersOpen} aria-controls="inventory-filters" className="h-11! max-sm:px-2!">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              <span>Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}</span>
              <ChevronDown className={`hidden sm:block size-4 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div id="inventory-filters" hidden={!filtersOpen}>
          {filtersOpen && <FilterToolbar categories={categories} ownership={ownership}
            categoryError={categoryError} retryCategories={retryCategories}
            selectedCategoryId={selectedCategoryId} onSelectCategory={choose('categoryId')}
            selectedStatus={selectedStatus} onSelectStatus={choose('status')}
            selectedLocation={selectedLocation} onSelectLocation={choose('location')}
            selectedWarranty={selectedWarranty} onSelectWarranty={choose('warranty')} />}
        </div>
        <ActiveFilters
          searchQuery={searchQuery}
          selectedCategoryId={selectedCategoryId}
          selectedStatus={selectedStatus}
          selectedLocation={selectedLocation}
          selectedWarranty={selectedWarranty}
          categories={categories}
          onRemove={handleRemoveFilter}
          onClearAll={handleClearFilters}
        />
      </section>

      <div ref={resultsRegionRef} tabIndex={-1} className="scroll-mt-20 space-y-3 focus:outline-none">
        {error && (
          <div role="alert" className="bg-danger/5 border border-danger/30 rounded-xl p-4 text-sm flex items-center justify-between gap-3">
            <span>{error}{!showingPrevious && assets.length > 0 && ' Showing the last loaded results.'}</span>
            <Button variant="secondary" size="sm" onClick={refresh}>Retry</Button>
          </div>
        )}
        {!assetsLoading && !showingPrevious && assets.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span role="status" className="text-xs text-secondary font-medium tabular-nums">
              {assetsRefreshing ? 'Updating…' : `${pages > 1 ? `${start + 1}–${start + visibleAssets.length} of ` : ''}${assets.length} ${assets.length === 1 ? 'asset' : 'assets'}`}
            </span>
            <div className="flex flex-wrap gap-1 items-center">
              <SortControl field={sortField} direction={sortDirection} onSort={handleSort} />
              {pagination}
            </div>
          </div>
        )}
      {showNoAssetsYet ? (
        <EmptyState
          title={ownership === 'client' ? 'No client assets yet' : 'No assets yet'}
          description={
            ownership === 'client'
              ? 'No client-owned assets have been recorded.'
              : 'No hardware has been registered in the inventory.'
          }
        >
          {canCreateAssets && (
            <>
              <Link
                to="/inventory/new"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-accent hover:bg-accent/90 text-on-accent shadow-sm transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Add Asset</span>
              </Link>
              {canImportAssets && (
                <p className="text-xs text-secondary mt-3">
                  Adding many at once? Download the{' '}
                  <button type="button" onClick={downloadImportTemplate} className="font-medium text-accent hover:underline">
                    Excel template
                  </button>
                  {' '}and use Import Excel, or use <strong className="text-primary">Bulk upload</strong> on the Add Asset page.
                </p>
              )}
            </>
          )}
        </EmptyState>
      ) : (assetsLoading || showingPrevious || assets.length > 0 || !error) && (
        <Results assets={showingPrevious ? [] : visibleAssets} loading={assetsLoading || showingPrevious}
          sortField={sortField} sortDirection={sortDirection} onSort={handleSort}
          onClearFilters={handleClearFilters} selectedIds={selectedIds}
          onToggleSelect={toggleSelect} onSelectMany={selectMany} />
      )}
      {!showingPrevious && assets.length > 25 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-secondary">
          <label className="flex items-center gap-2">Per page
            <select value={perPage} className="border border-border rounded-lg bg-surface px-2 py-2"
              onChange={event => {
                setPerPage(Number(event.target.value));
                writeStorage('inventoryPageSize', event.target.value);
                changePage(1);
              }}>
              {[25, 50, 100].map(size => <option key={size}>{size}</option>)}
            </select>
          </label>
          {pagination}
        </div>
      )}
      </div>

      <BulkActionBar
        selectedAssets={selectedAssets}
        otherPages={selectedAssets.length - visibleAssets.filter(asset => selectedIds.has(asset.id)).length}
        // Choosing a person needs the employee list; returning doesn't.
        permissions={{ assign: canAssignAssets && hasPermission('employees:read'), return: canAssignAssets, update: canUpdateAssets, export: canExportAssets }}
        exporting={bulkExporting}
        onAssign={() => setBulkDialog('assign')}
        onReturn={() => setBulkDialog('return')}
        onEdit={() => setBulkDialog('edit')}
        onExport={handleBulkExport}
        onPrint={() => setBulkDialog('qr')}
        onClear={clearSelection}
      />

      <BulkAssignSelectedModal
        isOpen={bulkDialog === 'assign'}
        onClose={closeBulkDialog}
        assets={selectedAssets}
        onAssign={handleBulkAssign}
      />
      <BulkReturnModal
        isOpen={bulkDialog === 'return'}
        onClose={closeBulkDialog}
        assets={selectedAssets}
        onReturn={handleBulkReturn}
      />
      <BulkEditModal
        isOpen={bulkDialog === 'edit'}
        onClose={closeBulkDialog}
        count={selectedAssets.length}
        categories={categories}
        onSave={handleBulkEdit}
      />
      <QrLabelsModal
        isOpen={bulkDialog === 'qr'}
        onClose={closeBulkDialog}
        assets={labelAssets} validateLabels={validateLabels}
      />
    </>
  );

  // One header and switch for both views; only the body below is swapped.
  return (
    <div className="space-y-3 sm:space-y-4 max-w-[96rem] mx-auto">
      {/* Page Header — "Add Asset" lives in the global TopBar */}
      <PageHeader
        icon={Package}
        title={<><span className="max-sm:sr-only">Hardware </span>Inventory</>}
        className={isBulk ? '' : 'max-sm:[&>div:first-child]:basis-auto max-sm:[&_h1_svg]:hidden max-sm:[&_h1]:text-xl max-sm:gap-1'}
        subtitle={isBulk ? 'Track quantities for items without serial numbers.' : undefined}
        actions={isBulk ? bulkActions : assetActions}
      />

      <div className="flex flex-wrap items-center justify-between gap-1">
        <SegmentedControl
          className="max-sm:[&_svg]:hidden max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs"
          panelId="inventory-view" label="Inventory view"
          options={INVENTORY_VIEWS}
          value={inventoryView}
          onChange={handleSelectView}
        />
        {!isBulk && <LayoutSwitch value={viewMode} onChange={setViewMode} />}
      </div>

      <SegmentPanel id="inventory-view" value={inventoryView} className="space-y-3 sm:space-y-4">
        {isBulk ? (
          <BulkItemsView
            createOpen={bulkCreateOpen}
            onCreateOpen={() => setBulkCreateOpen(true)}
            onCreateClose={() => setBulkCreateOpen(false)}
            search={bulkSearch}
            onSearchChange={setBulkSearch}
          />
        ) : assetsBody}
      </SegmentPanel>

    </div>
  );
}
