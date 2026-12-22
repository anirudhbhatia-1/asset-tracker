import React from 'react';
import { Routes, Route, NavLink, Navigate } from 'react-router-dom';
import { Settings as SettingsIcon, Tags, MapPin, ShieldCheck, History } from 'lucide-react';
import CategoriesTab from '../components/categories/CategoriesTab';
import LocationsTab from '../components/settings/LocationsTab';
import RolesTab from '../components/settings/RolesTab';
import AuditLogTab from '../components/settings/AuditLogTab';
import { useAuth } from '../context/AuthContext';
import ProtectedRoute from '../components/layout/ProtectedRoute';
import PageHeader from '../components/ui/PageHeader';

const Settings = () => {
  const { hasPermission } = useAuth();

  // Google Workspace directory sync is not implemented yet, so it has no tab
  // here; add it back once there is a real configuration screen.
  const tabs = [
    { name: 'Roles & Permissions', path: '/settings/roles', icon: ShieldCheck, permissionKey: 'roles:read' },
    { name: 'Categories', path: '/settings/categories', icon: Tags, permissionKey: 'categories:read' },
    { name: 'Locations', path: '/settings/locations', icon: MapPin, permissionKey: 'locations:read' },
    { name: 'Access history', path: '/settings/audit', icon: History, permissionKey: 'audit:read' },
  ];

  const visibleTabs = tabs.filter(tab => hasPermission(tab.permissionKey));

  // Unknown or bare /settings paths land on the tab that gave this user
  // access to Settings (everyone can read categories, so "first visible tab"
  // would send someone who may only see Access history to Categories).
  const preferredTab = [
    ['roles:read', '/settings/roles'],
    ['categories:manage', '/settings/categories'],
    ['locations:manage', '/settings/locations'],
    ['audit:read', '/settings/audit'],
  ].find(([key, path]) => hasPermission(key) && visibleTabs.some(tab => tab.path === path));
  const defaultSettingsPath = preferredTab?.[1] || visibleTabs[0]?.path || '/';

  return (
    <div className="space-y-4 max-w-6xl mx-auto pb-10">
      <PageHeader
        icon={SettingsIcon}
        title="System Settings"
      />
      <nav className="grid grid-cols-2 sm:flex sm:flex-wrap gap-x-2 sm:gap-x-6 border-b border-border" aria-label="Settings sections">
        {visibleTabs.map(({ icon: Icon, name, path }) => (
          <NavLink key={path} to={path} aria-label={name}
            className={({ isActive }) =>
              `flex items-center justify-center gap-1.5 min-h-11 border-b-2 font-medium text-[13px] transition-colors
               ${isActive ? 'text-accent border-accent' : 'border-transparent text-secondary hover:text-primary hover:border-border'}`}>
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{name}</span>
            <span className="sm:hidden">{path === '/settings/roles' ? 'Roles' : name}</span>
          </NavLink>
        ))}
      </nav>

      {/* Tab Content */}
      <div className="min-w-0">
        <Routes>
          <Route element={<ProtectedRoute requiredPermission="roles:read" />}>
            <Route path="roles" element={<RolesTab />} />
          </Route>
          <Route element={<ProtectedRoute requiredPermission="categories:read" />}>
            <Route path="categories" element={<CategoriesTab />} />
          </Route>
          <Route element={<ProtectedRoute requiredPermission="locations:read" />}>
            <Route path="locations" element={<LocationsTab />} />
          </Route>
          <Route element={<ProtectedRoute requiredPermission="audit:read" />}>
            <Route path="audit" element={<AuditLogTab />} />
          </Route>
          <Route path="*" element={<Navigate to={defaultSettingsPath} replace />} />
        </Routes>
      </div>
    </div>
  );
};

export default Settings;
