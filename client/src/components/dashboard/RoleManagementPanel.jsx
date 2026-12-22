import React, { useState, useEffect } from 'react';
import { ShieldCheck, Key } from 'lucide-react';
import api from '../../api/axiosInstance';
import { createPeopleMatcher } from '../../utils/peopleSearch';
import { getInitials } from '../../utils/initials';
import { roleLabel } from '../../utils/roleLabel';
import Card, { CardHeader } from '../ui/Card';
import Pill from '../ui/Pill';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import { Select } from '../ui/Field';
import { useAuth } from '../../context/AuthContext';
import { isDirectorEmployee } from '../../utils/offboarding';

// Role chip colours (red is kept for things that need action now).
const ROLE_TONES = {
  director: 'purple',
  admin: 'accent',
  hr: 'warning',
  employee: 'info',
};

export default function RoleManagementPanel({ employees = [], onRoleChange }) {
  const loginUsers = employees.filter(emp => emp.hasLogin && !emp.deletedAt);
  const [roles, setRoles] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [proposal, setProposal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const { user, hasPermission } = useAuth();
  // The server refuses the same: only a Director changes a Director, and
  // nobody hands out a Director role or permissions they don't hold
  // (the default Employee role is always allowed).
  const actorIsDirector = Boolean(user?.isDirector || user?.role === 'director');
  const mayAssign = role => actorIsDirector || (role.isSystem && role.name.toLowerCase() === 'employee')
    || (!role.isDirector && (role.permissions || []).every(perm => hasPermission(perm.key)));
  const matches = createPeopleMatcher(query);
  const visible = loginUsers.filter(emp => matches(emp.name, emp.email, emp.department, emp.customRoleName || roleLabel(emp)));

  useEffect(() => {
    const controller = new AbortController();
    api.get('/roles', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setRoles(Array.isArray(data?.data) ? data.data : []);
      })
      .catch(() => { if (!controller.signal.aborted) setRoles([]); });
    return () => controller.abort();
  }, [attempt]);

  const cancel = () => { if (!saving) setProposal(null); };
  const apply = async () => {
    if (!proposal || saving) return;
    setSaving(true);
    try {
      if (await onRoleChange(proposal.employee.id, String(proposal.role.id))) setProposal(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader icon={ShieldCheck} title="Role management"
        actions={<Pill size="md">{loginUsers.length} active accounts</Pill>} />
      <div className="p-4 sm:px-5 space-y-3">
        <input type="search" aria-label="Search accounts" placeholder="Search accounts or roles"
          value={query} onChange={e => setQuery(e.target.value)}
          className="w-full max-w-md rounded-xl border border-border bg-base px-3 py-2 text-primary" />
        {roles?.length === 0 && (
          <div role="alert" className="flex items-center justify-between gap-3 text-sm text-danger">
            Roles unavailable. Changes are paused.
            <Button size="sm" variant="secondary" onClick={() => { setRoles(null); setAttempt(n => n + 1); }}>Retry</Button>
          </div>
        )}
        {!roles && <p role="status" className="text-sm text-secondary">Loading roles…</p>}
        {!visible.length && <p role="status" className="text-sm text-secondary">
          {loginUsers.length ? 'No accounts match your search.' : 'No employees have login accounts yet.'}
        </p>}
      </div>
      <ul aria-label="Employee roles" className="divide-y divide-border @container">
        {visible.map(emp => {
          const current = emp.customRoleName || roleLabel(emp);
          const original = roles?.find(r => emp.roleId != null
            ? String(r.id) === String(emp.roleId) : r.name.toLowerCase() === emp.role);
          return (
            <li key={emp.id} className="grid items-center gap-3 p-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_13rem] hover:bg-raised/40 transition-colors">
              <div className="flex gap-3 items-center min-w-0">
                <span aria-hidden="true" className="size-9 shrink-0 grid place-items-center rounded-full bg-accent/10 text-accent font-semibold text-xs">{getInitials(emp.name)}</span>
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-semibold text-sm">{emp.name}</p>
                  <p className="text-xs text-secondary">{[emp.email, emp.department].filter(Boolean).join(' · ')}</p>
                </div>
              </div>
              <Pill tone={ROLE_TONES[emp.role] || 'neutral'} icon={Key} className="justify-self-start max-w-full whitespace-normal! wrap-anywhere">{current}</Pill>
              <Select aria-label={`Change role for ${emp.name} (${emp.email})`}
                disabled={!roles?.length || saving || (!actorIsDirector && isDirectorEmployee(emp))}
                title={!actorIsDirector && isDirectorEmployee(emp) ? 'Only a Director can change a Director' : undefined}
                value={original?.id ?? ''}
                onChange={event => {
                  const role = roles.find(r => String(r.id) === event.target.value);
                  if (role && role !== original) setProposal({ employee: emp, current, role });
                }}>
                {!original && <option value="" disabled>{current}</option>}
                {roles?.filter(role => role === original || mayAssign(role))
                  .map(role => <option key={role.id} value={role.id} disabled={role === original && !mayAssign(role)}>{role.name}</option>)}
              </Select>
            </li>
          );
        })}
      </ul>
      <Modal isOpen={!!proposal} onClose={cancel} title="Review role change" fitViewport
        footer={<>
          <Button variant="secondary" disabled={saving} onClick={cancel}>Cancel</Button>
          <Button loading={saving} onClick={apply}>Apply role change</Button>
        </>}>
        {proposal && <div className="space-y-3 wrap-anywhere text-sm">
          <p className="font-semibold">{proposal.employee.name} · {proposal.employee.email}</p>
          <p>Change access from <strong>{proposal.current}</strong> to <strong>{proposal.role.name}</strong>?</p>
          <p className="text-secondary">{proposal.role.description || 'The new role determines which records and actions this account can access.'}</p>
        </div>}
      </Modal>
    </Card>
  );
}
