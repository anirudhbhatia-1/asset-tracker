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

  const visibleTabs = tabs.filter(tab => {
    if (!tab.permissionKey) return true;
    return hasPermission(tab.permissionKey);
  });

  // Unknown or bare /settings paths land on the tab that gave this user
  // access to Settings (everyone can read categories, so "first visible tab"
  // would send someone who may only see Access history to Categories).
  const preferredTab = [
    ['roles:read', '/settings/roles'],
    ['categories:manage', '/settings/categories'],
    ['locations:manage', '/settings/locations'],
    ['audit:read', '/settings/audit'],
  ].find(([key]) => hasPermission(key));
  const defaultSettingsPath = preferredTab?.[1] || visibleTabs[0]?.path || '/';

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <PageHeader
        icon={SettingsIcon}
        title="System Settings"
        subtitle="Choose a section to review or update your workspace."
      />
      <nav className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1 p-1 bg-surface border border-border rounded-2xl shadow-xs" aria-label="Settings sections">
        {visibleTabs.map(({ icon: Icon, name, path }) => (
          <NavLink key={path} to={path} aria-label={name}
            className={({ isActive }) =>
              `flex items-center justify-center gap-2 px-2 sm:px-4 min-h-11 rounded-xl font-medium text-sm transition-colors
               ${isActive ? 'bg-accent text-on-accent' : 'text-secondary hover:text-primary hover:bg-raised'}`}>
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="text-center">{name}</span>
          </NavLink>
        ))}
      </nav>

      {/* Tab Content */}
      <div className="mt-6">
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
