import React, { useState, useRef } from 'react';
import DraftModal from '../ui/DraftModal';
import Button from '../ui/Button';
import Field, { Input, Select, Textarea } from '../ui/Field';
import { Lock } from 'lucide-react';
import api from '../../api/axiosInstance';
import toast from 'react-hot-toast';

export default function RoleMatrixModal({ isOpen, onClose, role, permissionsCatalog, onSaved, readOnly, canGrant }) {
  const [name, setName] = useState(role?.name || '');
  const [description, setDescription] = useState(role?.description || '');
  const [adminType, setAdminType] = useState(role?.adminType || '');
  const initial = role?.permissions.map(p => p.key ?? p) || [];
  const [selectedKeys, setSelectedKeys] = useState(initial);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const queue = useRef(null);
  const changes = selectedKeys.filter(key => !initial.includes(key)).length + initial.filter(key => !selectedKeys.includes(key)).length;
  const dirty = Boolean(changes || name !== (role?.name || '') || description !== (role?.description || '') || adminType !== (role?.adminType || ''));
  const requiresQueue = !role?.isDirector && selectedKeys.includes('tickets:resolve');
  const words = query.toLowerCase().trim().split(/\s+/);
  const groupedCatalog = permissionsCatalog.filter(p => {
    const text = [p.module, p.key, p.description].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  }).reduce((groups, permission) => {
    (groups[permission.module] ??= []).push(permission);
    return groups;
  }, Object.create(null));

  const handleToggleKey = (key) => {
    if (role?.isDirector) return; // Director has all permissions
    setSelectedKeys(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  const handleToggleModule = (moduleKeys) => {
    if (role?.isDirector) return;
    const allSelected = moduleKeys.every(k => selectedKeys.includes(k));
    if (allSelected) {
      setSelectedKeys(prev => prev.filter(k => !moduleKeys.includes(k)));
    } else {
      setSelectedKeys(prev => Array.from(new Set([...prev, ...moduleKeys])));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (readOnly || submitting || !dirty || !permissionsCatalog.length) return;
    if (!name.trim()) return setError('Role name is required.');
    if (requiresQueue && !adminType) {
      queue.current?.focus();
      return setError('Choose a support queue to resolve tickets.');
    }
    setSubmitting(true);
    setError('');

    try {
      // Only submit edited fields. Sending unchanged keys would replace
      // permissions even for a description-only edit.
      const payload = {};
      if (!role || name !== role.name) payload.name = name.trim();
      if (!role || description !== (role.description || '')) payload.description = description.trim();
      if (!role || adminType !== (role.adminType || '')) payload.adminType = adminType || null;
      if (!role || changes) payload.permissionKeys = selectedKeys;

      if (role?.id) {
        await api.put(`/roles/${role.id}`, payload);
        toast.success('Role permissions updated successfully');
      } else {
        await api.post('/roles', payload);
        toast.success('Custom role created successfully');
      }

      if (onSaved) onSaved();
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to save role');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DraftModal
      busy={submitting}
      dirty={dirty}
      isOpen={isOpen}
      onClose={onClose}
      title={readOnly ? 'Role permissions' : role ? 'Edit role' : 'Create role'}
      maxWidth="max-w-2xl"
      footer={requestClose => (
        <>
          <Button variant="secondary" onClick={requestClose} disabled={submitting}>{readOnly ? 'Close' : 'Cancel'}</Button>
          {!readOnly && <Button type="submit" form="role-matrix-form" disabled={!dirty || !permissionsCatalog.length} loading={submitting}>
            {role ? 'Save changes' : 'Create role'}
          </Button>}
        </>
      )}
    >
      <form id="role-matrix-form" onSubmit={handleSubmit} className="space-y-5 wrap-anywhere">
        <fieldset disabled={readOnly || submitting} className="space-y-4 min-w-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field
              id="role-name"
              label="Role name"
              required
              hint={role?.isSystem ? (
                <span className="inline-flex items-center gap-1"><Lock className="w-3 h-3" /> System role name cannot be edited</span>
              ) : undefined}
            >
              <Input
                type="text"
                maxLength={100} disabled={role?.isSystem}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. IT Auditor"
              />
            </Field>

            <Field
              id="role-admin-type"
              label="Default support queue"
              hint={requiresQueue ? "Required to resolve tickets." : undefined}
            >
              <Select ref={queue} value={adminType} onChange={e => { setAdminType(e.target.value); setError(''); }}>
                <option value="">None</option>
                <option value="it">IT support</option>
                <option value="hardware">Hardware</option>
                <option value="hr">HR operations</option>
              </Select>
            </Field>
          </div>

          <Field id="role-description" label="Description">
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What can people with this role do?"
            />
          </Field>
        </fieldset>
        {!readOnly && role?.activeUserCount > 0 && (changes > 0 || adminType !== (role.adminType || '')) && (
          <p role="status" className="text-sm text-warning">These changes will affect {role.activeUserCount} active {role.activeUserCount === 1 ? 'employee' : 'employees'}.</p>
        )}
        <div className="flex flex-wrap justify-between items-center gap-2 border-t border-border pt-4">
          <h3 className="font-semibold text-sm">Permissions</h3>
          <span role="status" className="text-xs text-secondary">
            {role?.isDirector ? 'Full access' : `${selectedKeys.length} selected`}
            {changes > 0 && ` · ${changes} changed`}
          </span>
          <Input type="search" aria-label="Find permissions" placeholder="Find permissions" value={query}
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} onChange={e => setQuery(e.target.value)} />
        </div>
        {!permissionsCatalog.length ? <p role="alert" className="text-sm text-danger">Permissions unavailable. Close and reload settings.</p>
          : !Object.keys(groupedCatalog).length && <p className="text-sm text-secondary">No matching permissions. <button type="button" className="text-accent" onClick={() => setQuery('')}>Clear search</button></p>}
        {Object.entries(groupedCatalog).map(([moduleName, permissions]) => {
          const available = permissions.map(p => p.key).filter(canGrant);
          const checked = available.every(key => selectedKeys.includes(key));
          return (
            <fieldset key={moduleName} disabled={submitting} className="min-w-0 border-t border-border">
              <legend className="sr-only">{moduleName}</legend>
              <div className="flex items-center justify-between gap-2 min-h-11">
                <h4 className="font-semibold text-sm capitalize">{moduleName.replaceAll('_', ' ')}</h4>
                {!readOnly && !role?.isDirector && available.length > 0 && (
                  <button type="button" className="text-xs text-accent font-medium min-h-10 hover:underline cursor-pointer"
                    onClick={() => handleToggleModule(available)}>
                    {checked ? 'Deselect' : 'Select'} {query.trim() ? 'matches' : 'all'}
                  </button>
                )}
              </div>
              <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1">
                {permissions.map(p => {
                  const disabled = readOnly || role?.isDirector || !canGrant(p.key);
                  return (
                    <label key={p.key} className={`flex gap-2.5 items-start py-2 rounded-lg min-h-11 ${disabled ? '' : 'cursor-pointer hover:bg-base'}`}>
                      <input type="checkbox" disabled={disabled} className="size-4 shrink-0 mt-0.5 accent-accent"
                        checked={!!role?.isDirector || selectedKeys.includes(p.key)} onChange={() => handleToggleKey(p.key)} />
                      <span className="text-[13px] text-primary">{p.description || p.key}
                        <span className="block text-xs text-secondary">{p.description && p.key}{!readOnly && !canGrant(p.key) && ' · Restricted'}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
        {error && <div role="alert" className="sticky bottom-0 bg-surface p-3 text-sm text-danger border-t border-border">{error}</div>}
      </form>
    </DraftModal>
  );
}
