import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { prefetchRoute } from '../../utils/routePrefetch';
import { ChevronDown, MoreHorizontal } from 'lucide-react';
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

function SidebarGroup({ label, compact, showHeading, userId, children, current }) {
  const storageKey = userId == null ? null : `sidebar.${userId}.${label}`;
  const [folded, setFolded] = useState(() => {
    try {
      return !!storageKey && localStorage.getItem(storageKey) === 'folded';
    } catch { return false; }
  });
  const canFold = !compact && showHeading && (children.length > 1 || !current);
  const collapsed = canFold && folded;
  const toggle = () => {
    setFolded(!folded);
    if (!storageKey) return;
    try {
      if (folded) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, 'folded');
    } catch { /* The in-memory preference still works. */ }
  };

  return (
    <div role="group" aria-label={label}
      className={compact ? 'border-t border-border py-2 first:border-0 first:pt-0' : 'mb-3 last:mb-0'}>
      {!compact && showHeading && !canFold && (
        <div className="flex items-center h-9 px-3 text-xs font-semibold text-secondary">{label}</div>
      )}
      {canFold && (
        <button type="button" onClick={toggle} aria-expanded={!collapsed} aria-controls={`nav-${label}`}
          className="flex items-center justify-between w-full h-9 px-3 text-xs font-semibold text-secondary rounded-lg transition-colors hover:text-primary hover:bg-primary/5 focus-visible:-outline-offset-2">
          {label}
          <ChevronDown aria-hidden="true" className={`size-3.5 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
        </button>
      )}
      <div id={`nav-${label}`} className="flex flex-col gap-0.5">
        {collapsed ? current : children}
      </div>
    </div>
  );
}

function DesktopPanel({ items, isOpen, activePath, userId }) {
  const [tip, setTip] = useState(null);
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

  const hint = label => {
    const show = event => {
      if (event.pointerType === 'touch') return;
      const { top, height } = event.currentTarget.getBoundingClientRect();
      setTip({ label, y: top + height / 2 });
    };
    return {
      onPointerEnter: show, onPointerLeave: dismiss, onFocus: show, onBlur: dismiss,
      onClick: dismiss,
    };
  };

  const entry = item => (
    <Link key={item.path} to={item.path} aria-current={activePath === item.path ? 'page' : undefined} aria-label={item.name}
      {...prefetchHandlers(item.path, isOpen ? undefined : hint(item.name))}
      className={`relative flex items-center shrink-0 rounded-[10px] overflow-hidden transition-colors h-10 text-sm focus-visible:-outline-offset-2
          ${activePath === item.path ? 'font-semibold text-accent bg-accent/10 before:absolute before:left-0 before:h-5 before:w-[3px] before:rounded-r-full before:bg-accent' : 'font-medium text-secondary hover:text-primary hover:bg-primary/5'}`
      }>
      <span className="grid place-items-center w-12 shrink-0"><item.icon className="size-[19px]" aria-hidden="true" /></span>
      <span className={`whitespace-nowrap transition-opacity duration-150 ${isOpen ? 'opacity-100 motion-safe:delay-75' : 'opacity-0'}`}>{item.name}</span>
    </Link>
  );

  const settings = items.find(item => item.path === '/settings');
  const grouped = {};
  for (const item of items) {
    if (item.group) (grouped[item.group] ??= []).push(item);
  }
  const groups = Object.entries(grouped);
  return (
    <div className="hidden md:flex flex-col w-full h-full">
      <div className="flex items-center h-16 px-3 shrink-0 overflow-hidden border-b border-border/80">
        <Link to="/" aria-label="Thinkvibes" {...prefetchHandlers('/')}
          className="flex items-center h-12 px-2 gap-3 rounded-xl text-primary hover:text-accent transition-colors">
          {mark}
          {isOpen && (
            <span className="whitespace-nowrap">
              <span className="block text-lg font-bold tracking-tight leading-6">Thinkvibes</span>
              <span className="block text-xs text-secondary font-medium">Asset Management</span>
            </span>
          )}
        </Link>
      </div>
      <nav id="desktop-navigation" aria-label="Main" className="min-h-0 flex-1 flex flex-col px-3 py-3 gap-2">
        <div className="min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-width:thin]" onScroll={dismiss}>
          {groups.map(([label, links]) => {
            const current = links.find(item => item.path === activePath);
            return (
              <SidebarGroup key={label} label={label} userId={userId} compact={!isOpen}
                showHeading={groups.length > 1} current={current && entry(current)}>
                {links.map(entry)}
              </SidebarGroup>
            );
          })}
        </div>
        {settings && <div className="mt-auto shrink-0 pt-2 border-t border-border">{entry(settings)}</div>}
      </nav>
      {!isOpen && tip && (
        <span aria-hidden="true" role="tooltip" className="absolute left-full ml-2 -translate-y-1/2 bg-primary text-surface text-xs font-medium py-2 px-3 rounded-full shadow-md whitespace-nowrap pointer-events-none animate-fadeIn"
          style={{ top: tip.y }}>{tip.label}</span>
      )}
    </div>
  );
}

const Sidebar = ({ isOpen, moreOpen, showPanel }) => {
  const { hasPermission, user } = useAuth();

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

  const { pathname } = useLocation();
  // Asset links from QR codes and inventory both open the same detail page.
  const activePath = pathname.startsWith('/assets/') ? '/inventory' : '/' + pathname.split('/')[1];
  const trigger = useRef(null);
  const moreRef = useRef(null);
  const moreActive = overflowItems.some(item => item.path === activePath);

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

        <DesktopPanel key={user?.id} userId={user?.id} items={visibleNavItems} isOpen={isOpen} activePath={activePath} />
        <nav aria-label="Main" className="flex md:hidden px-1 w-full items-center justify-around">
          {mobileNavItems.map(item => (
            <Link key={item.path} to={item.path} aria-current={activePath === item.path ? 'page' : undefined}
              aria-label={shortNames[item.name] ? `${shortNames[item.name]} · ${item.name}` : item.name}
              {...prefetchHandlers(item.path)}
              className={`flex flex-col items-center gap-1 min-w-0 w-full px-0.5 py-1 rounded-xl text-[11px] transition active:scale-[0.97]
                 ${activePath === item.path ? 'text-accent font-semibold' : 'text-secondary hover:text-primary'}`
              }>
              <span className={`grid place-items-center w-11 h-7 rounded-full ${activePath === item.path ? 'bg-accent/12' : ''}`}>
                <item.icon className="size-5" aria-hidden="true" />
              </span>
              <span className="truncate w-full text-center">{shortNames[item.name] || item.name}</span>
            </Link>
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
                      <Link
                        aria-current={activePath === item.path ? 'page' : undefined}
                        key={item.path} to={item.path}
                        onClick={() => showPanel(null)}
                        {...prefetchHandlers(item.path)}
                        className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition-colors ${
                            activePath === item.path ? 'text-accent font-semibold bg-accent/10' : 'text-primary hover:bg-raised/70 active:bg-raised'
                          }`
                        }
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.name}</span>
                      </Link>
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
