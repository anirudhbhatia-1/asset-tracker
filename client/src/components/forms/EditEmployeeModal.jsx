import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import useRoles, { findRoleValue } from '../../hooks/useRoles';
import { normalizeWorkMode } from '../../utils/workMode';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import DraftModal from '../ui/DraftModal';
import Field, { Input, Select } from '../ui/Field';
import EmployeeWorkFields from './EmployeeWorkFields';

export default function EditEmployeeModal(props) {
  return props.isOpen && props.employee ? <EditForm key={props.employee.id} {...props} /> : null;
}

function EditForm({ employee, departments = [], onClose, onSave, onChangeRole }) {
  const { user, hasPermission } = useAuth();
  const canEditRole = employee.hasLogin && String(user.id) !== String(employee.id)
    && hasPermission('roles:manage') && !!onChangeRole;
  const { roles, loading } = useRoles(canEditRole);
  const currentRole = findRoleValue(roles, employee);
  const [role, setRole] = useState('');
  const [name, setName] = useState(employee.name || '');
  const [department, setDepartment] = useState(employee.department || '');
  const [location, setLocation] = useState(employee.location || '');
  const [address, setAddress] = useState(employee.address || '');
  const [workMode, setWorkMode] = useState(normalizeWorkMode(employee.workMode));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(false);
  const [saved, setSaved] = useState(employee);
  const profile = { name: name.trim(), department: department.trim(), location, address, workMode };
  const changes = Object.fromEntries(Object.entries(profile).filter(([key, value]) =>
    value !== (key === 'workMode' ? normalizeWorkMode(saved.workMode) : saved[key]?.trim() || '')));
  const profileChanged = Object.keys(changes).length > 0;
  const roleChanged = canEditRole && currentRole && role && role !== currentRole;
  const dirty = profileChanged || roleChanged;

  async function submit(event) {
    event.preventDefault();
    if (submitting || !dirty || !profile.name) return;
    if (roleChanged) setReview(true);
    else await save();
  }

  async function save() {
    if (submitting) return;
    setReview(false);
    setSubmitting(true);
    setError('');
    let profileSaved = false;
    try {
      if (profileChanged) {
        await onSave(employee.id, changes);
        setSaved(profile);
        profileSaved = true;
      }
      if (roleChanged) await onChangeRole(employee.id, role);
      onClose();
    } catch (err) {
      setError(profileSaved ? 'Profile saved. The role change failed. Try saving again.'
        : err.response?.data?.message || 'Could not save changes. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <DraftModal isOpen onClose={onClose} dirty={dirty} busy={submitting} title="Edit employee" maxWidth="max-w-lg"
        footer={requestClose => <>
          <Button variant="ghost" onClick={requestClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" form="edit-employee" loading={submitting} disabled={!dirty || !profile.name}>Save changes</Button>
        </>}>
        <form id="edit-employee" onSubmit={submit}>
          <fieldset className="space-y-4 min-w-0" disabled={submitting}>
            <Field id="edit-name" label="Full name" required error={!profile.name ? 'Enter a name.' : undefined}>
              <Input value={name} maxLength={150} onChange={e => setName(e.target.value)} />
            </Field>
            <Field id="edit-email" label="Email address">
              <Input readOnly value={employee.email || ''} />
            </Field>
            <EmployeeWorkFields departments={departments} department={department} setDepartment={setDepartment}
              location={location} setLocation={setLocation} address={address} setAddress={setAddress}
              workMode={workMode} setWorkMode={setWorkMode} />
            {canEditRole && !loading && currentRole && (
              <Field id="edit-role" label="Login role" hint={roleChanged ? 'Saving will change this employee’s permissions.' : undefined}>
                <Select value={role || currentRole} onChange={e => setRole(e.target.value)}>
                  {roles.map(item => <option key={item.value} value={item.value}>{item.name}</option>)}
                </Select>
              </Field>
            )}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          </fieldset>
        </form>
      </DraftModal>
      <Modal isOpen={review} fitViewport title="Review role change" onClose={() => setReview(false)}
        footer={<>
          <Button variant="secondary" onClick={() => setReview(false)}>Cancel</Button>
          <Button onClick={save}>Apply role change</Button>
        </>}>
        <p className="text-sm wrap-anywhere">Change {employee.name}’s access from <strong>{roles.find(item => item.value === currentRole)?.name}</strong> to <strong>{roles.find(item => item.value === role)?.name}</strong>?</p>
        {profileChanged && <p className="mt-2 text-sm text-secondary">Your profile edits will also be saved.</p>}
      </Modal>
    </>
  );
}
