import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { parseLocationAddresses } from '../../utils/locationAddresses';
import useLocations from '../../hooks/useLocations';
import { useAuth } from '../../context/AuthContext';
import SettingsList from './SettingsList';
import Button from '../ui/Button';
import DraftModal from '../ui/DraftModal';
import Field, { Input, Textarea } from '../ui/Field';
import { createLocation, updateLocationAddresses } from '../../api/locationsApi';

function addresses(location) {
  return parseLocationAddresses(location).filter(value => typeof value === 'string' && value.trim());
}

function LocationEditor({ location, locations, onClose }) {
  const original = addresses(location);
  const [name, setName] = useState('');
  const [rows, setRows] = useState(original.length ? original : ['']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cleaned = rows.map(value => value.trim()).filter(Boolean);
  const keys = cleaned.map(value => value.toLowerCase().replace(/\s+/g, ' '));
  const duplicate = new Set(keys).size !== keys.length;
  const exists = locations.some(item => item.name.trim().toLowerCase() === name.trim().toLowerCase());
  const dirty = location ? JSON.stringify(cleaned) !== JSON.stringify(original.map(value => value.trim())) : !!name.trim();
  const invalid = !dirty || (location ? duplicate : exists);

  async function submit(event) {
    event.preventDefault();
    if (invalid || busy) return;
    setBusy(true);
    setError('');
    try {
      if (location) await updateLocationAddresses(location.id, { addresses: cleaned });
      else await createLocation({ name: name.trim() });
      toast.success(location ? 'Addresses updated' : 'Location added');
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the location. Try again.');
      setBusy(false);
    }
  }

  return (
    <DraftModal isOpen dirty={dirty} busy={busy} onClose={onClose} maxWidth="max-w-lg"
      title={location ? 'Manage addresses' : 'Add location'} footer={close => <>
        <Button variant="secondary" onClick={close} disabled={busy}>Cancel</Button>
        <Button form="location-form" type="submit" loading={busy} disabled={invalid}>
          {location ? 'Save changes' : 'Add location'}
        </Button>
      </>}>
      <form id="location-form" onSubmit={submit}>
        <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
          {!location ? (
            <Field id="office-name" label="Location name" required error={exists ? 'This location already exists.' : undefined}>
              <Input data-autofocus value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="Chennai office" />
            </Field>
          ) : (
            <>
              <h3 className="font-semibold wrap-anywhere">{location.name}</h3>
              {rows.map((value, index) => (
                <div className="flex items-center gap-2" key={index}>
                  <Field className="flex-1 min-w-0" id={`address-${index}`} label={`Address ${index + 1}`}>
                    <Textarea value={value} maxLength={500} rows={2} placeholder="Street, city and postal code"
                      onChange={e => setRows(rows.map((row, i) => index === i ? e.target.value : row))} />
                  </Field>
                  <button type="button" aria-label={`Remove address ${index + 1}`} onClick={() => setRows(rows.filter((_, i) => i !== index))}
                    className="size-11 grid place-items-center rounded-lg text-secondary hover:bg-danger/10 hover:text-danger cursor-pointer">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
              <Button variant="secondary" size="sm" onClick={() => {
                setRows([...rows, '']);
                requestAnimationFrame(() => document.getElementById(`address-${rows.length}`)?.focus());
              }}><Plus className="size-4" />Add address</Button>
              {duplicate && <p role="alert" className="text-danger">Remove duplicate addresses before saving.</p>}
              {original.length > 0 && !cleaned.length && <p role="status" className="text-warning">Saving will remove all addresses from this location.</p>}
            </>
          )}
          {error && <p role="alert" className="text-danger wrap-anywhere">{error}</p>}
        </fieldset>
      </form>
    </DraftModal>
  );
}

export default function LocationsTab() {
  const { locations, loading, error, refresh } = useLocations();
  const { hasPermission } = useAuth();
  const manage = hasPermission('locations:manage') && !error;
  const [editor, setEditor] = useState(null);
  return (
    <>
      <SettingsList items={locations} title="Office Locations" label="locations" failed={error} retry={refresh} loading={loading}
        searchText={item => [item.name, ...addresses(item)].join(' ')} action="Add Location" onAdd={manage ? () => setEditor({}) : null}>
        {results => results.map(location => {
          const list = addresses(location);
          return (
            <li key={location.id} className="grid items-center gap-2 p-3 @2xl:px-5 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] hover:bg-base/50 transition-colors">
              <h3 className="font-semibold text-primary">{location.name}</h3>
              <div className="text-[13px] text-secondary space-y-2">
                {list.length ? list.map((value, index) => <p key={index} className="whitespace-pre-line">{value}</p>) : 'No addresses added'}
              </div>
              {manage && <button type="button" aria-label={`Manage addresses for ${location.name}`} onClick={() => setEditor({ location })}
                className="justify-self-start text-accent font-medium text-[13px] hover:underline min-h-10 cursor-pointer">
                Manage addresses
              </button>}
            </li>
          );
        })}
      </SettingsList>
      {editor && <LocationEditor locations={locations} location={editor.location} onClose={() => setEditor(null)} />}
    </>
  );
}
