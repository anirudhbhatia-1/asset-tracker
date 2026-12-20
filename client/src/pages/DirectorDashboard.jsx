import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck, Users, Package, Ticket, LayoutDashboard, Layers } from 'lucide-react';
import Dashboard from './Dashboard';
import ExecutiveOverview from '../components/dashboard/ExecutiveOverview';
import HrDashboard from './HrDashboard';
import EmployeeDashboard from './EmployeeDashboard';
import AttentionPanel from '../components/dashboard/AttentionPanel';
import SegmentedControl, { SegmentPanel } from '../components/ui/SegmentedControl';
import { DashboardRefresh } from '../components/dashboard/DashboardTools';
import { withSearchParam } from '../utils/searchParams';

const TABS = [
  { value: 'executive', label: 'Overview', icon: Layers },
  { value: 'admin', label: 'IT admin', icon: Package },
  { value: 'hr', label: 'HR', icon: Users },
  { value: 'employee', label: 'My workspace', icon: Ticket },
];
const DEFAULT_TAB = 'executive';

export default function DirectorDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab = TABS.some((t) => t.value === requestedTab) ? requestedTab : DEFAULT_TAB;
  // Default tab keeps a clean URL; switching replaces the entry so Back
  // leaves the dashboard instead of stepping through tabs.
  const setActiveTab = (tab) => {
    setSearchParams((prev) => withSearchParam(prev, 'tab', tab === DEFAULT_TAB ? '' : tab), { replace: true });
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-7xl mx-auto pb-10 animate-fadeIn">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="flex items-center gap-2.5 text-2xl sm:text-[1.75rem] font-bold tracking-tight">
          <LayoutDashboard className="hidden sm:block size-6 text-accent" aria-hidden="true" /> Dashboard
        </h1>
        <div className="flex items-center gap-2">
          <Link to="/settings/roles" aria-label="Manage roles" title="Manage roles"
            className="inline-flex items-center gap-2 px-3 min-h-11 sm:min-h-8 text-secondary hover:text-primary hover:bg-raised text-xs font-medium rounded-lg transition-colors">
            <ShieldCheck className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Manage roles</span>
          </Link>
          <DashboardRefresh />
        </div>
      </div>
      <div className="flex min-w-0">
        <SegmentedControl
          panelId="dashboard-view"
          className="max-lg:grid! max-lg:grid-cols-2 max-lg:w-full max-sm:[&_button]:px-1! max-sm:[&_button]:text-xs!"
          label="Director view modes"
          value={activeTab}
          onChange={setActiveTab}
          options={TABS}
        />
      </div>

      {/* Tab Content — embedded dashboards hide their own title so this page has one header */}
      <SegmentPanel id="dashboard-view" value={activeTab} className="space-y-4">
        <AttentionPanel compact={activeTab !== 'executive'} />
        {activeTab === 'executive' && <ExecutiveOverview />}
        {activeTab === 'admin' && <Dashboard embedded />}
        {activeTab === 'hr' && <HrDashboard embedded />}
        {activeTab === 'employee' && <EmployeeDashboard embedded />}
      </SegmentPanel>
    </div>
  );
}
