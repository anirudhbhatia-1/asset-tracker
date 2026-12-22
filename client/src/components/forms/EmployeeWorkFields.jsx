import React, { useId } from 'react';
import Field, { Input, Select } from '../ui/Field';
import { useAuth } from '../../context/AuthContext';
import useLocations from '../../hooks/useLocations';
import { parseLocationAddresses } from '../../utils/locationAddresses';
import { WORK_MODES } from '../../utils/workMode';

export default function EmployeeWorkFields({ departments, department, setDepartment,
  location, setLocation, address, setAddress, workMode, setWorkMode }) {
  const id = useId();
  const { hasPermission } = useAuth();
  const canRead = hasPermission('locations:read');
  const { locations, loading, error, refresh } = useLocations(canRead);
  const office = locations.find(item => item.name === location);
  const addresses = parseLocationAddresses(office).filter(item => typeof item === 'string' && item.trim());

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Field id={id + '-department'} label="Department">
          <Input list={id + '-teams'} maxLength={100} placeholder="Choose or type a department"
            autoComplete="off" value={department} onChange={e => setDepartment(e.target.value)} />
        </Field>
        <datalist id={id + '-teams'}>
          {departments.map(name => <option key={name} value={name} />)}
        </datalist>
        <Field id={id + '-mode'} label="Work mode">
          <Select value={workMode} onChange={e => setWorkMode(e.target.value)}>
            {WORK_MODES.map(mode => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
          </Select>
        </Field>
      </div>
      {canRead && (
        <Field id={id + '-office'} label="Office location" error={error ? 'Could not load offices.' : undefined}
          labelAction={error && <button type="button" className="text-sm text-accent" onClick={refresh}>Retry</button>}>
          <Select value={location} disabled={loading || !!error} onChange={e => {
            setLocation(e.target.value);
            setAddress('');
          }}>
            <option value="">{loading ? 'Loading offices…' : 'No office selected'}</option>
            {location && !office && <option value={location}>{location}</option>}
            {locations.map(item => <option key={item.id ?? item.name} value={item.name}>{item.name}</option>)}
          </Select>
        </Field>
      )}
      {canRead && (addresses.length > 0 || address) && (
        <Field id={id + '-address'} label="Office address">
          <Select value={address} disabled={loading || !!error} onChange={e => setAddress(e.target.value)}>
            <option value="">No address selected</option>
            {address && !addresses.includes(address) && <option value={address}>{address}</option>}
            {[...new Set(addresses)].map(value => <option key={value} value={value}>{value}</option>)}
          </Select>
        </Field>
      )}
    </>
  );
}
