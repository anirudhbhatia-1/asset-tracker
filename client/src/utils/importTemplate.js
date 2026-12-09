import toast from 'react-hot-toast';
import { getImportTemplate } from '../api/assetsApi';
import { downloadBlob } from './download';

export const IMPORT_TEMPLATE_FILENAME = 'AssetTrack_Import_Template.xlsx';

// Downloads the Excel import template (shared by Inventory, the import
// results panel and the CSV upload page).
export async function downloadImportTemplate() {
  try {
    const res = await getImportTemplate();
    downloadBlob(res.data, IMPORT_TEMPLATE_FILENAME);
    toast.success('Template downloaded. Open "How to fill" first.');
  } catch {
    toast.error('Could not download the template. Try again.');
  }
}
