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
  { name: 'Dashboard', path: '/', icon: LayoutDashboard, permissionKey: null },
  { name: 'Inventory', path: '/inventory', icon: Package, permissionKey: 'assets:read' },
  { name: 'Tickets', path: '/tickets', icon: Ticket, permissionKey: 'tickets:read' },
  { name: 'Onboarding', path: '/onboarding', icon: UserPlus, permissionKey: 'onboarding:read' },
  { name: 'Offboarding', path: '/offboarding', icon: UserMinus, permissionKey: 'offboarding:read' },
  { name: 'Audits', path: '/audits', icon: ClipboardCheck, permissionKey: 'asset_audits:read' },
  { name: 'Scanner', path: '/scanner', icon: QrCode, permissionKey: 'scanner:read' },
  { name: 'Employees', path: '/employees', icon: Users, permissionKey: 'employees:read' },
  // Everyone can read categories/locations (form dropdowns need them), so
  // Settings only appears for people who can manage something there.
  { name: 'Settings', path: '/settings', icon: Settings, permissionKeys: ['roles:read', 'categories:manage', 'locations:manage', 'audit:read'] },
];

export function sectionName(pathname) {
  if (pathname === '/profile') return 'My profile';
  if (pathname === '/inventory/new') return 'Add asset';
  if (pathname.startsWith('/assets/')) return 'Inventory';
  const section = '/' + pathname.split('/')[1];
  return allNavItems.find(item => item.path === section)?.name || 'Asset Management';
}
