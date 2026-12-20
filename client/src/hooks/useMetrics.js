import { useMemo } from 'react';
import useQuery, { errorMessageOf } from './useQuery';
import { assetsQueryKey, fetchAssetsList } from './useAssets';

const EMPTY = [];
// Client-owned assets are tracked separately and never count as company
// inventory. Same cache entry as Inventory's default (company) view.
const COMPANY_FILTERS = { assetType: 'company' };
const fetchCompanyAssets = () => fetchAssetsList(COMPANY_FILTERS);

export default function useMetrics() {
  const assetsQuery = useQuery(assetsQueryKey(COMPANY_FILTERS), fetchCompanyAssets);
  const assets = Array.isArray(assetsQuery.data) ? assetsQuery.data : EMPTY;

  const metrics = useMemo(() => {
    const total = assets.length;
    const inUse = assets.filter((a) => a.status === 'in-use').length;
    const available = assets.filter((a) => a.status === 'available').length;
    const retired = assets.filter((a) => a.status === 'retired').length;

    return { total, inUse, available, retired };
  }, [assets]);

  const lowStockCategories = useMemo(() => {
    const map = new Map();
    assets.forEach(a => {
      const key = a.categoryId ?? 0;
      const name = a.categoryName || 'Uncategorized';
      if (!map.has(key)) map.set(key, { id: a.categoryId, name, available: 0, total: 0 });
      map.get(key).total += 1;
      if (a.status === 'available') map.get(key).available += 1;
    });
    return Array.from(map.values()).filter(c => c.available <= 2).sort((a, b) => a.available - b.available);
  }, [assets]);

  return {
    metrics,
    lowStockCategories,
    loading: assetsQuery.loading,
    error: errorMessageOf(assetsQuery.error, 'Failed to fetch dashboard metrics'),
    refresh: assetsQuery.refetch,
  };
}
