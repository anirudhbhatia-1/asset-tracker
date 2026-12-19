import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, Plus, Bell, Sun, Moon, LogOut, ChevronRight, ChevronDown, Key, User } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import ChangePasswordModal from './ChangePasswordModal';
import useNotifications from '../../hooks/useNotifications';
import NotificationPanel from './NotificationPanel';
import { sectionName } from './navigation';

const TopBar = ({ panel, showPanel }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const isUserMenuOpen = panel === 'account';
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const isNotificationPanelOpen = panel === 'notifications';
  const { theme, toggleTheme } = useTheme();
  const { user, logout, hasPermission } = useAuth();
  const { notifications, loading: notifLoading, hasUnread, refresh, error: notifError } = useNotifications(isNotificationPanelOpen);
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
    <header className="app-glass h-[4.5rem] border-b border-border/80 sticky top-0 z-30 flex items-center justify-between px-4 sm:px-8 shadow-[0_1px_0_rgba(20,33,58,0.02)]">
        <>
          <Link to="/" aria-label="Thinkvibes" className="md:hidden grid place-items-center size-11 rounded-xl dark:bg-white">
            <img src="/logo.png" alt="" className="size-8 object-contain" />
          </Link>
          <div className="hidden md:flex items-center gap-2 min-w-0 text-sm text-secondary">
            <span className="hidden lg:inline whitespace-nowrap">Asset Management</span>
            <ChevronRight className="hidden lg:block size-4 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-primary truncate">{sectionName(location.pathname)}</span>
          </div>

          {/* Quick Actions & User Profile */}
          <div className="flex items-center gap-1 sm:gap-4 shrink-0 ml-2">
            
            <button
              type="button"
              className="md:hidden p-2.5 rounded-lg text-secondary hover:text-primary hover:bg-raised/50"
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
                className="bg-accent hover:bg-accent-hover text-on-accent p-2.5 md:px-4 md:py-2 rounded-xl font-medium shadow-sm shadow-accent/20 transition flex items-center justify-center gap-2 text-sm"
                aria-label="Add Asset"
              >
                <Plus className="w-5 h-5 md:w-4 md:h-4" />
                <span className="hidden md:inline">Add Asset</span>
              </Link>
            )}

            {hasPermission('assets:create') && (
              <div className="hidden sm:block h-6 w-[1px] bg-raised mx-1" />
            )}

            <button 
              type="button"
              onClick={toggleTheme}
              className="hidden sm:flex p-2 rounded-lg text-secondary hover:text-primary hover:bg-raised/50 transition-colors"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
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
                className="flex p-3 sm:p-2 rounded-lg text-secondary hover:text-primary hover:bg-raised/50 transition-colors relative"
                aria-label={hasUnread ? 'View notifications (new)' : 'View notifications'}
              >
                <Bell className="w-4 h-4" />
                {hasUnread && (
                  <span className="absolute top-2 right-2 sm:top-1.5 sm:right-1.5 w-2 h-2 rounded-full bg-accent animate-pulse" aria-hidden="true" />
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
            <div id="user-menu-container" className="relative ml-1 sm:ml-2">
              <button 
                ref={userMenuButtonRef}
                type="button"
                onClick={() => showPanel(isUserMenuOpen ? null : 'account')}
                aria-haspopup="menu"
                aria-expanded={isUserMenuOpen}
                aria-controls={isUserMenuOpen ? 'user-menu' : undefined}
                aria-label={`${user?.email || 'User'} ${user?.roleName || user?.role || 'Guest'} · Account menu`}
                className="flex items-center gap-2 sm:gap-3 p-1.5 min-h-[44px] sm:min-h-0 rounded-xl hover:bg-raised/50 transition-colors border border-transparent hover:border-border/60"
              >
                <div aria-hidden="true" className="flex items-center justify-center w-8 h-8 rounded-full bg-accent/10 border border-accent/20 text-accent font-semibold text-xs uppercase shrink-0 shadow-sm">
                  {user?.email?.[0] || 'U'}
                </div>
                {/* Email and role on wider screens. */}
                <div className="hidden xl:block text-left min-w-0 max-w-48">
                  <span className="block text-xs font-semibold text-primary leading-none truncate">
                    {user?.email || 'User'}
                  </span>
                  <span className="block text-[11px] text-secondary mt-0.5 capitalize">
                    {user?.roleName || user?.role || 'Guest'}
                  </span>
                </div>
                <ChevronDown className="hidden sm:block w-4 h-4 text-secondary shrink-0" />
              </button>

              {/* Dropdown Menu */}
              {isUserMenuOpen && (
                <div id="user-menu" className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-9rem)] overflow-y-auto! bg-surface border border-border/80 rounded-xl shadow-xl overflow-hidden z-50 animate-fadeIn origin-top-right">
                  {/* Dropdown Header (Full Email & Role) */}
                  <div className="px-4 py-4 border-b border-border/60 bg-base/50">
                    <p className="text-sm font-bold text-primary truncate" title={user?.email}>
                      {user?.email || 'User'}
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
        </>

      {/* Change Password Modal */}
      <ChangePasswordModal 
        isOpen={isChangePasswordModalOpen} 
        onClose={() => setIsChangePasswordModalOpen(false)} 
      />
    </header>
  );
};

export default TopBar;
