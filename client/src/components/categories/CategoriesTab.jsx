import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { createCategory, updateCategory, deleteCategoryApi } from '../../api/categoriesApi';
import useCategories from '../../hooks/useCategories';
import CategoryCard from './CategoryCard';
import CategoryBuilder from './CategoryBuilder';
import SettingsList, { ConfirmDelete } from '../settings/SettingsList';
import { useAuth } from '../../context/AuthContext';

export default function CategoriesTab() {
  const { categories, loading, error, refresh } = useCategories();
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const { hasPermission } = useAuth();
  const manage = hasPermission('categories:manage') && !error;

  async function save(data) {
    if (editor.category) await updateCategory(editor.category.id, data);
    else await createCategory(data);
    toast.success(editor.category ? 'Category updated successfully' : 'Category created successfully');
  }

  async function remove(category) {
    await deleteCategoryApi(category.id);
    toast.success('Category deleted');
  }

  return (
    <>
      <SettingsList title="Asset categories" label="categories" items={categories} loading={loading}
        failed={error} retry={refresh} action="Add Category" onAdd={manage ? () => setEditor({}) : null}
        searchText={item => [item.name, item.description, item.tagPrefix && 'TV-' + item.tagPrefix].join(' ')}>
        {results => results.map(category => (
          <CategoryCard key={category.id} category={category} canManage={manage}
            onEdit={() => setEditor({ category })} onDelete={() => setDeleting(category)} />
        ))}
      </SettingsList>
      {deleting && <ConfirmDelete kind="category" item={deleting} onClose={() => setDeleting(null)} onDelete={remove} />}
      {editor && <CategoryBuilder isOpen onClose={() => setEditor(null)} onSave={save} initialData={editor.category} />}
    </>
  );
}
