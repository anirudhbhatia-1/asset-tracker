import React, { useCallback, useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import OfflineBanner from './OfflineBanner';
import usePaletteShortcut from '../../hooks/usePaletteShortcut';
import CommandPalette from '../search/CommandPalette';
import RouteErrorBoundary from '../ErrorBoundary';

// Keep separate desktop and tablet choices so rotating a tablet or returning
// from a narrow window doesn't overwrite the desktop layout.
const WIDE_QUERY = '(min-width: 1280px)';
function sidebarPreference(wide) {
  try {
    const value = localStorage.getItem(wide ? 'sidebar.desktop' : 'sidebar.tablet');
    if (value !== null) return value === 'open';
  } catch { /* Storage may be disabled. */ }
  return wide;
}

const MainLayout = () => {
  // Only one navigation overlay can be open. Changing history entries also
  // closes it, so Back cannot revive an old menu over the destination.
  const { key } = useLocation();
  const [panel, setPanel] = useState(null);
  if (panel && panel.key !== key) setPanel(null);
  const showPanel = useCallback(name => setPanel(name ? { key, name } : null), [key]);
  const isPaletteOpen = panel?.name === 'search';
  const openSearch = () => showPanel('search');
  const closeSearch = () => showPanel(null);
  usePaletteShortcut({ isOpen: isPaletteOpen, onOpen: openSearch, onClose: closeSearch });

  const [isSidebarOpen, setIsSidebarOpen] = useState(() => sidebarPreference(window.matchMedia(WIDE_QUERY).matches));
  useEffect(() => {
    const media = window.matchMedia(WIDE_QUERY);
    const handleChange = (event) => setIsSidebarOpen(sidebarPreference(event.matches));
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  const toggleSidebar = () => {
    const wide = window.matchMedia(WIDE_QUERY).matches;
    try {
      localStorage.setItem(wide ? 'sidebar.desktop' : 'sidebar.tablet', isSidebarOpen ? 'closed' : 'open');
    } catch { /* The in-memory toggle still works. */ }
    setIsSidebarOpen(!isSidebarOpen);
  };

  return (
    <div className="app-shell min-h-dvh text-primary flex" style={{ '--sidebar-size': isSidebarOpen ? '15.5rem' : '4.5rem' }}>
      {/* First stop for keyboard users: jump past the sidebar and top bar. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-on-accent focus:shadow-lg"
      >
        Skip to Main Content
      </a>
      <Sidebar isOpen={isSidebarOpen}
        moreOpen={panel?.name === 'more'} showPanel={showPanel} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 transition-[margin-left] duration-200 ease-out pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 md:ml-(--sidebar-size)">
        <OfflineBanner />
        <TopBar sidebarOpen={isSidebarOpen} toggleSidebar={toggleSidebar} panel={panel?.name} showPanel={showPanel} />
        {/* overflow-x-clip (not overflow-auto) so position: sticky children stick to the window scroll */}
        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 p-4 sm:p-6 lg:px-8 xl:px-10 lg:py-7 overflow-x-clip scroll-mt-20 focus:outline-none">
          {/* A page that fails to render shows a friendly error here; the
              sidebar and top bar keep working. */}
          <RouteErrorBoundary>
            <Outlet />
          </RouteErrorBoundary>
        </main>
      </div>
      {isPaletteOpen && <CommandPalette onClose={closeSearch} />}
    </div>
  );
};

export default MainLayout;
