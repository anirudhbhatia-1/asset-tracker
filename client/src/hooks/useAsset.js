import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getAsset,
  updateAsset as updateAssetApi,
  assignAssetApi,
  returnAssetApi,
  retireAssetApi,
  deleteAssetApi,
} from '../api/assetsApi';
import toast from 'react-hot-toast';

export default function useAsset(id) {
  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  // Id whose data is on screen; reloading it is a background refresh that
  // keeps the page up instead of swapping back to the skeleton.
  const loadedIdRef = useRef(null);
  // Bumped per request so a slow response for a previous id can't overwrite
  // the asset now in the URL.
  const requestIdRef = useRef(0);

  const fetchAssetData = useCallback(() => {
    if (!id) return;
    const requestId = ++requestIdRef.current;
    const isRefresh = loadedIdRef.current === id;
    return getAsset(id).then(res => {
      if (requestId !== requestIdRef.current) return;
      const record = res.data?.data ?? res.data;
      if (!record?.id) throw new Error('The asset record is missing.');
      setAsset(record);
      setError(null);
      loadedIdRef.current = id;
    }).catch(err => {
      if (requestId !== requestIdRef.current) return;
      const message = err.response?.data?.message || err.message || 'Failed to load asset details';
      if (isRefresh && ![403, 404].includes(err.response?.status)) toast.error(message);
      else setError(message);
    }).finally(() => {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    });
  }, [id]);

  useEffect(() => {
    fetchAssetData();
    return () => { requestIdRef.current += 1; };
  }, [fetchAssetData]);

  const refresh = useCallback(() => {
    if (loadedIdRef.current === id) setRefreshing(true);
    else {
      setLoading(true);
      setError(null);
    }
    return fetchAssetData();
  }, [fetchAssetData, id]);

  // A refresh started before a successful change must not undo it.
  const commit = updated => {
    requestIdRef.current += 1;
    setRefreshing(false);
    setError(null);
    setAsset(updated);
  };

  const updateAssetData = async (data) => {
    try {
      const res = await updateAssetApi(id, { revision: asset.revision, ...data });
      const updated = res.data?.data || res.data;
      commit(updated);
      toast.success('Asset details updated');
      return updated;
    } catch (err) {
      if (err.response?.data?.reason !== 'ASSET_CHANGED') toast.error(err.response?.data?.message || err.message || 'Failed to update asset');
      throw err;
    }
  };

  const assignToEmployee = async (employeeId, assignedDate, note) => {
    try {
      const res = await assignAssetApi(id, { employeeId, assignedDate, note, revision: asset.revision });
      const updated = res.data?.data || res.data;
      commit(updated);
      toast.success('Asset assigned successfully');
      return updated;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to assign asset');
      throw err;
    }
  };

  const returnToStock = async (note) => {
    try {
      const res = await returnAssetApi(id, note, asset.revision);
      const updated = res.data?.data || res.data;
      commit(updated);
      toast.success((updated?.assetType ?? asset?.assetType) === 'client' ? 'Returned to client' : 'Asset returned to stock');
      return updated;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to return asset');
      throw err;
    }
  };

  const retireAsset = async (note) => {
    try {
      const res = await retireAssetApi(id, note, asset.revision);
      const updated = res.data?.data || res.data;
      commit(updated);
      toast.success('Asset decommissioned and retired');
      return updated;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to retire asset');
      throw err;
    }
  };

  const deleteAsset = async () => {
    try {
      await deleteAssetApi(id, asset.revision);
      toast.success('Asset permanently deleted');
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to delete asset');
      throw err;
    }
  };

  return {
    asset,
    loading,
    refreshing,
    error,
    refresh,
    updateAssetData,
    assignToEmployee,
    returnToStock,
    retireAsset,
    deleteAsset,
  };
}
