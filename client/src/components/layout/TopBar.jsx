import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, Plus, Bell, Sun, Moon, LogOut, PanelLeftOpen, PanelLeftClose, ChevronDown, Key, User } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import ChangePasswordModal from './ChangePasswordModal';
import useNotifications from '../../hooks/useNotifications';
import NotificationPanel from './NotificationPanel';
import { shortcutLabel } from '../../utils/searchPalette';

const TopBar = ({ panel, showPanel, sidebarOpen, toggleSidebar }) => {
  const toggleLabel = sidebarOpen ? 'Close sidebar' : 'Open sidebar';
  const ToggleIcon = sidebarOpen ? PanelLeftClose : PanelLeftOpen;
  const navigate = useNavigate();
  const isUserMenuOpen = panel === 'account';
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const isNotificationPanelOpen = panel === 'notifications';
  const { theme, toggleTheme } = useTheme();
  const { user, logout, hasPermission } = useAuth();
  const { notifications, loading: notifLoading, hasUnread, refresh, error: notifError } = useNotifications(isNotificationPanelOpen);
  const displayName = user?.name?.trim() || user?.email || 'User';
  const userMenuButtonRef = useRef(null);

  useEffect(() => {
    if (!isUserMenuOpen) return;
    const outside = event => {
      if (!event.target.closest?.('#user-menu-container')) showPanel(null);
    };
    const escape = event => {
      if (event.key !== 'Escape') return;
      showPanel(null);
      userMenuButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [isUserMenuOpen, showPanel]);

  return (
    <header className="app-glass h-16 border-b border-border/80 sticky top-0 z-30 flex items-center justify-between gap-1 md:gap-3 px-3 sm:px-5 lg:px-7 xl:px-9">
      <Link to="/" aria-label="Thinkvibes" className="md:hidden flex items-center gap-1 h-11 min-w-11 rounded-xl">
        <img src="/logo.png" alt="" className="size-9 object-contain dark:bg-white dark:rounded-xl" />
        <span className="hidden min-[360px]:block text-primary font-bold tracking-tight">Thinkvibes</span>
      </Link>
      <div className="flex items-center gap-1 md:gap-2 lg:gap-3 min-w-0 md:flex-1 md:max-w-[42rem] ml-auto md:ml-0">
        <button type="button" aria-controls="desktop-navigation" aria-expanded={sidebarOpen}
          aria-label={toggleLabel} title={toggleLabel} onClick={toggleSidebar}
          className="hidden md:grid place-items-center size-11 shrink-0 rounded-xl text-secondary hover:bg-raised hover:text-primary transition-colors">
          <ToggleIcon className="size-5" aria-hidden="true" />
        </button>
        <button type="button" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K"
          aria-label={`Search everything (${shortcutLabel()})`} onClick={() => showPanel('search')}
          className="hidden md:flex items-center gap-2.5 px-3 h-10 max-w-lg min-w-0 flex-1 rounded-xl border border-border bg-base/80 text-sm text-secondary transition-colors hover:border-accent/50 hover:text-primary hover:bg-surface">
          <Search className="size-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">Search<span className="hidden lg:inline">{hasPermission('assets:read') && hasPermission('tickets:read') ? ' assets, tickets and more…' : ' workspace…'}</span></span>
          <kbd className="hidden lg:block ml-auto rounded-md border border-border bg-surface px-1.5 py-0.5 text-xs font-medium font-sans">{shortcutLabel()}</kbd>
        </button>
        <button
          type="button"
          className="md:hidden grid place-items-center size-11 rounded-lg text-secondary hover:text-primary hover:bg-raised/50"
          onClick={() => showPanel('search')}
          aria-haspopup="dialog"
          aria-label="Open search"
        >
          <Search className="w-5 h-5" />
        </button>

        {/* Only Users with assets:create permission can add assets */}
        {hasPermission('assets:create') && (
          <Link
            to="/inventory/new"
            className="bg-accent hover:bg-accent-hover text-on-accent size-11 shrink-0 min-[900px]:w-auto md:h-10 min-[900px]:px-4 rounded-xl font-medium shadow-sm shadow-accent/20 transition flex items-center justify-center gap-2 text-sm"
            aria-label="Add Asset" title="Add Asset"
          >
            <Plus className="size-5 min-[900px]:size-4" />
            <span className="hidden min-[900px]:inline">Add Asset</span>
          </Link>
        )}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={toggleTheme}
          className="hidden sm:grid place-items-center size-11 rounded-xl text-secondary hover:text-primary hover:bg-raised/50 transition-colors"
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        >
          {theme === 'dark' ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
        </button>

        {/* Notifications Bell */}
        <div className="relative">
          <button
            id="notification-bell"
            type="button"
            aria-haspopup="dialog"
            aria-expanded={isNotificationPanelOpen}
            aria-controls={isNotificationPanelOpen ? 'notification-panel' : undefined}
            onClick={() => {
              const newState = !isNotificationPanelOpen;
              showPanel(newState ? 'notifications' : null);
              if (newState) refresh();
            }}
            className="grid place-items-center size-11 rounded-xl text-secondary hover:text-primary hover:bg-raised/50 transition-colors relative"
            aria-label={hasUnread ? 'View notifications (new)' : 'View notifications'}
          >
            <Bell className="size-[18px]" />
            {hasUnread && (
              <span className="absolute top-2 right-2 ring-2 ring-surface w-2 h-2 rounded-full bg-accent" aria-hidden="true" />
            )}
          </button>
          <NotificationPanel
            isOpen={isNotificationPanelOpen}
            onClose={() => showPanel(null)}
            notifications={notifications}
            loading={notifLoading}
            error={notifError}
            onRetry={refresh}
          />
        </div>

        {/* User Profile Dropdown */}
        <div id="user-menu-container" className="relative sm:ml-2 sm:pl-3 sm:before:absolute sm:before:inset-y-2.5 sm:before:left-0 sm:before:w-px sm:before:bg-border">
          <button
            ref={userMenuButtonRef}
            type="button"
            onClick={() => showPanel(isUserMenuOpen ? null : 'account')}
            aria-expanded={isUserMenuOpen}
            aria-controls={isUserMenuOpen ? 'user-menu' : undefined}
            className="flex items-center gap-2 sm:gap-3 p-1 min-h-11 min-w-11 justify-center rounded-xl hover:bg-raised/50 transition-colors border border-transparent hover:border-border/60"
          >
            <div aria-hidden="true" className="flex items-center justify-center w-8 h-8 rounded-full bg-accent/10 border border-accent/20 text-accent font-semibold text-xs uppercase shrink-0 shadow-sm">
              {displayName[0]}
            </div>
            <span className="sr-only">Account menu</span>
            <span className="sr-only">{user?.email}</span>
            {/* Name and role on wider screens. */}
            <div className="hidden xl:block text-left min-w-0 max-w-40">
              <span className="block text-sm font-semibold text-primary leading-5 truncate">
                {displayName}
              </span>
              <span className="block text-xs text-secondary truncate capitalize">
                {user?.roleName || user?.role || 'Guest'}
              </span>
            </div>
            <ChevronDown className={`hidden sm:block size-4 text-secondary shrink-0 transition-transform ${isUserMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* Dropdown Menu */}
          {isUserMenuOpen && (
            <div id="user-menu" className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-9rem)] overflow-y-auto! bg-surface border border-border/80 rounded-xl shadow-xl overflow-hidden z-50 animate-fadeIn origin-top-right">
              {/* Dropdown Header (Full Email & Role) */}
              <div className="px-4 py-4 border-b border-border/60 bg-base/50">
                <p className="text-sm font-bold text-primary wrap-anywhere" title={user?.email}>
                  {user?.email || displayName}
                </p>
                <p className="text-xs text-secondary mt-1 capitalize font-medium">
                  Role: {user?.roleName || user?.role || 'Guest'}
                </p>
              </div>

              <div className="p-2 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    showPanel(null);
                    navigate('/profile');
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-secondary hover:text-primary hover:bg-raised/50 transition-colors text-left"
                >
                  <User className="w-4 h-4" />
                  View My Profile
                </button>

                <button
                  type="button"
                  onClick={() => {
                    showPanel(null);
                    setIsChangePasswordModalOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-secondary hover:text-primary hover:bg-raised/50 transition-colors text-left"
                >
                  <Key className="w-4 h-4" />
                  Change Password
                </button>

                {/* Theme switch lives here too: the header toggle is hidden on phones. */}
                <button
                  type="button"
                  onClick={toggleTheme}
                  role="switch"
                  aria-checked={theme === 'dark'}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-secondary hover:text-primary hover:bg-raised/50 transition-colors text-left"
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  <span className="flex-1">Dark mode</span>
                  <span
                    aria-hidden="true"
                    className={`relative inline-flex w-8 h-[18px] rounded-full transition-colors ${theme === 'dark' ? 'bg-accent' : 'bg-border'}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-surface shadow-sm transition-transform ${theme === 'dark' ? 'translate-x-3.5' : ''}`} />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={logout}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-error hover:text-error hover:bg-error/10 transition-colors text-left"
                >
                  <LogOut className="w-4 h-4" />
                  Log Out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Change Password Modal */}
      <ChangePasswordModal 
        isOpen={isChangePasswordModalOpen} 
        onClose={() => setIsChangePasswordModalOpen(false)} 
      />
    </header>
  );
};

export default TopBar;
