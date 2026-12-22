import React, { useEffect, useState } from 'react';
import { Lock, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axiosInstance';
import { useAuth } from '../../context/AuthContext';
import SettingsList, { ConfirmDelete } from './SettingsList';
import RoleMatrixModal from './RoleMatrixModal';

const queues = { it: 'IT', hardware: 'Hardware', hr: 'HR' };

export default function RolesTab() {
  const { user, hasPermission, refreshUser } = useAuth();
  const [data, setData] = useState({ roles: [], catalog: [] });
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const retry = () => setAttempt(n => n + 1);
  const director = hasPermission('*');
  const manage = hasPermission('roles:manage');
  const canGrant = key => director || hasPermission(key);
  const canEdit = role => manage && (director || (!role.isDirector && String(role.id) !== String(user?.roleId)
    && role.permissions.every(p => canGrant(p.key ?? p))));

  useEffect(() => {
    const controller = new AbortController();
    api.get('/roles', { signal: controller.signal }).then(({ data: response }) => {
      if (controller.signal.aborted) return;
      setData({
        roles: response.data.map(role => ({ ...role, permissions: role.permissions || [] })),
        catalog: response.permissionsCatalog || [],
      });
      setFailed(false);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [attempt]);

  async function remove(role) {
    await api.delete(`/roles/${role.id}`);
    toast.success('Role deleted');
    retry();
  }

  return (
    <>
      <SettingsList title="Roles & permissions" label="roles" items={data.roles} failed={failed} retry={retry}
        loading={loading} action="Create role" onAdd={manage ? () => setEditor({ role: null }) : null}
        searchText={role => [role.name, role.description, role.adminType, role.isSystem ? 'system' : 'custom',
          ...role.permissions.map(p => p.key ?? p)].join(' ')}>
        {results => results.map(role => {
          const editable = canEdit(role) && !failed;
          const count = Number(role.activeUserCount || 0);
          return (
            <li key={role.id} className="grid gap-2 px-3 py-4 @2xl:px-5 @2xl:grid-cols-[minmax(0,1fr)_10rem_10.75rem] items-center hover:bg-base/50 transition-colors">
              <div>
                <h3 className="flex items-center gap-2 font-semibold text-primary">
                  {role.name}
                  {role.isSystem && <Lock className="size-3.5 text-secondary shrink-0" aria-label="System role" />}
                </h3>
                {role.description && <p className="text-[13px] mt-1 text-secondary">{role.description}</p>}
              </div>
              <div className="text-[13px] text-secondary flex flex-wrap gap-x-3 @2xl:block">
                <p className="text-primary">{count} active {count === 1 ? 'employee' : 'employees'}</p>
                <p>{role.isDirector ? 'Full access' : `${role.permissions.length} ${role.permissions.length === 1 ? 'permission' : 'permissions'}`}</p>
                {role.adminType && <p>{queues[role.adminType] || role.adminType} queue</p>}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className="text-accent font-medium text-[13px] whitespace-nowrap min-h-9 pointer-coarse:min-h-11 cursor-pointer hover:underline"
                  aria-label={`${editable ? 'Edit' : 'View'} role permissions for ${role.name}`}
                  onClick={() => setEditor({ role })}>{editable ? 'Edit permissions' : 'View permissions'}</button>
                {editable && !role.isSystem && count === 0 && (
                  <button type="button" className="ml-auto size-9 pointer-coarse:size-11 shrink-0 grid place-items-center rounded-lg hover:bg-danger/10 text-secondary hover:text-danger cursor-pointer"
                    aria-label={`Delete custom role ${role.name}`} title="Delete role" onClick={() => setDeleting(role)}>
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </SettingsList>
      {deleting && <ConfirmDelete item={deleting} kind="role" onClose={() => setDeleting(null)} onDelete={remove} />}
      {editor && <RoleMatrixModal isOpen role={editor.role} permissionsCatalog={data.catalog}
        readOnly={failed || (editor.role ? !canEdit(editor.role) : !manage)} canGrant={canGrant}
        onClose={() => setEditor(null)} onSaved={() => { retry(); refreshUser(); }} />}
    </>
  );
}
