import React, { useState, useMemo } from 'react';
import DraftModal from '../ui/DraftModal';
import Button from '../ui/Button';
import Field, { Input, Select } from '../ui/Field';
import { UserPlus } from 'lucide-react';
import EmployeeWorkFields from './EmployeeWorkFields';
import useRoles, { defaultRoleValue } from '../../hooks/useRoles';
import { rolePayload } from '../../api/employeesApi';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_WORK_MODE } from '../../utils/workMode';

const DEPARTMENTS = ['Engineering', 'Product', 'Design', 'Operations', 'HR', 'IT', 'Finance', 'Marketing', 'Sales'];

// `departments`: names already used in the directory, offered alongside the defaults.
export default function AddEmployeeModal(props) {
  return props.isOpen ? <AddForm {...props} /> : null;
}

function AddForm({ onClose, onAdd, onRestore, departments = [] }) {
  const departmentOptions = useMemo(
    () => [...new Set([...DEPARTMENTS, ...departments.filter(Boolean)])].sort((a, b) => a.localeCompare(b)),
    [departments],
  );
  const { hasPermission } = useAuth();
  const canGrantAccess = hasPermission('employees:grant-access');
  const { roles } = useRoles(canGrantAccess);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('');
  const [location, setLocation] = useState('');
  const [address, setAddress] = useState('');
  const [workMode, setWorkMode] = useState(DEFAULT_WORK_MODE);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  // { employeeId, name } when this email belongs to someone who was removed.
  const [removed, setRemoved] = useState(null);
  
  const [grantAccess, setGrantAccess] = useState(false);
  const [choice, setRole] = useState('');
  const role = choice || defaultRoleValue(roles);
  const [temporaryPassword, setTemporaryPassword] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!name.trim() || !email.trim()) {
      setError('Name and valid email address are required.');
      return;
    }

    setSubmitting(true);
    setError('');
    setRemoved(null);
    try {
      const result = await onAdd({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        department: department.trim(),
        location,
        address,
        workMode,
        grantAccess,
        ...(grantAccess ? rolePayload(role) : {}),
      });
      
      // If a temp password came back, show it instead of closing
      if (result?.temporaryPassword) {
        setTemporaryPassword(result.temporaryPassword);
      } else {
        onClose();
      }
    } catch (err) {
      if (err.response?.data?.reason === 'EMPLOYEE_REMOVED') setRemoved(err.response.data.details);
      setError(err.response?.data?.message || err.message || 'Failed to add employee. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async () => {
    setSubmitting(true);
    try {
      await onRestore(removed.employeeId, { name: name.trim(), department: department.trim(), location, address, workMode });
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not restore this employee. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DraftModal
      busy={submitting}
      dirty={!temporaryPassword && (name || email || department || location || address || workMode !== DEFAULT_WORK_MODE || grantAccess)}
      isOpen
      onClose={onClose}
      title="Add employee"
      maxWidth="max-w-lg"
      footer={requestClose => temporaryPassword ? (
        <Button variant="primary" onClick={requestClose}>Done</Button>
      ) : (
        <>
          <Button variant="ghost" onClick={requestClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="add-employee-form" variant="primary" loading={submitting}>
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>Add employee</span>
          </Button>
        </>
      )}
    >
      {temporaryPassword ? (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-success/10 border border-success/30 text-success text-sm text-center">
            Employee created with login access!
          </div>
          <p className="text-sm text-secondary">
            Share these credentials securely with <strong className="text-primary">{name}</strong>.
          </p>
          <div className="p-4 rounded-xl bg-base border border-border space-y-3">
            <div>
              <span className="block text-xs text-secondary mb-1">Email</span>
              <code className="wrap-anywhere text-sm font-bold text-primary">{email.trim().toLowerCase()}</code>
            </div>
            <div>
              <span className="block text-xs text-secondary mb-1">Temporary Password</span>
              <code className="wrap-anywhere text-sm font-bold text-accent select-all bg-accent/10 px-2 py-1 rounded">{temporaryPassword}</code>
            </div>
          </div>
        </div>
      ) : (
        <form id="add-employee-form" onSubmit={handleSubmit}>
          <fieldset disabled={submitting} className="space-y-4 min-w-0">
            {error && (
              <div role="alert" className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-xs text-danger">
                {error}
                {removed && onRestore && (
                  <div className="mt-2 space-y-2">
                    <p className="text-secondary">They come back with the details entered here and without a login; give access again from their row.</p>
                    <Button size="sm" variant="secondary" onClick={handleRestore}>Restore {removed.name}</Button>
                  </div>
                )}
              </div>
            )}

            <Field id="add-emp-name" label="Full Name" required>
              <Input
                type="text" maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="E.g., Priya Patel"
              />
            </Field>

            <Field id="add-emp-email" label="Email Address" required>
              <Input
                type="email"
                autoComplete="off"
                spellCheck={false}
                value={email}
                onChange={(e) => { setEmail(e.target.value); setRemoved(null); setError(''); }}
                placeholder="E.g., priya.patel@company.com"
              />
            </Field>

            <EmployeeWorkFields departments={departmentOptions} department={department} setDepartment={setDepartment}
              location={location} setLocation={setLocation} address={address} setAddress={setAddress}
              workMode={workMode} setWorkMode={setWorkMode} />

            {/* Grant Login Access Toggle */}
            {canGrantAccess && (
            <div className="pt-2 border-t border-border">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={grantAccess}
                  onChange={(e) => setGrantAccess(e.target.checked)}
                  className="w-4 h-4 rounded text-accent border-border focus:ring-accent"
                />
                <span className="text-sm font-medium text-primary">Also create a login account</span>
              </label>
              {grantAccess && (
                <Field id="add-emp-role" label="Role" className="mt-3 ml-7">
                  <Select value={role} onChange={(e) => setRole(e.target.value)}>
                    {roles.map((r) => (
                      <option key={r.value} value={r.value}>{r.name}</option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
            )}
          </fieldset>
        </form>
      )}
    </DraftModal>
  );
}
