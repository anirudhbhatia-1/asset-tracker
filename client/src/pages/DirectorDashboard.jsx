import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck, Users, Package, Ticket, ChevronRight, Layers } from 'lucide-react';
import Dashboard from './Dashboard';
import ExecutiveOverview from '../components/dashboard/ExecutiveOverview';
import HrDashboard from './HrDashboard';
import EmployeeDashboard from './EmployeeDashboard';
import AttentionPanel from '../components/dashboard/AttentionPanel';
import SegmentedControl, { SegmentPanel } from '../components/ui/SegmentedControl';
import PageHeader from '../components/ui/PageHeader';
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
    <div className="space-y-6 max-w-7xl mx-auto pb-10 animate-fadeIn">
      {/* Header Banner */}
      <PageHeader
        className="pt-1"
        icon={ShieldCheck}
        title="Dashboard"
        actions={(
          <Link
            to="/settings/roles"
            className="inline-flex items-center gap-2 px-3 py-2 border border-border bg-surface hover:bg-raised text-primary text-sm font-medium rounded-xl transition shadow-xs"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Manage roles</span>
            <ChevronRight className="w-4 h-4" />
          </Link>
        )}
      />

      {/* Mode View Switcher Tabs (selected view is kept in the URL as ?tab=) */}
      <div className="flex min-w-0">
        <SegmentedControl
          panelId="dashboard-view"
          className="max-sm:grid! max-sm:grid-cols-2 max-sm:w-full"
          label="Director view modes"
          value={activeTab}
          onChange={setActiveTab}
          options={TABS}
        />
      </div>

      {/* Tab Content — embedded dashboards hide their own title so this page has one header */}
      <SegmentPanel id="dashboard-view" value={activeTab} className="space-y-5">
        <AttentionPanel compact={activeTab !== 'executive'} />
        {activeTab === 'executive' && <ExecutiveOverview />}
        {activeTab === 'admin' && <Dashboard embedded />}
        {activeTab === 'hr' && <HrDashboard embedded />}
        {activeTab === 'employee' && <EmployeeDashboard embedded />}
      </SegmentPanel>
    </div>
  );
}
