import React, { Activity, useRef, useState } from 'react';
import { useParams, Link, useNavigate, useBlocker, useLocation } from 'react-router-dom';
import Modal from '../components/ui/Modal';
import Button from '../components/ui/Button';
import { DiscardDialog } from '../components/ui/DraftModal';
import { getReferrer } from '../utils/navHistory';
import { useAuth } from '../context/AuthContext';
import BulkAssetUpload from '../components/forms/BulkAssetUpload';
import useAsset from '../hooks/useAsset';
import AddAssetForm from '../components/forms/AddAssetForm';
import { updateAsset as updateAssetApi } from '../api/assetsApi';
import { SkeletonCard } from '../components/ui/Skeleton';
import PageHeader from '../components/ui/PageHeader';
import SegmentedControl, { SegmentPanel } from '../components/ui/SegmentedControl';
import { ArrowLeft, PlusCircle, Edit3, FileSpreadsheet } from 'lucide-react';
import toast from 'react-hot-toast';

export default function AddEditAsset() {
  const { id } = useParams();
  return <AssetEditor key={id || 'new'} id={id} />;
}

function AssetEditor({ id }) {
  const isEdit = Boolean(id);
  const location = useLocation();
  const [inventoryQuery] = useState(() => {
    const origin = location.state?.from;
    if (typeof origin === 'string' && /^\/inventory(?:\?|$)/.test(origin)) return origin.slice('/inventory'.length);
    const from = getReferrer(location);
    return from?.pathname === '/inventory' ? from.search : '';
  });
  const backTo = isEdit ? `/inventory/${id}` : `/inventory${inventoryQuery}`;
  const backState = isEdit ? { from: `/inventory${inventoryQuery}` } : undefined;
  const clientView = new URLSearchParams(inventoryQuery).get('ownership') === 'client';
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canBulkUpload = !isEdit && hasPermission('assets:import');
  const [mode, setMode] = useState('single');

  const [working, setWorking] = useState(false);
  const dirty = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    (dirty.current || (working && mode === 'bulk')) && currentLocation.pathname !== nextLocation.pathname && nextLocation.pathname !== '/login');
  const blockedDuringSave = useRef(false);
  React.useEffect(() => {
    if (blocker.state !== 'blocked') blockedDuringSave.current = false;
    else if (working) blockedDuringSave.current = true;
    else if (blockedDuringSave.current) blocker.reset();
  }, [working, blocker]);
  React.useEffect(() => {
    const warn = event => {
      // A sign-out reload (expired session) has nothing left to save.
      if ((!dirty.current && !working) || !sessionStorage.getItem('token')) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [working]);
  const { asset, loading, error, refresh } = useAsset(isEdit ? id : null);

  // Errors propagate to AddAssetForm, which shows the failure toast.
  const handleSaveEdit = async (updatedPayload) => {
    const res = await updateAssetApi(id, updatedPayload);
    dirty.current = false;
    toast.success('Asset details updated successfully');
    navigate(backTo, { state: backState, replace: true });
    return res.data?.data || res.data;
  };

  if (isEdit && loading) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto animate-pulse">
        <div className="h-6 w-48 bg-surface rounded" />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (isEdit && asset?.status === 'retired' && !error) {
    return <div className="space-y-3 text-sm">
      <p role="alert">This asset is retired and cannot be edited.</p>
      <Link className="text-accent underline" to={backTo} state={backState}>View asset</Link>
    </div>;
  }

  if (isEdit && (error || !asset)) {
    return (
      <div className="max-w-4xl mx-auto py-12 text-center">
        <div className="bg-surface border border-border rounded-xl p-8">
          <h3 className="text-lg font-bold text-primary">Couldn’t load asset</h3>
          <p className="text-sm text-secondary mt-1">{error || 'The asset is unavailable.'}</p>
          <Button className="mr-3" variant="secondary" onClick={refresh}>Retry</Button>
          <Link
            to={`/inventory${inventoryQuery}`}
            className="inline-block mt-4 px-4 py-2 rounded-lg bg-accent text-on-accent text-sm font-semibold"
          >
            Back to Inventory
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* Top Header & Navigation */}
      <PageHeader
        icon={isEdit ? Edit3 : undefined}
        title={isEdit ? `Edit Asset: ${asset?.name || `#${id}`}` : 'Add asset'}
        subtitle={isEdit
          ? 'Update hardware details and location.'
          : undefined}
        leading={
          <Link
            aria-label="Go back"
            to={backTo} state={backState}
            className="shrink-0 p-2 rounded-xl bg-surface border border-border text-secondary hover:text-primary hover:bg-raised/60 transition-colors shadow-sm cursor-pointer"
            title="Go back"
          >
            <ArrowLeft className="w-4.5 h-4.5" />
          </Link>
        }
      />

      {canBulkUpload && (
        <div inert={working} className={working ? 'opacity-60' : undefined}>
          <SegmentedControl
            panelId="asset-entry" label="How to add assets"
            value={mode}
            className="max-sm:w-full max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs"
            onChange={setMode}
            options={[
              { value: 'single', label: 'Single asset', icon: PlusCircle },
              { value: 'bulk', label: 'Bulk upload', icon: FileSpreadsheet },
            ]}
          />
        </div>
      )}

      <SegmentPanel id={canBulkUpload ? 'asset-entry' : undefined} value={mode} className="space-y-6">
        {/* Keep both drafts when switching modes. Hidden effects, including camera access, pause. */}
        {canBulkUpload && (
          <Activity mode={mode === 'bulk' ? 'visible' : 'hidden'}>
            <BulkAssetUpload setWorking={setWorking} />
          </Activity>
        )}
        <Activity mode={canBulkUpload && mode === 'bulk' ? 'hidden' : 'visible'}>
          <AddAssetForm
            backState={backState}
            dirtyRef={dirty}
            setWorking={setWorking}
            backTo={backTo}
            initialData={isEdit ? asset : clientView ? { assetType: 'client' } : null}
            isEdit={isEdit}
            onSaveSuccess={isEdit ? handleSaveEdit : undefined}
          />
        </Activity>
      </SegmentPanel>

      {working && blocker.state === 'blocked' ? (
        <Modal isOpen title="Work in progress" onClose={blocker.reset} footer={<Button onClick={blocker.reset}>Stay here</Button>}>
          <p className="text-sm text-secondary">Wait for the result before leaving. Closing this page may hide whether the save succeeded.</p>
        </Modal>
      ) : <DiscardDialog open={blocker.state === 'blocked'} keep={blocker.reset} discard={blocker.proceed} />}
    </div>
  );
}
