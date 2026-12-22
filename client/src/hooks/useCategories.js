import { getCategories } from '../api/categoriesApi';
import useQuery, { errorMessageOf } from './useQuery';
import { listOf } from './useAssets';

const EMPTY = [];
export const CATEGORIES_KEY = 'categories';
export const fetchCategoriesList = () => getCategories().then(listOf);
// Shared by Inventory, the dashboard and several forms: loaded once and
// reused; any change to categories reloads it (see utils/queryCache).
export const LOOKUP_STALE_TIME = 5 * 60 * 1000;

export default function useCategories(enabled = true) {
  const { data, loading, refreshing, error, refetch } = useQuery(enabled ? CATEGORIES_KEY : null, fetchCategoriesList, { staleTime: LOOKUP_STALE_TIME });

  return {
    categories: Array.isArray(data) ? data : EMPTY,
    loading,
    refreshing,
    error: errorMessageOf(error, 'Failed to load categories'),
    refresh: refetch,
  };
}
