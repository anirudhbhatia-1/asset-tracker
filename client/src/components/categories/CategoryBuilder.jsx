import React, { useState } from 'react';
import { Check } from 'lucide-react';
import Badge from '../ui/Badge';
import DraftModal from '../ui/DraftModal';
import Button from '../ui/Button';
import Field, { Input, Select, Textarea } from '../ui/Field';
import { Label, LabelStyles } from '../labels/LabelPages';
import { MAX_QR_MM, MIN_QR_MM, resolveLabelSize } from '../../utils/labelSizes';

// Form fields hold text; empty means "use the default".
const labelFields = (category) => ({
  tagPrefix: category?.tagPrefix || '',
  qrMm: category?.labelSettings?.qrMm ?? '',
  widthMm: category?.labelSettings?.widthMm ?? '',
  heightMm: category?.labelSettings?.heightMm ?? '',
  layout: category?.labelSettings?.layout ?? '',
});
const toMm = (text) => (String(text).trim() === '' ? null : Number(text));

const COLOR_OPTIONS = [
  { label: 'Indigo', value: '#6366f1' },
  { label: 'Rose', value: '#f43f5e' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Sky', value: '#0ea5e9' },
  { label: 'Fuchsia', value: '#d946ef' },
  { label: 'Slate', value: '#64748b' },
  { label: 'Violet', value: '#8b5cf6' }
];

const categoryDraft = data => ({
  name: data?.name || '',
  description: data?.description || '',
  badgeChar: data?.badgeChar || '',
  color: data?.color || '#6366f1',
  ...labelFields(data),
});

export default function CategoryBuilder({ isOpen, onClose, onSave, initialData }) {
  const [formData, setFormData] = useState(() => categoryDraft(initialData));
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [error, setError] = useState('');

  const labelSettings = {
    qrMm: toMm(formData.qrMm), widthMm: toMm(formData.widthMm), heightMm: toMm(formData.heightMm), layout: formData.layout || null,
  };
  const size = resolveLabelSize(formData.name, labelSettings);
  const defaults = resolveLabelSize(formData.name, { qrMm: labelSettings.qrMm, layout: labelSettings.layout });
  const outOfRange = (value, min, max) => value !== null && !(value >= min && value <= max);
  const qrProblem = outOfRange(labelSettings.qrMm, MIN_QR_MM, MAX_QR_MM) && `Use ${MIN_QR_MM} to ${MAX_QR_MM} mm.`;
  const widthProblem = outOfRange(labelSettings.widthMm, defaults.widthMm, 100) && `Use ${defaults.widthMm} to 100 mm for this code.`;
  const heightProblem = outOfRange(labelSettings.heightMm, defaults.heightMm, 100) && `Use ${defaults.heightMm} to 100 mm for this code.`;
  const prefixProblem = formData.tagPrefix && !/^[A-Z]{2,4}$/.test(formData.tagPrefix) && 'Use 2 to 4 letters.';
  const invalid = !formData.name.trim() || qrProblem || widthProblem || heightProblem || prefixProblem;
  const codeShown = (!prefixProblem && formData.tagPrefix) || initialData?.tagPrefix || 'ACC';
  const set = (field) => (e) => setFormData({ ...formData, [field]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (invalid || isSubmitting) return;
    setError('');
    setIsSubmitting(true);
    try {
      const { name, description, badgeChar, color, tagPrefix } = formData;
      await onSave({ name: name.trim(), description: description.trim(), badgeChar: badgeChar.trim(), color, tagPrefix, labelSettings });
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save this category. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <DraftModal
      busy={isSubmitting}
      dirty={JSON.stringify(formData) !== JSON.stringify(categoryDraft(initialData))}
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Edit Category' : 'Create Category'}
      maxWidth="max-w-lg"
      footer={requestClose => (
        <>
          <Button variant="secondary" onClick={requestClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="category-form" disabled={isSubmitting || Boolean(invalid)}>
            {isSubmitting ? 'Saving…' : 'Save Category'}
          </Button>
        </>
      )}
    >
      {/* Form Body */}
      <form id="category-form" onSubmit={handleSubmit} className="wrap-anywhere">
        <fieldset disabled={isSubmitting} className="min-w-0 space-y-4">
          {/* Live Preview */}
          <div className="flex items-center justify-center p-3 bg-base/50 rounded-xl border border-border/60 mb-2">
            <div className="text-center min-w-0">
              <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider mb-3">Live Badge Preview</p>
              <div className="flex items-center gap-3">
                <Badge
                  badgeChar={formData.badgeChar || formData.name}
                  color={formData.color}
                  className="!w-12 !h-12 !text-lg"
                />
                <div className="text-left min-w-0">
                  <h4 className="text-lg font-bold text-primary">{formData.name || 'Category Name'}</h4>
                </div>
              </div>
            </div>
          </div>

          <Field id="catName" label="Category Name" required>
            <Input
              type="text"
              maxLength={100}
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. Laptops, Networking"
            />
          </Field>

          <Field id="catDesc" label="Description">
            <Textarea
              rows={3}
              maxLength={500}
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Optional description of items in this category"
            />
          </Field>

          <Field id="catBadge" label="Badge Character" hint="Leave blank to use the first letter of the category.">
            <Input
              type="text"
              maxLength={1}
              value={formData.badgeChar}
              onChange={(e) => setFormData({ ...formData, badgeChar: e.target.value.toUpperCase() })}
              className="!w-20 text-center font-bold"
              placeholder="e.g. L"
            />
          </Field>

          <fieldset className="min-w-0 rounded-xl border border-border p-4 space-y-4">
            <legend className="px-1 text-sm font-semibold text-primary">Asset ID and QR label</legend>
            <Field id="catPrefix" label="Asset ID code" error={prefixProblem || undefined}
              hint={`Examples include TV-${codeShown}-0001 and CLI-${codeShown}-0001. Existing IDs stay the same.`}>
              <Input type="text" maxLength={4} value={formData.tagPrefix} placeholder="Auto"
                onChange={(e) => setFormData({ ...formData, tagPrefix: e.target.value.toUpperCase() })} className="!w-24 font-mono" />
            </Field>
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
              <Field id="catQr" label="QR code (mm)" error={qrProblem || undefined}>
                <Input type="number" inputMode="decimal" min={MIN_QR_MM} max={MAX_QR_MM} step="any" value={formData.qrMm} onChange={set('qrMm')}
                  placeholder={`${resolveLabelSize(formData.name).qrMm} (default)`} />
              </Field>
              <Field id="catLayout" label="Label design">
                <Select value={formData.layout} onChange={set('layout')}>
                  <option value="">Automatic</option>
                  <option value="full">Full: company, name, ID</option>
                  <option value="compact">Compact: code and ID</option>
                </Select>
              </Field>
              <Field id="catWidth" label="Label width (mm)" error={widthProblem || undefined}>
                <Input type="number" inputMode="decimal" max={100} step="any" value={formData.widthMm} onChange={set('widthMm')} placeholder={`${defaults.widthMm} (default)`} />
              </Field>
              <Field id="catHeight" label="Label height (mm)" error={heightProblem || undefined}>
                <Input type="number" inputMode="decimal" max={100} step="any" value={formData.heightMm} onChange={set('heightMm')} placeholder={`${defaults.heightMm} (default)`} />
              </Field>
            </div>
            <figure className="rounded-lg bg-raised p-3 overflow-x-auto">
              <LabelStyles />
              <div className="ls-cut mx-auto relative" style={{ width: `${size.widthMm}mm`, height: `${size.heightMm}mm` }}>
                <Label label={{ assetTag: `TV-${codeShown}-0001`, serialNumber: 'PF2ABC34', name: formData.name || 'Asset name', size }} style={{ left: 0, top: 0 }} />
              </div>
              <figcaption className="mt-2 text-center text-xs text-secondary">
                Label {size.widthMm} × {size.heightMm} mm, code {size.qrMm} mm.
                {size.qrMm < 15 && ' Print one and scan it with a phone before doing a batch.'}
              </figcaption>
            </figure>
          </fieldset>

          <div>
            <span className="block text-sm font-medium text-primary mb-3">Theme Color</span>
            <div className="grid grid-cols-4 gap-3">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setFormData({ ...formData, color: c.value })}
                  className={`h-10 rounded-xl flex items-center justify-center transition ${
                    formData.color === c.value ? 'ring-2 ring-primary ring-offset-2 ring-offset-base scale-105' : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.value }}
                  aria-pressed={formData.color === c.value} title={c.label}
                  aria-label={`Select color ${c.label}`}
                >
                  {formData.color === c.value && <Check className="w-4 h-4 text-white drop-shadow-md" />}
                </button>
              ))}
            </div>
          </div>
        </fieldset>
        {error && <p role="alert" className="sticky bottom-0 bg-surface py-2 text-sm text-danger">{error}</p>}
      </form>
    </DraftModal>
  );
}
