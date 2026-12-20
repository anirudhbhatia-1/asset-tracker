import {
  LayoutDashboard,
  Package,
  QrCode,
  Users,
  Settings,
  Ticket,
  UserPlus,
  UserMinus,
  ClipboardCheck
} from 'lucide-react';

export const allNavItems = [
  { name: 'Dashboard', path: '/', group: 'Workspace', icon: LayoutDashboard, permissionKey: null },
  { name: 'Tickets', path: '/tickets', group: 'Workspace', icon: Ticket, permissionKey: 'tickets:read' },
  { name: 'Inventory', path: '/inventory', group: 'Assets', icon: Package, permissionKey: 'assets:read' },
  { name: 'Audits', path: '/audits', group: 'Assets', icon: ClipboardCheck, permissionKey: 'asset_audits:read' },
  { name: 'Scanner', path: '/scanner', group: 'Assets', icon: QrCode, permissionKey: 'scanner:read' },
  { name: 'Employees', path: '/employees', group: 'People', icon: Users, permissionKey: 'employees:read' },
  { name: 'Onboarding', path: '/onboarding', group: 'People', icon: UserPlus, permissionKey: 'onboarding:read' },
  { name: 'Offboarding', path: '/offboarding', group: 'People', icon: UserMinus, permissionKey: 'offboarding:read' },
  // Everyone can read categories/locations (form dropdowns need them), so
  // Settings only appears for people who can manage something there.
  { name: 'Settings', path: '/settings', icon: Settings, permissionKeys: ['roles:read', 'categories:manage', 'locations:manage', 'audit:read'] },
];
