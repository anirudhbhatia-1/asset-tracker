import React, { useState } from 'react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { Key, KeyRound, Edit3 } from 'lucide-react';
import useRoles, { findRoleValue, defaultRoleValue } from '../../hooks/useRoles';

export default function RoleManagementModal(props) {
  return props.isOpen && props.employee ? <AccessForm key={props.employee.id} {...props} /> : null;
}

function AccessForm({ onClose, employee, onGrantAccess, onChangeRole, onGrantGoogleAccess }) {
  const { roles } = useRoles();
  const [choice, setRole] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [tempPassword, setTempPassword] = useState('');

  const role = choice || (employee.hasLogin && findRoleValue(roles, employee)) || defaultRoleValue(roles);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    
    try {
      if (employee.hasLogin) {
        // Change role
        await onChangeRole(employee.id, role);
        onClose();
      } else {
        // Grant access
        const res = await onGrantAccess(employee.id, role);
        setTempPassword(res.temporaryPassword);
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to manage role.');
    } finally {
      setSubmitting(false);
    }
  };


  return (
    <Modal isOpen fitViewport onClose={() => { if (!submitting) onClose(); }} title="Manage Access & Role" maxWidth="max-w-md">
      {!tempPassword ? (
        <form onSubmit={handleSubmit} className="space-y-4 wrap-anywhere">
          {error && (
            <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 text-xs text-danger">
              {error}
            </div>
          )}

          <div className="flex items-center gap-4 p-4 rounded-xl bg-base border border-border">
            <div className="w-10 h-10 shrink-0 rounded-full bg-raised flex items-center justify-center text-primary font-bold">
              {employee.avatarUrl ? (
                <img src={employee.avatarUrl} alt={employee.name} className="w-full h-full object-cover rounded-full" />
              ) : (
                <span>{employee.name.charAt(0).toUpperCase()}</span>
              )}
            </div>
            <div>
              <h3 className="text-sm font-bold text-primary">{employee.name}</h3>
              <p className="text-xs text-secondary">{employee.email}</p>
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-primary mb-2">System Role</span>
            <div className="space-y-2">
              {roles.map((r) => (
                <label
                  key={r.value}
                  className={`flex items-start p-3 border rounded-xl cursor-pointer transition ${
                    role === r.value
                      ? 'border-accent bg-accent/5'
                      : 'border-border bg-base hover:border-border/80'
                  }`}
                >
                  <input
                    type="radio"
                    name="role"
                    value={r.value}
                    checked={role === r.value}
                    onChange={(e) => setRole(e.target.value)}
                    className="mt-0.5 text-accent focus:ring-accent border-secondary bg-surface"
                  />
                  <div className="ml-3">
                    <span className="block text-sm font-medium text-primary">{r.name}</span>
                    {r.description && <span className="block text-xs text-secondary mt-0.5">{r.description}</span>}
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-border flex flex-col gap-2">
            {import.meta.env.DEV && !employee.hasLogin && (
              // TESTING ONLY — Grant Google Access button
              // WHEN GOING TO PRODUCTION: Remove this button entirely.
              <Button
                variant="secondary"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  setError('');
                  try {
                    await onGrantGoogleAccess(employee.id);
                    onClose();
                  } catch (err) {
                    setError(err.response?.data?.message || 'Failed to grant Google access');
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="w-full"
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>Grant Google Login (Testing Only)</span>
              </Button>
            )}
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={submitting}>
                {employee.hasLogin ? <Edit3 className="w-4 h-4" aria-hidden="true" /> : <Key className="w-4 h-4" aria-hidden="true" />}
                <span>{employee.hasLogin ? 'Save Role Changes' : 'Grant Password Access'}</span>
              </Button>
            </div>
          </div>
        </form>
      ) : (
        <div className="space-y-4 wrap-anywhere">
          <div className="p-4 rounded-xl bg-success/10 border border-success/30 text-success text-sm text-center">
            Login access granted successfully!
          </div>
          
          <div className="space-y-2">
            <p className="text-sm text-secondary">
              A login account has been created for <strong className="text-primary">{employee.name}</strong>. Please securely share these temporary credentials with them.
            </p>
            <div className="p-4 rounded-xl bg-base border border-border space-y-3">
              <div>
                <span className="block text-xs text-secondary mb-1">Email</span>
                <code className="text-sm font-bold text-primary">{employee.email}</code>
              </div>
              <div>
                <span className="block text-xs text-secondary mb-1">Temporary Password</span>
                <code className="text-sm font-bold text-accent select-all bg-accent/10 px-2 py-1 rounded">{tempPassword}</code>
              </div>
            </div>
          </div>
          
          <div className="pt-4 border-t border-border flex justify-end">
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
