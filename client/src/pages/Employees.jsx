import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPeopleMatcher } from '../utils/peopleSearch';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import useEmployees from '../hooks/useEmployees';
import EmployeeAssetDrawer from '../components/employees/EmployeeAssetDrawer';
import EmployeeAccessModal from '../components/employees/EmployeeAccessModal';
import AddEmployeeModal from '../components/forms/AddEmployeeModal';
import RoleManagementModal from '../components/forms/RoleManagementModal';
import EditEmployeeModal from '../components/forms/EditEmployeeModal';
import BulkAssignModal from '../components/forms/BulkAssignModal';
import StartOffboardingModal from '../components/offboarding/StartOffboardingModal';
import StartAuditModal from '../components/audits/StartAuditModal';
import { useOffboarding } from '../hooks/useOffboarding';
import { formatDate, formatDateTime } from '../utils/formatters';
import RoleManagementPanel from '../components/dashboard/RoleManagementPanel';
import Button from '../components/ui/Button';
import Pill from '../components/ui/Pill';
import { controlClass } from '../components/ui/fieldStyles';
import EmptyState from '../components/ui/EmptyState';
import FilterSelect from '../components/ui/FilterSelect';
import SegmentedControl, { SegmentPanel } from '../components/ui/SegmentedControl';
import PageHeader from '../components/ui/PageHeader';
import { Users, Search, SlidersHorizontal, UserPlus, RefreshCw, Archive, ShieldCheck, Package, KeyRound, UserX, UserMinus, LogOut, Pencil, Lock, LockOpen, ClipboardCheck, History } from 'lucide-react';
import { WORK_MODES, workModeLabel, matchesWorkModeFilter } from '../utils/workMode';
import { getInitials } from '../utils/initials';
import { distinctDepartments } from '../utils/departments';
import { roleLabel } from '../utils/roleLabel';
import RowActionsMenu from '../components/employees/RowActionsMenu';
import { isSignInLocked } from '../utils/lockout';
import { isDirectorEmployee } from '../utils/offboarding';
import { resolveDeepLink } from '../utils/searchParams';
const accessOptions = ['All access', 'With access', 'No access', 'Locked'].map(label => ({ label, value: label }));
const modes = [{ value: 'all', label: 'Work mode' }, ...WORK_MODES];
const sortOptions = ['Name A–Z', 'Name Z–A', 'Department'].map(label => ({ label, value: label }));
const rowLayout = 'grid grid-cols-[minmax(0,1fr)_auto] @[630px]:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)_minmax(0,.8fr)_8.5rem] gap-x-4 gap-y-2 items-center px-3 @[630px]:px-5';

export default function Employees() {
  const { user, hasPermission } = useAuth();
  const canGrantAccess = hasPermission('employees:grant-access');
  const canManageRoles = hasPermission('roles:manage');
  const canCreate = hasPermission('employees:create');
  const canEdit = hasPermission('employees:manage');
  const canAssignAssets = hasPermission('employees:assign-assets');
  const canStartOffboarding = hasPermission('offboarding:create');
  // Only a Director may reset, unlock, revoke or offboard a Director (the
  // server refuses it for everyone else), so those actions aren't offered.
  const actorIsDirector = Boolean(user?.isDirector || user?.role === 'director');
  const mayManage = (emp) => actorIsDirector || !isDirectorEmployee(emp);
  const canReadOffboarding = hasPermission('offboarding:read');
  const canReadAudits = hasPermission('asset_audits:read');
  const canPerformAudits = hasPermission('asset_audits:perform');
  const navigate = useNavigate();
  const { createRequest: createOffboarding } = useOffboarding();
  const { employees, loading, refreshing, error, refresh, addEmployee, restoreEmployee, updateEmployee, changeRole, grantAccess, grantGoogleAccess, changeRoleInline, resetPassword, revokeAccess, unlockSignIn } = useEmployees();
  const [tab, setActiveTab] = useState('directory');
  const activeTab = canManageRoles ? tab : 'directory'; // 'directory' | 'roles'
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState('');
  const [selectedAccess, setSelectedAccess] = useState('All access');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState('Name A–Z');
  const [selectedWorkMode, setSelectedWorkMode] = useState('all');
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  const [bulkAssignTarget, setBulkAssignTarget] = useState(null);
  // { mode: 'reset' | 'revoke', employee } for the access action dialog.
  const [accessAction, setAccessAction] = useState(null);
  // Employee whose exit is being started from their row.
  const [offboardTarget, setOffboardTarget] = useState(null);
  const [auditTarget, setAuditTarget] = useState(null);

  const safeEmployees = useMemo(() => (Array.isArray(employees) ? employees : []), [employees]);

  // Deep link (e.g. from global search): /employees?employee=<id> opens that
  // person's assets drawer once the directory has loaded.
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkId = searchParams.get('employee');
  const handledDeepLinkRef = useRef(null);
  const clearDeepLink = useCallback(() => {
    setSearchParams((prev) => {
      if (!prev.has('employee')) return prev;
      const next = new URLSearchParams(prev);
      next.delete('employee');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  useEffect(() => {
    if (!deepLinkId) {
      handledDeepLinkRef.current = null;
      return;
    }
    if (handledDeepLinkRef.current === deepLinkId) return;
    // Decided only once the directory has settled: while it loads or
    // refreshes nothing is concluded, and if it failed to load, "not found"
    // would mislead — the link stays so a retry can still honour it.
    const { status, match } = resolveDeepLink({ id: deepLinkId, list: safeEmployees, loading, refreshing, error });
    if (status === 'wait' || status === 'error') return;
    handledDeepLinkRef.current = deepLinkId;
    if (status === 'open') {
      setActiveTab('directory');
      setSelectedEmployee(match);
      setIsDrawerOpen(true);
    } else {
      toast.error('That person was not found or is no longer visible to you.');
      clearDeepLink();
    }
  }, [deepLinkId, loading, refreshing, error, safeEmployees, clearDeepLink]);
  const departments = useMemo(() => {
    const unique = new Map();
    for (const name of distinctDepartments(safeEmployees)) unique.set(name.toLowerCase(), name);
    return [...unique.values()];
  }, [safeEmployees]);
  const departmentOptions = useMemo(() => [
    { value: '', label: 'All departments', shortLabel: 'Department' },
    ...departments.map(label => ({ label, value: label })),
    ...(selectedDepartment && !departments.includes(selectedDepartment)
      ? [{ label: selectedDepartment, value: selectedDepartment }] : []),
  ], [departments, selectedDepartment]);

  const activeFilters = [selectedDepartment, selectedAccess !== 'All access', selectedWorkMode !== 'all'].filter(Boolean).length;
  const hasFilters = Boolean(searchTerm.trim() || activeFilters);
  const resetFilters = () => {
    setSearchTerm('');
    setSelectedDepartment('');
    setSelectedAccess('All access');
    setSelectedWorkMode('all');
  };

  const filteredEmployees = useMemo(() => {
    const matches = createPeopleMatcher(searchTerm);
    return safeEmployees.filter(emp => {
      if (selectedDepartment && emp.department?.trim().toLowerCase() !== selectedDepartment.toLowerCase()) return false;
      if (selectedAccess === 'With access' && !emp.hasLogin) return false;
      if (selectedAccess === 'No access' && emp.hasLogin) return false;
      if (selectedAccess === 'Locked' && !isSignInLocked(emp)) return false;
      if (!matchesWorkModeFilter(emp, selectedWorkMode)) return false;
      return matches(emp.name, emp.email, emp.department, emp.location, workModeLabel(emp.workMode),
        emp.hasLogin ? roleLabel(emp, '') : '');
    }).sort((a, b) => {
      if (sort === 'Department') {
        const diff = (a.department || '').trim().localeCompare((b.department || '').trim());
        if (diff) return diff;
      }
      return (a.name || '').localeCompare(b.name || '') * (sort === 'Name Z–A' ? -1 : 1);
    });
  }, [safeEmployees, searchTerm, selectedDepartment, selectedAccess, selectedWorkMode, sort]);

  const openEdit = (emp) => {
    if (!canEdit || !mayManage(emp)) return;
    setSelectedEmployee(emp);
    setIsEditModalOpen(true);
  };

  const handleAssetsClick = (e, emp) => {
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    setSelectedEmployee(emp);
    setIsDrawerOpen(true);
  };

  const openGrantAccess = (emp) => {
    setSelectedEmployee(emp);
    setIsRoleModalOpen(true);
  };

  const openAccessAction = (mode, emp) => {
    setAccessAction({ mode, employee: emp });
  };

  const openBulkAssign = (emp) => {
    setBulkAssignTarget(emp);
    setIsBulkAssignOpen(true);
  };

  // Everything but "Assets" lives in the row's ⋯ menu, with the same
  // permission checks the separate buttons had. The menu returns focus to its
  // own button before running an item. Modal restores it on close.
  const rowMenuItems = (emp) => {
    const isSelf = String(emp.id) === String(user?.id);
    return [
      canAssignAssets && {
        key: 'assign',
        label: 'Assign Hardware',
        ariaLabel: `Assign hardware to ${emp.name}`,
        icon: Package,
        onSelect: () => openBulkAssign(emp),
      },
      canEdit && mayManage(emp) && {
        key: 'edit',
        label: 'Edit details',
        ariaLabel: `Edit details for ${emp.name}`,
        icon: Pencil,
        onSelect: () => openEdit(emp),
      },
      canGrantAccess && !emp.hasLogin && {
        key: 'grant',
        label: 'Grant Access',
        ariaLabel: `Grant login access to ${emp.name}`,
        icon: ShieldCheck,
        onSelect: () => openGrantAccess(emp),
      },
      // Your own is changed from your profile; a reset would sign you out
      // before you could read the new one.
      canGrantAccess && emp.hasLogin && !isSelf && mayManage(emp) && {
        key: 'reset',
        label: 'Reset Password',
        ariaLabel: `Reset password for ${emp.name}`,
        icon: KeyRound,
        onSelect: () => openAccessAction('reset', emp),
      },
      canGrantAccess && isSignInLocked(emp) && mayManage(emp) && {
        key: 'unlock',
        label: 'Unlock sign-in',
        ariaLabel: `Unlock sign-in for ${emp.name}`,
        icon: LockOpen,
        iconClassName: 'text-warning',
        // Errors are reported by the hook's toast.
        onSelect: () => { unlockSignIn(emp.id).catch(() => {}); },
      },
      canPerformAudits && !emp.deletedAt && !isSelf && {
        key: 'audit',
        label: 'Audit assets',
        ariaLabel: `Start an asset audit for ${emp.name}`,
        icon: ClipboardCheck,
        onSelect: () => setAuditTarget(emp),
      },
      canReadAudits && {
        key: 'audit-history',
        label: 'Audit history',
        ariaLabel: `Asset audit history for ${emp.name}`,
        icon: History,
        onSelect: () => navigate(`/audits?employee=${emp.id}`),
      },
      canStartOffboarding && !emp.offboarding && !emp.deletedAt && !isSelf && mayManage(emp) && {
        key: 'offboard',
        label: 'Offboard',
        ariaLabel: `Start offboarding for ${emp.name}`,
        icon: UserMinus,
        iconClassName: 'text-warning',
        onSelect: () => setOffboardTarget(emp),
      },
      canGrantAccess && emp.hasLogin && !isSelf && mayManage(emp) && {
        key: 'revoke',
        label: 'Revoke Access',
        ariaLabel: `Revoke login access for ${emp.name}`,
        icon: UserX,
        tone: 'danger',
        onSelect: () => openAccessAction('revoke', emp),
      },
    ].filter(Boolean);
  };

  const openOffboarding = (requestId) => {
    if (requestId && canReadOffboarding) navigate(`/offboarding?request=${requestId}`);
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {/* Page Header & Actions */}
      <PageHeader
        className="max-sm:[&>div:first-child]:basis-0! max-sm:[&_h1>svg]:hidden"
        icon={Users}
        title="Employee Directory"
        actions={<>
          <button type="button" disabled={loading || refreshing} aria-label="Refresh" onClick={refresh} className="p-2.5 max-sm:size-11 max-sm:grid max-sm:place-items-center rounded-lg bg-surface hover:bg-raised text-secondary border border-border transition-colors shadow-sm cursor-pointer" title="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading || refreshing ? 'animate-spin text-accent' : ''}`} />
          </button>
          {canCreate && (
            <Button variant="primary" aria-label="Add Employee" title="Add Employee" className="max-sm:size-11 max-sm:px-0!" onClick={() => setIsAddModalOpen(true)}>
              <UserPlus className="w-4 h-4" />
              <span className="hidden sm:inline">Add Employee</span>
            </Button>
          )}
        </>}
      />

      {/* Tab Switcher */}
      {canManageRoles && (
        <SegmentedControl panelId="employee-view" label="Employee views" underline value={activeTab} onChange={setActiveTab}
          options={[
            { value: 'directory', label: 'Directory', icon: Users },
            { value: 'roles', label: 'Role Management', icon: ShieldCheck },
          ]} />
      )}

      <SegmentPanel id={canManageRoles ? 'employee-view' : undefined} value={activeTab} className="space-y-6">
        {error && (
          <div role="alert" className="flex items-center justify-between gap-3 p-3 text-sm text-danger">
            {safeEmployees.length ? 'Refresh failed. Showing saved results.' : 'Could not load employees.'}
            <Button variant="secondary" size="sm" disabled={refreshing} onClick={refresh}>Retry</Button>
          </div>
        )}
        {activeTab === 'directory' && (
          <section className="@container rounded-xl border border-border bg-surface">
            <div className="flex flex-wrap items-center gap-2 p-3 @[630px]:px-5">
              <div className="relative flex-1 min-w-0 @xl:basis-full @3xl:basis-56 @3xl:min-w-56">
                <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-secondary" />
                <input type="search" aria-label="Search employees" placeholder="Find people"
                  className={`${controlClass()} pl-9! @max-xl:min-h-11 @max-xl:text-base`} value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
              </div>
              <button type="button" aria-controls="employee-filters" aria-expanded={filtersOpen}
                className={`@xl:hidden inline-flex items-center gap-1.5 px-2.5 h-11 rounded-lg border border-border text-[13px] font-medium ${filtersOpen || activeFilters || sort !== 'Name A–Z' ? 'text-accent bg-accent/5' : 'text-primary'}`}
                onClick={() => setFiltersOpen(open => !open)}>
                <SlidersHorizontal className="size-4" />Filters{activeFilters > 0 && ` (${activeFilters})`}
              </button>
              <div id="employee-filters" className={`${filtersOpen ? 'grid' : 'hidden'} grid-cols-2 w-full @xl:flex @xl:w-auto @xl:flex-wrap gap-1`}>
                <FilterSelect label="Filter by department" value={selectedDepartment} options={departmentOptions} active={!!selectedDepartment} onChange={setSelectedDepartment} />
                <FilterSelect label="Filter by access" value={selectedAccess} options={accessOptions} active={selectedAccess !== 'All access'} onChange={setSelectedAccess} />
                <FilterSelect label="Filter by work mode" value={selectedWorkMode} options={modes} active={selectedWorkMode !== 'all'} onChange={setSelectedWorkMode} />
                <FilterSelect label="Sort employees" value={sort} options={sortOptions} active={sort !== 'Name A–Z'} onChange={setSort} />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 px-3 @[630px]:px-5 pb-2 text-xs text-secondary min-h-8">
              <span role="status">{loading ? 'Loading employees…' : (!error || safeEmployees.length > 0) && `${filteredEmployees.length} of ${safeEmployees.length} employees`}</span>
              {hasFilters && <button type="button" onClick={resetFilters} className="font-medium text-accent hover:underline min-h-6 cursor-pointer">Clear filters</button>}
            </div>
            {filteredEmployees.length > 0 ? (
              <>
                <div aria-hidden="true" className={`${rowLayout} @max-[630px]:hidden py-2 bg-base/70 border-y border-border text-xs font-medium text-secondary`}>
                  <span>Employee</span><span>Department & office</span><span>Login access</span><span className="text-right">Actions</span>
                </div>
                <ul aria-label="Employees" className="divide-y divide-border @max-[630px]:border-t border-border">
                  {filteredEmployees.map(emp => {
                    const leaving = emp.offboarding && <Pill tone="warning" icon={LogOut}>Leaving {formatDate(emp.offboarding.lastWorkingDate)}</Pill>;
                    return (
                      <li key={emp.id} className={`${rowLayout} py-3 hover:bg-base/55 focus-within:bg-base/55 transition-colors wrap-anywhere text-sm`}>
                        <div className="col-span-2 @[630px]:col-span-1 min-w-0">
                          <button type="button" className="group flex items-center gap-3 text-left max-w-full rounded-lg cursor-pointer" aria-label={`View profile for ${emp.name}`} onClick={e => handleAssetsClick(e, emp)}>
                            <span className="grid place-items-center shrink-0 size-9 rounded-full bg-accent/8 text-accent text-xs font-semibold">
                              {emp.avatarUrl ? <img alt="" src={emp.avatarUrl} className="size-9 rounded-full object-cover" /> : getInitials(emp.name)}
                            </span>
                            <span className="min-w-0">
                              <span className="block font-semibold text-primary group-hover:text-accent">{emp.name}</span>
                              <span title={emp.email} className="block @[630px]:truncate text-[13px] text-secondary">{emp.email}</span>
                            </span>
                          </button>
                          {leaving && <div className="mt-1 ml-12">{canReadOffboarding ? <Link to={`/offboarding?request=${emp.offboarding.id}`}>{leaving}</Link> : leaving}</div>}
                        </div>
                        <div className="col-span-2 @[630px]:col-span-1 text-[13px] text-secondary @max-[630px]:flex @max-[630px]:flex-wrap gap-x-2">
                          <span className="block text-primary font-medium">{emp.department?.trim() || 'No department'}</span>
                          {[emp.location, workModeLabel(emp.workMode)].filter(Boolean).join(' · ')}
                        </div>
                        <div className="text-[13px] flex flex-wrap gap-1.5 items-center">
                          <span className={emp.hasLogin ? 'text-primary' : 'text-secondary'}>{emp.hasLogin ? roleLabel(emp, 'Has access') : 'No access'}</span>
                          {isSignInLocked(emp) && <Pill tone="danger" icon={Lock} title={`Locked until ${formatDateTime(emp.lockedUntil)}`}>Locked</Pill>}
                        </div>
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" onClick={e => handleAssetsClick(e, emp)} aria-label={`Assets for ${emp.name}`}
                            className="inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg min-h-9 pointer-coarse:min-h-11 px-2 text-[13px] font-medium text-accent hover:bg-accent/8 cursor-pointer">
                            <Archive className="size-4" aria-hidden="true" />Assets
                          </button>
                          <RowActionsMenu label={`More actions for ${emp.name}`} items={rowMenuItems(emp)} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : !loading && !error && <EmptyState icon={Users} title={hasFilters ? 'No matching employees' : 'No employees yet'}
              description={hasFilters ? 'Try another name or clear the filters.' : canCreate ? 'Add your first employee to get started.' : undefined} />}
          </section>
        )}

        {activeTab === 'roles' && canManageRoles && (
          <RoleManagementPanel
            employees={safeEmployees}
            onRoleChange={changeRoleInline}
          />
        )}
      </SegmentPanel>

      <EditEmployeeModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setSelectedEmployee(null);
        }}
        employee={selectedEmployee}
        departments={departments}
        onSave={updateEmployee}
        onChangeRole={changeRole}
      />

      <EmployeeAssetDrawer
        isOpen={isDrawerOpen}
        onEdit={selectedEmployee && canEdit && mayManage(selectedEmployee) ? () => {
          setIsDrawerOpen(false);
          clearDeepLink();
          openEdit(selectedEmployee);
        } : undefined}
        onClose={() => {
          setIsDrawerOpen(false);
          setSelectedEmployee(null);
          clearDeepLink();
        }}
        employee={selectedEmployee}
      />

      <RoleManagementModal
        isOpen={isRoleModalOpen}
        onClose={() => {
          setIsRoleModalOpen(false);
          setSelectedEmployee(null);
        }}
        employee={selectedEmployee}
        onChangeRole={changeRole}
        onGrantAccess={grantAccess}
        onGrantGoogleAccess={grantGoogleAccess}
      />

      <AddEmployeeModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAdd={addEmployee}
        onRestore={restoreEmployee}
        departments={departments}
      />

      <EmployeeAccessModal
        isOpen={!!accessAction}
        mode={accessAction?.mode}
        employee={accessAction?.employee}
        onClose={() => { setAccessAction(null); }}
        onResetPassword={resetPassword}
        onRevokeAccess={revokeAccess}
      />

      <StartAuditModal
        isOpen={!!auditTarget}
        onClose={() => { setAuditTarget(null); }}
        preselectedEmployee={auditTarget}
        onStarted={(audit) => { if (audit?.id) navigate(`/audits?audit=${audit.id}`); }}
        onOpenExisting={canReadAudits ? (auditId) => navigate(`/audits?audit=${auditId}`) : undefined}
      />

      <StartOffboardingModal
        isOpen={!!offboardTarget}
        onClose={() => { setOffboardTarget(null); }}
        preselectedEmployee={offboardTarget}
        onSubmit={createOffboarding}
        onCreated={(created) => {
          refresh();
          openOffboarding(created?.id);
        }}
        onOpenExisting={canReadOffboarding ? (requestId) => {
          refresh();
          openOffboarding(requestId);
        } : undefined}
      />

      <BulkAssignModal
        isOpen={isBulkAssignOpen}
        onClose={() => { setIsBulkAssignOpen(false); setBulkAssignTarget(null); }}
        employee={bulkAssignTarget}
        onSuccess={refresh}
      />
    </div>
  );
}
