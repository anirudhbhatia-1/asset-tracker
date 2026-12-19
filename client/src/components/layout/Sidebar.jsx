import React, { useState, useEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { prefetchRoute } from '../../utils/routePrefetch';
import { MoreHorizontal, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { shortcutLabel } from '../../utils/searchPalette';
import { allNavItems } from './navigation';

// Start downloading a page's code as soon as the user points at, focuses or
// touches its link.
const prefetchHandlers = (path, hints) => {
  const prefetch = () => prefetchRoute(path);
  return {
    ...hints, onMouseEnter: prefetch, onTouchStart: prefetch,
    onFocus: event => { prefetch(); hints?.onFocus(event); },
  };
};

const mark = <img src="/logo.png" alt="" draggable={false} className="size-8 shrink-0 object-contain dark:bg-white dark:rounded-xl dark:p-1" />;

function DesktopPanel({ items, isOpen, onToggle, onSearch }) {
  const [tip, setTip] = useState(null);
  const toggleLabel = isOpen ? 'Close sidebar' : 'Open sidebar';
  const searchLabel = `Search everything (${shortcutLabel()})`;
  const dismiss = () => setTip(null);

  // Keep hints outside the scrolling links so they can extend past the rail.
  useEffect(() => {
    if (!tip) return;
    function escape(event) { if (event.key === 'Escape') setTip(null); }
    window.addEventListener('keydown', escape);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('resize', dismiss);
    };
  }, [tip]);

  const hint = (label, action) => {
    const show = event => {
      if (event.pointerType === 'touch') return;
      const { top, height } = event.currentTarget.getBoundingClientRect();
      setTip({ label, y: top + height / 2 });
    };
    return {
      onPointerEnter: show, onPointerLeave: dismiss, onFocus: show, onBlur: dismiss,
      onClick: () => { dismiss(); action?.(); },
    };
  };

  const search = (
    <button type="button" aria-label={searchLabel} aria-keyshortcuts="Control+K Meta+K" aria-haspopup="dialog"
      {...hint(searchLabel, onSearch)}
      className="grid size-10 shrink-0 place-items-center rounded-full text-secondary transition-colors hover:bg-primary/7 hover:text-primary">
      <Search className="size-[18px]" aria-hidden="true" />
    </button>
  );

  const entry = item => (
    <NavLink key={item.path} to={item.path} end={item.path === '/'} aria-label={item.name}
      {...prefetchHandlers(item.path, isOpen ? undefined : hint(item.name))}
      className={({ isActive }) =>
        `flex items-center shrink-0 rounded-full overflow-hidden transition-colors h-11 text-sm focus-visible:-outline-offset-2
          ${isActive ? 'font-semibold text-accent bg-accent/10' : 'text-secondary hover:text-primary hover:bg-primary/5'}`
      }>
      <span className="grid place-items-center size-11 shrink-0"><item.icon className="size-5" aria-hidden="true" /></span>
      <span className={`whitespace-nowrap transition-opacity duration-150 ${isOpen ? 'opacity-100 delay-75' : 'opacity-0'}`}>{item.name}</span>
    </NavLink>
  );

  const settings = items.find(item => item.path === '/settings');
  return (
    <div className="hidden md:flex flex-col w-full h-full">
      <div className="flex items-center h-[4.5rem] px-3 shrink-0 overflow-hidden border-b border-border/70">
        {isOpen && (
          <>
            <Link to="/" aria-label="Thinkvibes" {...prefetchHandlers('/')}
              className="flex flex-1 min-w-0 items-center h-11 gap-2 px-1 rounded-xl font-bold text-lg tracking-tight text-primary hover:text-accent">
              {mark}<span className="truncate">Thinkvibes</span>
            </Link>
            {search}
          </>
        )}
        <button type="button" aria-controls="desktop-navigation" aria-expanded={isOpen} aria-label={toggleLabel}
          {...hint(toggleLabel, onToggle)}
          className="group relative grid place-items-center shrink-0 size-10 rounded-full text-secondary hover:bg-primary/7 hover:text-primary transition-colors">
          {isOpen ? <PanelLeftClose className="size-[18px]" aria-hidden="true" /> : (
            <>
              <span className="transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0">{mark}</span>
              <PanelLeftOpen className="absolute size-5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
            </>
          )}
        </button>
      </div>
      <nav id="desktop-navigation" aria-label="Main" className="min-h-0 flex-1 flex flex-col px-2.5 py-3 gap-2">
        <div className="flex flex-col gap-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-none" onScroll={dismiss}>
          {items.filter(item => item !== settings).map(item => (
            <React.Fragment key={item.path}>
              {entry(item)}
              {!isOpen && item.path === '/' && <div className="flex justify-center">{search}</div>}
            </React.Fragment>
          ))}
        </div>
        {settings && <div className="mt-auto shrink-0 pt-2 border-t border-border">{entry(settings)}</div>}
      </nav>
      {tip && (
        <span aria-hidden="true" role="tooltip" className="absolute left-full ml-2 -translate-y-1/2 bg-primary text-surface text-xs font-medium py-2 px-3 rounded-full shadow-md whitespace-nowrap pointer-events-none animate-fadeIn"
          style={{ top: tip.y }}>{tip.label}</span>
      )}
    </div>
  );
}

const Sidebar = ({ isOpen, onToggle, onSearch, moreOpen, showPanel }) => {
  const { hasPermission } = useAuth();

  const visibleNavItems = allNavItems.filter(item => {
    if (item.permissionKeys) return item.permissionKeys.some(hasPermission);
    if (!item.permissionKey) return true;
    return hasPermission(item.permissionKey);
  });

  // The mobile tab bar fits 5 tabs; beyond that show 4 plus a "More" menu.
  const hasOverflow = visibleNavItems.length > 5;
  // Keep the field tools within thumb reach without changing desktop order.
  const mobileOrder = ['/', '/inventory', '/tickets', '/scanner', '/employees', '/audits', '/onboarding', '/offboarding', '/settings'];
  const ranked = [...visibleNavItems].sort((a, b) => mobileOrder.indexOf(a.path) - mobileOrder.indexOf(b.path));
  const mobileNavItems = ranked.slice(0, hasOverflow ? 4 : 5);
  const overflowItems = hasOverflow ? ranked.slice(4) : [];
  const shortNames = { Dashboard: 'Home', Employees: 'People', Scanner: 'Scan', Onboarding: 'Joiners', Offboarding: 'Exits' };

  const location = useLocation();
  const trigger = useRef(null);
  const moreRef = useRef(null);
  const moreActive = overflowItems.some(item => location.pathname.startsWith(item.path));

  // Close the "More" menu on Escape or a click/tap outside it.
  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') { showPanel(null); trigger.current?.focus(); }
    };
    const onPointerDown = (e) => {
      if (moreRef.current && !moreRef.current.contains(e.target)) showPanel(null);
    };
    const wide = window.matchMedia('(min-width: 48rem)');
    const close = () => showPanel(null);
    wide.addEventListener('change', close);
    document.addEventListener('focusin', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      wide.removeEventListener('change', close);
      document.removeEventListener('focusin', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [moreOpen, showPanel]);

  return (
      <aside
        aria-label="Main navigation"
        className={`app-glass fixed z-40 flex select-none transition-[width] duration-200 ease-out
          bottom-0 left-0 right-0 w-full flex-row items-stretch
          h-[calc(4rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] border-t border-border
          md:top-0 md:bottom-auto md:right-auto md:h-dvh md:w-(--sidebar-size)
          md:flex-col md:border-t-0 md:border-r md:border-border/80 md:pb-0`}
      >

        <DesktopPanel items={visibleNavItems} isOpen={isOpen} onToggle={onToggle} onSearch={onSearch} />
        <nav aria-label="Main" className="flex md:hidden px-1 w-full items-center justify-around">
          {mobileNavItems.map(item => (
            <NavLink key={item.path} to={item.path} end={item.path === '/'}
              aria-label={shortNames[item.name] ? `${shortNames[item.name]} · ${item.name}` : item.name}
              {...prefetchHandlers(item.path)}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 min-w-0 w-full px-0.5 py-1 rounded-xl text-[11px] transition active:scale-[0.97]
                 ${isActive ? 'text-accent font-semibold' : 'text-secondary hover:text-primary'}`
              }>
              {({ isActive }) => (
                <>
                  <span className={`grid place-items-center w-11 h-7 rounded-full ${isActive ? 'bg-accent/12' : ''}`}>
                    <item.icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="truncate w-full text-center">{shortNames[item.name] || item.name}</span>
                </>
              )}
            </NavLink>
          ))}

          {/* Mobile-only "More" tab listing the nav items that don't fit */}
          {hasOverflow && (
            <div ref={moreRef} className="relative min-w-0 w-full">
              <button
                type="button"
                ref={trigger}
                onClick={() => showPanel(moreOpen ? null : 'more')}
                aria-expanded={moreOpen}
                aria-controls={moreOpen ? 'mobile-more-menu' : undefined}
                className={`flex flex-col items-center gap-1 w-full px-0.5 py-1 rounded-lg text-[11px] transition duration-150 active:scale-[0.97] cursor-pointer ${
                  moreActive || moreOpen ? 'text-accent font-semibold' : 'text-secondary hover:text-primary'
                }`}
              >
                <MoreHorizontal className={`w-11 h-7 px-2.5 rounded-full shrink-0 ${moreActive || moreOpen ? 'text-accent bg-accent/12' : 'text-secondary'}`} />
                <span className="truncate w-full text-center">More</span>
              </button>
              {moreOpen && (
                <div
                  id="mobile-more-menu"
                  className="absolute bottom-full right-1 mb-3 w-56 max-h-[calc(100dvh-9rem)] overflow-y-auto rounded-2xl border border-border bg-surface shadow-xl p-2 animate-popIn"
                >
                  {overflowItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.path} to={item.path}
                        onClick={() => showPanel(null)}
                        {...prefetchHandlers(item.path)}
                        className={({ isActive }) =>
                          `flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition-colors ${
                            isActive ? 'text-accent font-semibold bg-accent/10' : 'text-primary hover:bg-raised/70 active:bg-raised'
                          }`
                        }
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.name}</span>
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </nav>
      </aside>
  );
};

export default Sidebar;
