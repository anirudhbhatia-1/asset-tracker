import React, { useState, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import AssetEditConflict from '../asset-detail/AssetEditConflict';
import SerialCapture from './SerialCapture';
import EmployeePicker, { Identity } from '../hr/EmployeePicker';
import useCategories from '../../hooks/useCategories';
import useEmployees from '../../hooks/useEmployees';
import { createAsset, assignAssetApi } from '../../api/assetsApi';
import { generateUniqueSerial } from '../../utils/serialGenerator';
import Button from '../ui/Button';
import Field, { Input, Select, Textarea } from '../ui/Field';
import { controlClass } from '../ui/fieldStyles';
import useLocations from '../../hooks/useLocations';
import { useAuth } from '../../context/AuthContext';
import { Wand2, Plus, AlertCircle, Calendar, IndianRupee, MapPin, Tag, FileText, UserCheck, ChevronDown, X, QrCode, Cpu } from 'lucide-react';
import toast from 'react-hot-toast';
import { todayLocalISO, toDateInputValue } from '../../utils/dates';
import { parseLocationAddresses } from '../../utils/locationAddresses';

// Label text for a required field: the asterisk matches <Field required>, but
// the inputs stay without `required` so this form's own messages show.
const requiredLabel = (text) => (
  <>
    {text}
    <span className="text-error" aria-hidden="true"> *</span>
  </>
);

const iconLabel = (Icon, text, iconClass = 'text-accent') => (
  <span className="inline-flex items-center gap-1.5">
    <Icon className={`w-3.5 h-3.5 ${iconClass}`} />
    <span>{text}</span>
  </span>
);

const LABEL_CLASS = 'block text-sm font-medium text-primary';

export default function AddAssetForm({ initialData, isEdit = false, onSaveSuccess, dirtyRef, setWorking, backTo, backState }) {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canAssign = !isEdit && hasPermission('assets:assign') && hasPermission('employees:read');
  // Scanning looks the serial up first; without either it could only fail.
  const canCheckSerial = hasPermission('scanner:read') || hasPermission('assets:create');
  const canReadCategories = hasPermission('categories:read');
  const canReadLocations = hasPermission('locations:read');
  const { categories, loading: categoriesLoading, error: categoryError, refresh: retryCategories } = useCategories(canReadCategories);
  const { locations, loading: locationsLoading, error: locationError, refresh: retryLocations } = useLocations(canReadLocations);
  // Hint for counted items (bags, cables) that have no serial number.
  const showBulkItemHint = !isEdit && hasPermission('assets:create');

  // Form fields
  const [name, setName] = useState(initialData?.name || '');
  const [categoryId, setCategoryId] = useState(initialData?.categoryId || '');
  const [model, setModel] = useState(initialData?.model || '');
  // Registering a client's asset means handing it to someone, so it needs that permission.
  const [assetType, setAssetType] = useState(isEdit || canAssign ? initialData?.assetType || 'company' : 'company');
  const lockedClientOwnership = isEdit && initialData?.assetType === 'client';
  const [location, setLocation] = useState(initialData?.location || '');
  const [address, setAddress] = useState(initialData?.address || '');
  const [costString, setCostString] = useState(
    initialData?.costCents != null ? (initialData.costCents / 100).toFixed(2) : ''
  );
  const [purchaseDate, setPurchaseDate] = useState(toDateInputValue(initialData?.purchaseDate));
  const [warrantyExpiryDate, setWarrantyExpiryDate] = useState(toDateInputValue(initialData?.warrantyExpiryDate));
  const [serialNumber, setSerialNumber] = useState(initialData?.serialNumber || '');
  const [notes, setNotes] = useState(initialData?.notes || '');

  // Extended Category-Specific Fields
  const [brand, setBrand] = useState(initialData?.brand || '');
  const [vendor, setVendor] = useState(initialData?.vendor || '');
  const [processor, setProcessor] = useState(initialData?.processor || '');
  const [ram, setRam] = useState(initialData?.ram || '');
  const [storage, setStorage] = useState(initialData?.storage || '');
  const [screenSize, setScreenSize] = useState(initialData?.screenSize || '');
  const [graphicsCard, setGraphicsCard] = useState(initialData?.graphicsCard || '');
  const [os, setOs] = useState(initialData?.os || '');
  const [msOffice, setMsOffice] = useState(initialData?.msOffice || '');
  const [antiVirus, setAntiVirus] = useState(initialData?.antiVirus || '');
  const [warrantyPlan, setWarrantyPlan] = useState(initialData?.warrantyPlan || '');
  const [warrantyUpgrade, setWarrantyUpgrade] = useState(initialData?.warrantyUpgrade || '');
  const [hardwareType, setHardwareType] = useState(initialData?.hardwareType || '');
  const [color, setColor] = useState(initialData?.color || '');
  const [clientName, setClientName] = useState(initialData?.clientName || '');
  const [receivedOn, setReceivedOn] = useState(toDateInputValue(initialData?.receivedOn));
  const [conflict, setConflict] = useState(null);

  // Optional Immediate Allocation (Only for new registrations)
  const [assignImmediately, setAssignImmediately] = useState(false);
  // A client's asset is never kept in stock: it is registered with its holder.
  const assigning = canAssign && (assignImmediately || assetType === 'client');
  const { employees, loading: employeesLoading, error: employeeError, refresh: retryEmployees } = useEmployees(assigning);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [assignedDate, setAssignedDate] = useState(todayLocalISO);
  const [assignNote, setAssignNote] = useState('');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [rechoosing, setRechoosing] = useState(false);

  // UI States
  const [generatingSerial, setGeneratingSerial] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState({});

  // Sub-Assets (Accessories e.g. Adaptor)
  const [subAssets, setSubAssets] = useState([]); // [{ categoryId, model, serialNumber }]
  const addSubAsset = () => setSubAssets(prev => [...prev, { categoryId: '', model: '', serialNumber: '' }]);
  const removeSubAsset = i => {
    setSubAssets(prev => prev.filter((_, idx) => idx !== i));
    setErrors(prev => Object.fromEntries(Object.entries(prev).filter(([key]) => !key.startsWith('accessory-'))));
  };
  // Changing the owner or the handover can settle what these errors asked for.
  const clearHolderErrors = () => setErrors(prev => Object.fromEntries(
    Object.entries(prev).filter(([key]) => key !== 'selectedEmployeeId' && !key.startsWith('accessory-'))
  ));
  const updateSubAsset = useCallback((i, field, val) => {
    setSubAssets(prev => prev.map((s, idx) => idx === i ? { ...s, [field]: val } : s));
    if (['serialNumber', 'assetType'].includes(field)) setErrors(prev => ({ ...prev, [`accessory-${i}`]: null }));
  }, []);

  const [scanTarget, setScanTarget] = useState(null);
  const acceptSerial = useCallback(serial => {
    if (scanTarget === 'asset') {
      setSerialNumber(serial);
      setErrors(prev => ({ ...prev, serialNumber: null }));
    } else updateSubAsset(scanTarget, 'serialNumber', serial);
    setScanTarget(null);
  }, [scanTarget, updateSubAsset]);

  // Navigation guard: compare every editable value with the
  // values the form opened with.
  const formSnapshot = JSON.stringify({
    name, categoryId, model, assetType, location, address, costString, purchaseDate,
    warrantyExpiryDate, serialNumber, notes, brand, vendor, processor, ram, storage,
    screenSize, graphicsCard, os, msOffice, antiVirus, warrantyPlan, warrantyUpgrade,
    hardwareType, color, clientName, receivedOn, assignImmediately, selectedEmployeeId,
    assignedDate, assignNote, subAssets,
  });
  const [initialSnapshot] = useState(formSnapshot);
  const isDirty = formSnapshot !== initialSnapshot;
  React.useLayoutEffect(() => {
    if (dirtyRef) dirtyRef.current = isDirty;
  }, [dirtyRef, isDirty]);

  const handleCancel = () => navigate(backTo, { state: backState, replace: isEdit });

  const handleAutoGenSerial = async () => {
    setGeneratingSerial(true);
    try {
      const uniqueSN = await generateUniqueSerial();
      setSerialNumber(uniqueSN);
      setErrors((prev) => ({ ...prev, serialNumber: null }));
      toast.success(`Auto-generated unique serial: ${uniqueSN}`);
    } catch (err) {
      toast.error(err.message || 'Failed to generate unique serial number');
    } finally {
      setGeneratingSerial(false);
    }
  };

  const validateForm = () => {
    const newErrors = {};
    if (!name.trim()) newErrors.name = 'Asset name is required.';
    if (!categoryId && (!isEdit || initialData.categoryId)) newErrors.categoryId = 'Please select a category.';
    if (!location && (!isEdit || initialData.location)) newErrors.location = 'Please select an office location.';
    if (!serialNumber.trim()) newErrors.serialNumber = 'Serial number is required.';
    const serial = serialNumber.trim().toUpperCase();
    const isTag = value => /^(TV|CLI)-[A-Z]{2,4}-\d{4,}$/i.test(value);
    const tagMessage = 'Use the manufacturer’s serial number instead of the asset ID.';
    if (isTag(serial) && serial !== initialData?.serialNumber) newErrors.serialNumber = tagMessage;
    if (serial.length > 100) newErrors.serialNumber = 'Use 100 characters or fewer.';
    const seen = new Set([serial]);
    subAssets.forEach((sub, index) => {
      const code = sub.serialNumber.trim().toUpperCase();
      const key = `accessory-${index}`;
      if (!code) newErrors[key] = 'Enter a serial or remove this accessory.';
      else if (isTag(code)) newErrors[key] = tagMessage;
      else if (seen.has(code)) newErrors[key] = 'Each device needs a different serial number.';
      else if (code.length > 100) newErrors[key] = 'Use 100 characters or fewer.';
      if (!newErrors[key] && !isEdit && !assigning && sub.assetType === 'client') {
        newErrors[key] = 'A client-owned accessory is not kept in stock. Assign this device to an employee, or leave it out.';
      }
      seen.add(code);
    });
    if (purchaseDate && warrantyExpiryDate && warrantyExpiryDate < purchaseDate) {
      newErrors.warrantyExpiryDate = 'Warranty expiry cannot be before purchase.';
    }
    if (assigning && !selectedEmployee) {
      newErrors.selectedEmployeeId = isClient ? 'Select the employee receiving this client asset.' : 'Please select an employee for immediate assignment.';
    }

    setErrors(newErrors);
    return newErrors;
  };

  // Field ids in on-screen order, used to focus the first invalid one.
  const FIELD_IDS = [
    ['name', 'assetName', 'Asset name'],
    ['categoryId', 'categoryId', 'Category'],
    ['location', 'location', 'Office location'],
    ['serialNumber', 'serialNumber', 'Serial number'],
    ['warrantyExpiryDate', 'warrantyExpiryDate', 'Warranty expiry'],
    ['receivedOn', 'receivedOn', 'Received on'],
    ['selectedEmployeeId', 'employeeSearch', 'Employee'],
    ...subAssets.map((_, i) => [`accessory-${i}`, `accessory-${i}`, `Accessory ${i + 1} serial number`]),
  ];

  const focusFirstInvalid = (fieldErrors) => {
    const match = FIELD_IDS.find(([key]) => fieldErrors[key]);
    const el = match && document.getElementById(match[1]);
    if (!el) return;
    const section = el.closest('details');
    if (section) section.open = true;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };

  const showError = err => {
    const message = err.response?.data?.message || err.message || 'Failed to save asset';
    const response = err.response?.data;
    const key = response?.details?.field || (err.response?.status === 409 && /serial/i.test(message) ? 'serialNumber' : null);
    if (key && FIELD_IDS.some(([field]) => field === key)) {
      setErrors({ [key]: message });
      requestAnimationFrame(() => focusFirstInvalid({ [key]: message }));
    } else toast.error(message);
  };

  const saveChanges = async (changes, revision) => {
    setSubmitting(true);
    setWorking(true);
    try {
      await onSaveSuccess({ ...changes, revision });
    } catch (err) {
      if (err.response?.data?.reason === 'ASSET_CHANGED') {
        setConflict({ changes, revision });
      } else {
        setConflict(null);
        showError(err);
      }
    } finally {
      setSubmitting(false);
      setWorking(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || generatingSerial || conflict) return;
    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      focusFirstInvalid(validationErrors);
      return;
    }

    try {
      // Parse cost to cents safely (0 is a valid cost)
      let costCents = null;
      const trimmedCost = costString.trim();
      if (trimmedCost !== '' && !isNaN(parseFloat(trimmedCost))) {
        costCents = Math.round(parseFloat(trimmedCost) * 100);
      }

      // Blank optional fields: on create they are simply left out; on edit
      // they are sent as null so clearing a field actually clears it.
      const blank = isEdit ? null : undefined;
      const text = (value) => value.trim() || blank;
      const date = (value) => value || blank;

      const assetPayload = {
        name: name.trim(),
        categoryId: categoryId ? Number(categoryId) : null,
        assetType,
        model: model.trim() || null,
        location: text(location),
        address: text(address),
        purchaseDate: date(purchaseDate),
        warrantyExpiryDate: date(warrantyExpiryDate),
        costCents: costCents ?? blank,
        serialNumber: serialNumber.trim(),
        notes: notes.trim() || null,
        subAssets: isEdit ? undefined : subAssets.map(sub => ({ ...sub, assetType: sub.assetType || assetType, serialNumber: sub.serialNumber.trim(), model: sub.model.trim() })),

        brand: text(brand),
        vendor: isClient ? undefined : text(vendor),
        processor: isLaptop ? text(processor) : undefined,
        ram: isLaptop ? text(ram) : undefined,
        storage: isLaptop ? text(storage) : undefined,
        screenSize: isLaptop ? text(screenSize) : undefined,
        graphicsCard: isLaptop ? text(graphicsCard) : undefined,
        os: isLaptop ? text(os) : undefined,
        msOffice: isLaptop ? text(msOffice) : undefined,
        antiVirus: isLaptop ? text(antiVirus) : undefined,
        warrantyPlan: isLaptop || isHeadphone || isKbMouse ? text(warrantyPlan) : undefined,
        warrantyUpgrade: isLaptop ? text(warrantyUpgrade) : undefined,
        hardwareType: isHeadphone || isKbMouse || isClient ? text(hardwareType) : undefined,
        color: isHeadphone ? text(color) : undefined,
        clientName: isClient ? text(clientName) : undefined,
        receivedOn: isClient ? date(receivedOn) : undefined,

      };

      if (isEdit && initialData?.id) {
        // Omit untouched and hidden fields, including any legacy dates that
        // cannot be represented in a date input.
        const changes = Object.fromEntries(Object.entries(assetPayload).filter(([key, value]) => {
          if (value === undefined) return false;
          const original = initialData[key];
          if (['receivedOn', 'purchaseDate', 'warrantyExpiryDate'].includes(key)) {
            return (value || '') !== toDateInputValue(original);
          }
          return value !== (typeof original === 'string' ? original.trim() || null : original ?? null);
        }));
        if (!Object.keys(changes).length) {
          toast('No changes to save');
          return;
        }
        await saveChanges(changes, initialData.revision);
      } else {
        setSubmitting(true);
        setWorking(true);
        // A client's asset or accessory is never in stock, not even for a
        // moment: such a kit is created already assigned, in one step.
        const oneStep = isClient || (assigning && subAssets.some(sub => sub.assetType === 'client'));
        const createRes = await createAsset(oneStep ? {
          ...assetPayload,
          status: 'in-use',
          assignedTo: Number(selectedEmployeeId),
          assignedDate: assignedDate || todayLocalISO(),
          assignmentNote: assignNote.trim() || undefined,
        } : assetPayload);
        const newAssetId = createRes.data?.data?.id || createRes.data.id;

        // Otherwise immediate assignment is a separate request. The asset already exists at
        // this point, so a failed assign must not keep the user on the form
        // (resubmitting would hit the duplicate serial).
        if (assigning && !oneStep && selectedEmployee) {
          try {
            await assignAssetApi(newAssetId, {
              revision: createRes.data?.data?.revision,
              employeeId: Number(selectedEmployeeId),
              assignedDate: assignedDate || todayLocalISO(),
              note: assignNote.trim() || 'Assigned immediately upon asset registration.',
            });
          } catch (assignErr) {
            toast.error(`Asset created, but assigning it failed: ${assignErr.response?.data?.message || assignErr.message || 'Unknown error'}`);
            if (dirtyRef) dirtyRef.current = false;
            navigate(`/inventory/${newAssetId}`, { state: { from: backTo } });
            return;
          }
        }

        if (dirtyRef) dirtyRef.current = false;
        toast.success(
          assigning
            ? 'Asset registered and allocated to employee!'
            : 'Hardware asset registered successfully!'
        );
        navigate(`/inventory/${newAssetId}`, { state: { from: backTo } });
      }
    } catch (err) {
      showError(err);
    } finally {
      setSubmitting(false);
      setWorking(false);
    }
  };

  const safeCategories = Array.isArray(categories) ? categories : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];

  const selectedCategory = safeCategories.find(c => c.id === Number(categoryId));
  const catName = (selectedCategory?.name || (isEdit && initialData.categoryName) || '').toLowerCase();
  const isLaptop = /laptop|desktop|workstation/.test(catName) && !catName.includes('stand');
  const isHeadphone = /headphone|headset|audio/.test(catName);
  const isKbMouse = catName.includes('keyboard') || catName.includes('mouse');
  const isClient = assetType === 'client';

  if (!isEdit && (!canReadCategories || !canReadLocations)) {
    return <p role="alert" className="rounded-2xl border border-border bg-surface p-5 text-sm text-primary">
      To register a device, ask an administrator for access to {[!canReadCategories && 'categories', !canReadLocations && 'office locations'].filter(Boolean).join(' and ')}.
    </p>;
  }

  const selectedEmployee = safeEmployees.find(person => String(person.id) === String(selectedEmployeeId));
  const issues = FIELD_IDS.filter(([key]) => errors[key]);
  const errorCount = issues.length;
  const categoryRequired = !isEdit || Boolean(initialData?.categoryId);
  const locationRequired = !isEdit || Boolean(initialData?.location);
  const completed = [name.trim(), categoryId, location, serialNumber.trim()].filter(Boolean).length;
  return (
    <>
    <form onSubmit={handleSubmit} onInvalid={event => {
      const section = event.target.closest('details');
      if (section) section.open = true;
    }} className="bg-surface rounded-2xl border border-border shadow-sm max-w-4xl mx-auto [&_input]:scroll-mt-28 [&_input]:scroll-mb-32 [&_select]:scroll-mb-32">
      <fieldset disabled={submitting} className="min-w-0 divide-y divide-border px-4 sm:px-6">
        <div className="space-y-4 py-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-primary flex items-center gap-2"><Tag className="size-4 text-accent" />Asset details</h2>
            <div className="flex items-center gap-2 text-xs text-secondary">
              <span>{isEdit ? isDirty ? 'Unsaved changes' : 'Saved' : `${completed}/4 required`}</span>
              <span className={isEdit ? 'hidden' : 'hidden sm:flex gap-1'} aria-hidden="true">
                {[1, 2, 3, 4].map(n => <span key={n} className={`h-1.5 w-6 rounded-full transition-colors ${n <= completed ? 'bg-accent' : 'bg-border'}`} />)}
              </span>
            </div>
          </div>
          {issues.length > 0 && <div className="rounded-xl p-3 bg-danger/5 text-danger text-sm" role="alert">
            <p className="font-semibold">Check {errorCount === 1 ? 'this field' : 'these fields'}</p>
            {issues.map(([key, , label]) => <button key={key} type="button" className="block text-left underline py-1" onClick={() => focusFirstInvalid({ [key]: true })}>
              {label}
            </button>)}
          </div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            {/* Asset Name */}
            <Field id="assetName" label={requiredLabel('Asset name')} error={errors.name}>
              <Input
                type="text"
                aria-required="true" maxLength={150} value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (errors.name) setErrors((prev) => ({ ...prev, name: null }));
                }}
                placeholder="E.g., MacBook Pro 16-inch"
              />
            </Field>

            {/* Category Dropdown */}
            <Field hint={!canReadCategories ? 'Category access is required to change this.' : undefined} id="categoryId" label={categoryRequired ? requiredLabel('Category') : 'Category'} error={errors.categoryId}>
              <Select
                aria-required={categoryRequired} value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  if (errors.categoryId) setErrors((prev) => ({ ...prev, categoryId: null }));
                }}
                disabled={!canReadCategories || categoriesLoading}
              >
                <option value="">{categoriesLoading ? 'Loading categories…' : 'Choose category'}</option>
                {categoryId && !selectedCategory && <option value={categoryId}>{initialData?.categoryName || 'Current category'}</option>}
                {safeCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.badgeChar ? `[${cat.badgeChar}] ` : ''}
                    {cat.name}
                  </option>
                ))}
              </Select>
            </Field>

            {(categoryError || locationError || (canReadCategories && !categoriesLoading && !safeCategories.length) || (canReadLocations && !locationsLoading && !locations.length)) && (
              <div role="alert" className="sm:col-span-2 text-sm text-warning space-y-2">
                {canReadCategories && (categoryError || !safeCategories.length) && !categoriesLoading && <p>{categoryError || 'No categories available.'} <button type="button" className="underline" onClick={retryCategories}>Reload categories</button></p>}
                {canReadLocations && (locationError || !locations.length) && !locationsLoading && <p>{locationError || 'No office locations available.'} <button type="button" className="underline" onClick={retryLocations}>Reload locations</button></p>}
              </div>
            )}
            {/* Asset Ownership Type Toggle */}
            <div>
              <span className={`${LABEL_CLASS} mb-1.5`}>
                Ownership
              </span>
              <div className="flex bg-base border border-border p-1 rounded-xl">
                <button
                  type="button"
                  aria-pressed={assetType === 'company'} onClick={() => { setAssetType('company'); clearHolderErrors(); }}
                  // A client's asset can't become company-owned (that would let
                  // it be retired or deleted); the server refuses it too.
                  disabled={lockedClientOwnership}
                  title={lockedClientOwnership ? 'Client-owned assets stay client-owned' : undefined}
                  className={`flex-1 text-sm font-medium py-1.5 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    assetType === 'company'
                      ? 'bg-accent text-on-accent shadow-sm'
                      : 'text-secondary hover:text-primary hover:bg-surface'
                  }`}
                >
                  Company
                </button>
                <button
                  type="button"
                  aria-pressed={assetType === 'client'} onClick={() => { setAssetType('client'); clearHolderErrors(); }}
                  disabled={!isEdit && !canAssign}
                  title={!isEdit && !canAssign ? 'Adding a client asset needs permission to assign assets' : undefined}
                  className={`flex-1 text-sm font-medium py-1.5 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    assetType === 'client'
                      ? 'bg-accent text-on-accent shadow-sm'
                      : 'text-secondary hover:text-primary hover:bg-surface'
                  }`}
                >
                  Client
                </button>
              </div>
              {isClient && !lockedClientOwnership && (
                <p className="mt-1.5 text-xs text-secondary">
                  {!isEdit ? 'Client assets are not kept in stock. Choose who is receiving it below.'
                    : initialData?.status === 'available' ? 'No employee has this asset, so saving marks it as returned to the client. This cannot be undone.'
                      : 'Once saved, client ownership cannot be changed back.'}
                </p>
              )}
            </div>

            {/* Office location */}
            <Field hint={!canReadLocations ? 'Location access is required to change this.' : undefined} id="location" label={iconLabel(MapPin, locationRequired ? requiredLabel('Office location') : 'Office location')} error={errors.location}>
              <Select
                aria-required={locationRequired} disabled={!canReadLocations || locationsLoading} value={location}
                onChange={(e) => {
                  setLocation(e.target.value);
                  // An address belongs to its location, so the old one no longer applies.
                  setAddress('');
                  if (errors.location) setErrors((prev) => ({ ...prev, location: null }));
                }}
              >
                <option value="">{locationsLoading ? 'Loading locations…' : 'Choose location'}</option>
                {location && !locations.some(loc => loc.name === location) && <option>{location}</option>}
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.name}>
                    {loc.name}
                  </option>
                ))}
              </Select>
            </Field>

              {isClient && (
                <>
                  <Field id="clientName" label="Client Name">
                    <Input type="text" value={clientName} onChange={e => setClientName(e.target.value)} placeholder="e.g. Infosys, TCS" />
                  </Field>
                  <Field error={errors.receivedOn} id="receivedOn" label="Received On">
                    <Input type="date" value={receivedOn} onChange={e => { setReceivedOn(e.target.value); setErrors(prev => ({ ...prev, receivedOn: null })); }} />
                  </Field>
                </>
              )}
            {/* Address Dropdown */}
            {location && (() => {
              const selectedLoc = locations.find(l => l.name === location);
              const addrs = parseLocationAddresses(selectedLoc);
              if (address && !addrs.includes(address)) {
                return <Field id="address" label="Office address"><Input value={address} onChange={e => setAddress(e.target.value)} /></Field>;
              }
              if (addrs.length === 0) return null;
              return (
                <Field id="address" label={iconLabel(MapPin, 'Office Address', '')}>
                  <Select
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  >
                    <option value="">Select address…</option>
                    {addrs.map((addr, idx) => (
                      <option key={idx} value={addr}>
                        {addr}
                      </option>
                    ))}
                  </Select>
                </Field>
              );
            })()}

            <div className="sm:col-span-2">
              <label htmlFor="serialNumber" className={`${LABEL_CLASS} mb-1.5`}>
                {requiredLabel('Serial number')}
              </label>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <Input
                  id="serialNumber"
                  type="text"
                  aria-required="true" readOnly={generatingSerial} value={serialNumber}
                  onChange={(e) => {
                    setSerialNumber(e.target.value);
                    if (errors.serialNumber) setErrors((prev) => ({ ...prev, serialNumber: null }));
                  }}
                  placeholder="Enter serial"
                  invalid={Boolean(errors.serialNumber)}
                  aria-describedby={errors.serialNumber ? 'serialNumber-error' : undefined}
                  className="sm:flex-1 min-w-0 font-mono"
                />
                {canCheckSerial && <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled={generatingSerial} onClick={() => setScanTarget('asset')}
                  className="px-2.5! max-sm:flex-1"
                  title="Scan Barcode / QR"
                >
                  <QrCode className="w-4 h-4 text-accent" />
                  <span className="text-xs sm:text-sm">Scan</span>
                </Button>}
                {hasPermission('assets:create') && <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={handleAutoGenSerial}
                  loading={generatingSerial}
                  className="px-2.5! max-sm:flex-1"
                  title="Auto-generate a verified unique serial number"
                >
                  <Wand2 className="w-4 h-4 text-accent" />
                  <span className="text-xs sm:text-sm">Generate</span>
                </Button>}
              </div>
              {isEdit && serialNumber.trim() !== initialData.serialNumber && <p className="mt-2 text-sm text-warning">Changing the serial makes existing QR labels obsolete. Print a new label after saving.</p>}
              {showBulkItemHint && (
                <p className="text-xs text-secondary mt-1.5">
                  Tracking quantities?{' '}
                  {/* New tab, so a half-filled form here isn't lost. */}
                  <Link to="/inventory?view=bulk" target="_blank" rel="noopener noreferrer" className="text-accent font-medium hover:underline">
                    Add a bulk item
                  </Link>
                </p>
              )}
              {errors.serialNumber && (
                <p id="serialNumber-error" role="alert" className="text-xs text-error mt-1.5">{errors.serialNumber}</p>
              )}

            </div>
          </div>
        </div>

        <details className="group py-3">
          <summary className="flex items-center gap-2 py-2 text-sm font-semibold text-primary cursor-pointer">
            <IndianRupee className="size-4 text-accent" />Purchase, warranty &amp; notes
            <ChevronDown className="size-4 ml-auto group-open:rotate-180 transition-transform" />
          </summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 pb-2">
            {/* Purchase Cost (in Rupees) */}
            <div>
              <label htmlFor="costString" className={`${LABEL_CLASS} mb-1.5`}>
                Purchase cost (INR)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary font-medium">₹</span>
                <input
                  id="costString"
                  type="number"
                  step="0.01"
                  min="0" max="21474836.47"
                  value={costString}
                  onChange={(e) => setCostString(e.target.value)}
                  placeholder="2499.00"
                  className={`${controlClass()} pl-8! pr-4 font-mono`}
                />
              </div>
            </div>

            {/* Purchase Date */}
            <Field id="purchaseDate" label={iconLabel(Calendar, 'Purchase Date')}>
              <Input
                type="date"
                value={purchaseDate}
                onChange={(e) => { setPurchaseDate(e.target.value); setErrors(prev => ({ ...prev, warrantyExpiryDate: null })); }}
                className="cursor-pointer"
              />
            </Field>

            {/* Warranty Expiry */}
            <Field error={errors.warrantyExpiryDate} id="warrantyExpiryDate" label={iconLabel(Calendar, 'Warranty Expiry')}>
              <Input
                type="date"
                value={warrantyExpiryDate}
                onChange={(e) => { setWarrantyExpiryDate(e.target.value); setErrors(prev => ({ ...prev, warrantyExpiryDate: null })); }}
                className="cursor-pointer"
              />
            </Field>

            {/* Notes Textarea */}
            <Field id="notes" label={iconLabel(FileText, 'Notes')} className="sm:col-span-2">
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Enter warranty notes, serial verification, vendor receipt IDs, or repair history…"
                rows={3}
              />
            </Field>
          </div>
        </details>
        {categoryId && (
          <details className="group py-3">
            <summary className="flex items-center gap-2 py-2 text-sm font-semibold text-primary cursor-pointer">
              <Cpu className="size-4 text-accent shrink-0" />Technical specifications
              <ChevronDown className="size-4 ml-auto group-open:rotate-180 transition-transform" />
            </summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 pb-2">
            <Field id="model" label="Model">
              <Input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="E.g., ThinkPad T14 Gen 5"
              />
            </Field>


              <Field id="brand" label="Brand">
                <Input type="text" value={brand} onChange={e => setBrand(e.target.value)} placeholder="e.g. Lenovo, Dell, Apple" />
              </Field>
              {!isClient && (
                <Field id="vendor" label="Vendor / Supplier">
                  <Input type="text" value={vendor} onChange={e => setVendor(e.target.value)} placeholder="e.g. Swastik Electronics" />
                </Field>
              )}
              {/* ── LAPTOP ONLY FIELDS ── */}
              {isLaptop && (
                <>
                  <Field id="processor" label="Processor">
                    <Input type="text" value={processor} onChange={e => setProcessor(e.target.value)} placeholder="e.g. 11th Gen Intel Core i5" />
                  </Field>
                  <Field id="ram" label="RAM">
                    <Input type="text" value={ram} onChange={e => setRam(e.target.value)} placeholder="e.g. 16 GB DDR4" />
                  </Field>
                  <Field id="storage" label="Storage (HDD/SSD)">
                    <Input type="text" value={storage} onChange={e => setStorage(e.target.value)} placeholder="e.g. 512GB SSD" />
                  </Field>
                  <Field id="screenSize" label="Screen Size">
                    <Input type="text" value={screenSize} onChange={e => setScreenSize(e.target.value)} placeholder="e.g. 15.6" />
                  </Field>
                  <Field id="graphicsCard" label="Graphics Card">
                    <Input type="text" value={graphicsCard} onChange={e => setGraphicsCard(e.target.value)} placeholder="e.g. Intel Iris Xe" />
                  </Field>
                  <Field id="os" label="OS">
                    <Input type="text" value={os} onChange={e => setOs(e.target.value)} placeholder="e.g. Windows 11 Home" />
                  </Field>
                  <Field id="msOffice" label="MS Office Version">
                    <Input type="text" value={msOffice} onChange={e => setMsOffice(e.target.value)} placeholder="e.g. Office Home & Student 2021" />
                  </Field>
                  <Field id="antiVirus" label="Anti-Virus">
                    <Input type="text" value={antiVirus} onChange={e => setAntiVirus(e.target.value)} placeholder="e.g. QuickHeal" />
                  </Field>
                  <Field id="warrantyUpgrade" label="Warranty Upgrade">
                    <Input type="text" value={warrantyUpgrade} onChange={e => setWarrantyUpgrade(e.target.value)} placeholder="e.g. Extended 1 Year" />
                  </Field>
                </>
              )}
              {/* ── HEADPHONES ONLY FIELDS ── */}
              {isHeadphone && (
                <Field id="color" label="Color">
                  <Input type="text" value={color} onChange={e => setColor(e.target.value)} placeholder="e.g. Black, Silver" />
                </Field>
              )}
              {/* ── SHARED BY MULTIPLE CATEGORIES ── */}
              {(isLaptop || isHeadphone || isKbMouse) && (
                <Field id="warrantyPlan" label="Service / Warranty Plan">
                  <Input type="text" value={warrantyPlan} onChange={e => setWarrantyPlan(e.target.value)} placeholder="e.g. 3 Year ADP" />
                </Field>
              )}

              {(isHeadphone || isKbMouse || isClient) && (
                <Field id="hardwareType" label="Hardware / Device Type">
                  <Input type="text" value={hardwareType} onChange={e => setHardwareType(e.target.value)} placeholder="e.g. Wireless, Over-Ear" />
                </Field>
              )}
            </div>
          </details>
        )}

        {canAssign && (
          <div className="space-y-3 py-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-primary flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-accent" />
                  <span id="allocation-label">{isClient ? 'Assigned to' : 'Assign immediately'}</span>
                </h2>
                <p id="allocation-hint" className="text-xs text-secondary mt-1">
                  {isClient ? 'Required. When it is returned, it goes back to the client.'
                    : assignImmediately ? 'Select the person receiving this asset.' : 'Leave off to keep this asset available.'}
                </p>
              </div>
              {!isClient && <label htmlFor="assignImmediately" className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  id="assignImmediately" aria-labelledby="allocation-label" aria-describedby="allocation-hint"
                  type="checkbox"
                  checked={assignImmediately}
                  onChange={e => {
                    setAssignImmediately(e.target.checked);
                    clearHolderErrors();
                  }}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-raised peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition peer-checked:bg-accent" />
              </label>}
            </div>

            {assigning && (
              <div className="bg-base/60 p-3 sm:p-5 rounded-xl border border-accent/30 space-y-5 animate-fadeIn">
                {employeesLoading ? <p role="status">Loading employees…</p> : employeeError ? (
                  <button type="button" className="text-danger underline" onClick={retryEmployees}>Retry loading employees</button>
                ) : selectedEmployee ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <Identity person={selectedEmployee} />
                    <Button variant="secondary" size="sm" onClick={() => { setSelectedEmployeeId(''); setRechoosing(true); }}>Change</Button>
                  </div>
                ) : (
                  <EmployeePicker inputId="employeeSearch" focusOnOpen={!isClient || rechoosing} error={errors.selectedEmployeeId} people={safeEmployees}
                    query={employeeSearch} setQuery={setEmployeeSearch} emptyHint={isClient ? 'Add the employee first, on the Employees page.' : 'Add an employee or turn off immediate assignment.'}
                    choose={id => {
                      setSelectedEmployeeId(id);
                      setErrors(prev => ({ ...prev, selectedEmployeeId: null }));
                    }} />
                )}

                {/* Assignment Date & Note */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field id="assignedDate" label={iconLabel(Calendar, 'Assignment Effective Date')}>
                    <Input
                      type="date"
                      value={assignedDate}
                      onChange={(e) => setAssignedDate(e.target.value)}
                      className="cursor-pointer"
                    />
                  </Field>

                  <Field id="assignNote" label="Assignment Note (Optional)">
                    <Input
                      type="text"
                      maxLength={500} value={assignNote}
                      onChange={(e) => setAssignNote(e.target.value)}
                      placeholder="E.g., Issued with laptop sleeve and power adapter."
                    />
                  </Field>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Accessories / Sub-Assets */}
        {!isEdit && (
          <div className="space-y-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 basis-60">
                <h2 className="text-sm font-semibold text-primary">Linked accessories ({subAssets.length}/20)</h2>
                <p className="text-xs text-secondary mt-1">Accessories are assigned and returned with this device.</p>
              </div>
              <Button variant="secondary" size="sm" onClick={addSubAsset} disabled={subAssets.length >= 20}>
                <Plus className="size-4" /> Add accessory
              </Button>
            </div>
            {subAssets.map((sub, i) => (
              <div key={i} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.6fr] gap-3 p-3 bg-base/60 rounded-xl border border-border/60 relative">
                <div className="col-span-full flex flex-wrap gap-2 items-center justify-between">
                  <strong className="text-sm">Accessory {i + 1}</strong>
                  <label className="flex items-center gap-2 text-xs text-secondary">Ownership
                    <select aria-label={`Accessory ${i + 1} ownership`} className="rounded-lg border border-border bg-surface p-2 text-primary"
                      value={sub.assetType || ''} onChange={event => updateSubAsset(i, 'assetType', event.target.value)}>
                      <option value="">Same as device ({assetType})</option>
                      <option value="company">Company</option>
                      <option value="client">Client</option>
                    </select>
                  </label>
                </div>
                <Input type="text" className="col-span-full" aria-label={`Accessory ${i + 1} name`} maxLength={150}
                  value={sub.name || ''} onChange={event => updateSubAsset(i, 'name', event.target.value)}
                  placeholder="Accessory name (optional)" />
                <Select
                  aria-label={`Accessory ${i+1} category`} value={sub.categoryId}
                  onChange={e => updateSubAsset(i, 'categoryId', e.target.value)}
                >
                  <option value="">Select Category…</option>
                  {safeCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <Input
                  type="text"
                  aria-label={`Accessory ${i+1} model`} maxLength={150} value={sub.model}
                  onChange={e => updateSubAsset(i, 'model', e.target.value)}
                  placeholder="Model / Specs (e.g. 85W USB-C)"
                />
                <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
                  <Input
                    type="text"
                    id={`accessory-${i}`} aria-label={`Accessory ${i+1} serial number`} aria-required="true"
                    invalid={Boolean(errors[`accessory-${i}`])}
                    aria-describedby={errors[`accessory-${i}`] ? `accessory-error-${i}` : undefined}
                    value={sub.serialNumber}
                    onChange={e => updateSubAsset(i, 'serialNumber', e.target.value)}
                    placeholder="Serial number *"
                    className="flex-1 min-w-0 font-mono"
                  />
                  <button
                    type="button"
                    aria-label="Scan barcode / QR for serial number"
                    onClick={() => setScanTarget(i)}
                    className="p-2 rounded-lg bg-surface border border-border text-secondary hover:text-accent hover:border-accent/40 transition-colors shrink-0"
                    title="Scan barcode / QR for serial number"
                  >
                    <QrCode className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label="Remove Accessory" onClick={() => removeSubAsset(i)}
                    className="p-2 text-secondary hover:text-danger rounded-lg transition-colors" title="Remove Accessory">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {errors[`accessory-${i}`] && <p id={`accessory-error-${i}`} className="col-span-full text-xs text-danger">{errors[`accessory-${i}`]}</p>}
              </div>
            ))}
          </div>
        )}

      </fieldset>
      {/* Save bar — the form's only submit control. Sticky at the viewport
          bottom on md+; on phones it sits at the end of the form so it never
          covers inputs (the page already leaves room for the tab bar). */}
      <div className="md:sticky md:bottom-0 z-20 px-3 sm:px-6 py-3 sm:py-4 bg-surface/95 backdrop-blur-md border-t border-border rounded-b-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className={`text-xs flex items-center gap-1.5 ${errorCount ? 'text-danger' : 'text-secondary'}`} aria-live="polite">
          {errorCount ? (
            <>
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <button type="button" className="underline underline-offset-2 cursor-pointer" onClick={() => focusFirstInvalid(errors)}>{errorCount === 1 ? '1 field needs attention.' : `${errorCount} fields need attention.`}</button>
            </>
          ) : (
            <span>Fields marked <span className="text-danger">*</span> are required.</span>
          )}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2 max-sm:[&_button]:px-3">
          <Button
            type="button"
            variant="secondary"
            onClick={handleCancel}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={conflict || generatingSerial || (canReadCategories && categoriesLoading) || (canReadLocations && locationsLoading) || (isEdit && !isDirty)} loading={submitting}
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>{isEdit ? 'Save Changes' : 'Register Asset'}</span>
          </Button>
        </div>
      </div>
    </form>
    {conflict && <AssetEditConflict key={conflict.revision} id={initialData.id} changes={conflict.changes}
      close={() => setConflict(null)} busy={submitting} apply={revision => saveChanges(conflict.changes, revision)} />}
    {scanTarget !== null && <SerialCapture
      title={scanTarget === 'asset' ? 'Scan serial number' : `Scan accessory ${scanTarget + 1}`}
      onAccept={acceptSerial} onClose={() => setScanTarget(null)} />}
    </>
  );
}
