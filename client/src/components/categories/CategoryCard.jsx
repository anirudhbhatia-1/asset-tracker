import React from 'react';
import { Link } from 'react-router-dom';
import Badge from '../ui/Badge';
import { defaultQrMm } from '../../utils/labelSizes';
import { Edit2, Trash2, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function CategoryCard({ category, onEdit, onDelete, canManage }) {
  const { hasPermission } = useAuth();
  const count = Number(category.assetCount || 0);
  const quantity = `${count} ${count === 1 ? 'asset' : 'assets'}`;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] @2xl:grid-cols-[minmax(0,1fr)_10rem_8rem_auto] items-center gap-x-3 gap-y-2 p-3 @2xl:px-5 hover:bg-base/50 transition-colors">
      <div className="flex gap-3 items-center">
        <Badge badgeChar={category.badgeChar || category.name} color={category.color} />
        <div className="min-w-0">
          <h3 className="font-semibold text-primary">{category.name}</h3>
          {category.description && <p className="text-[13px] text-secondary">{category.description}</p>}
        </div>
      </div>
      <div className="text-[13px] text-secondary">
        {category.tagPrefix && <p className="font-mono text-primary">TV-{category.tagPrefix}</p>}
        QR {category.labelSettings?.qrMm ?? defaultQrMm(category.name)} mm
      </div>
      {hasPermission('assets:read') ? (
        <Link to={`/inventory?categoryId=${category.id}`} aria-label={`View ${quantity} in ${category.name}`}
          className="inline-flex items-center gap-1.5 min-h-10 text-[13px] text-accent font-medium hover:underline">
          {quantity} <ArrowRight className="size-3.5" />
        </Link>
      ) : <span className="text-[13px] text-secondary">{quantity}</span>}
      {canManage && <div className="flex justify-end @2xl:w-22">
        <button type="button" aria-label={`Edit category ${category.name}`} onClick={onEdit}
          className="size-10 pointer-coarse:size-11 grid place-items-center rounded-lg text-secondary hover:text-accent hover:bg-raised cursor-pointer" title="Edit category">
          <Edit2 className="size-4" />
        </button>
        {count === 0 && !category.inUse && <button type="button" aria-label={`Delete category ${category.name}`} onClick={onDelete}
          className="size-10 pointer-coarse:size-11 grid place-items-center rounded-lg text-secondary hover:text-danger hover:bg-danger/10 cursor-pointer" title="Delete category">
          <Trash2 className="size-4" />
        </button>}
      </div>}
    </li>
  );
}
