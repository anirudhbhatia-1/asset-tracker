import React, { useRef, useEffect } from 'react';
import { Bell, X, CheckCircle2, AlertCircle, AlertTriangle, Info, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { formatDateTime } from '../../utils/formatters';
import EmptyState from '../ui/EmptyState';
import Pill from '../ui/Pill';

const iconMap = {
  success: <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />,
  warning: <AlertCircle className="w-4 h-4 text-warning shrink-0 mt-0.5" />,
  info:    <Info className="w-4 h-4 text-accent shrink-0 mt-0.5" />,
  danger:  <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />,
};

export default function NotificationPanel({ isOpen, onClose, notifications, loading, error, onRetry }) {
  const panelRef = useRef(null);
  const navigate = useNavigate();

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;

    const handler = (e) => {
      // The bell toggles the panel itself; closing here too would reopen it.
      if (e.target.closest?.('#notification-bell')) return;
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        onClose();
      }
    };

    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen, onClose]);

  // Focus moves into the panel once when it opens, not on every refresh.
  useEffect(() => {
    if (isOpen) panelRef.current?.querySelector('button')?.focus();
  }, [isOpen]);

  // Escape closes the panel and puts focus back on the bell
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      onClose();
      document.getElementById('notification-bell')?.focus();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleItemClick = (n) => {
    onClose();
    if (n.link) navigate(n.link);
  };

  if (!isOpen) return null;

  return (
    <div
      ref={panelRef}
      id="notification-panel"
      role="dialog"
      aria-label="Notifications"
      className="fixed left-4 right-4 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-surface border border-border/80 rounded-xl shadow-2xl z-50 overflow-hidden animate-fadeIn origin-top-right"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 bg-base/50">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-accent" />
          <span className="text-sm font-bold text-primary">Notifications</span>
          {notifications.length > 0 && (
            <Pill tone="accent">
              {notifications.length}
            </Pill>
          )}
        </div>
        <button
          type="button"
          aria-label="Close notifications"
          onClick={() => {
            onClose();
            document.getElementById('notification-bell')?.focus();
          }}
          className="p-2.5 sm:p-1 -mr-1.5 sm:mr-0 rounded-lg text-secondary hover:text-primary hover:bg-raised/60 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="max-h-[min(400px,calc(100dvh-10rem))] overflow-y-auto overscroll-contain divide-y divide-border/40">
        {error && (
          <div className="flex items-center gap-3 px-4 py-3 bg-raised/50">
            <AlertCircle className="size-4 shrink-0 text-danger" aria-hidden="true" />
            <span role="alert" className="flex-1 text-sm text-primary">
              {notifications.length ? 'Showing saved notifications. Refresh failed.' : 'Couldn’t load notifications.'}
            </span>
            <button type="button" disabled={loading} onClick={onRetry}
              className="rounded-lg px-2 py-2 text-sm font-semibold text-accent hover:bg-raised disabled:opacity-60">
              {loading ? 'Retrying…' : 'Retry'}
            </button>
          </div>
        )}
        {loading && !error ? (
          <div className="p-4 space-y-3 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex gap-3">
                <div className="w-4 h-4 rounded-full bg-raised mt-1 shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 bg-raised rounded w-3/4" />
                  <div className="h-2.5 bg-raised rounded w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : notifications.length === 0 && !error ? (
          <div className="p-4">
            <EmptyState size="sm" icon={Bell} title="You're all caught up!" description="No new notifications right now." />
          </div>
        ) : (
          notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => handleItemClick(n)}
              title={n.link ? 'Open' : undefined}
              className="w-full text-left px-4 py-3.5 hover:bg-raised/40 transition-colors flex gap-3 group"
            >
              {iconMap[n.type] || iconMap.info}
              <div className="flex-1 min-w-0 [overflow-wrap:anywhere]">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-primary leading-tight">{n.title}</span>
                  <ExternalLink className="w-3 h-3 text-secondary opacity-0 group-hover:opacity-100 shrink-0 mt-0.5 transition-opacity" />
                </div>
                <p className="text-xs text-secondary mt-0.5 leading-relaxed">{n.message}</p>
                <span className="text-xs text-secondary mt-1 block">
                  {formatDateTime(n.createdAt)}
                </span>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Footer */}
      {notifications.length > 0 && (
        <div className="px-4 py-2.5 border-t border-border/60 bg-base/30">
          <p className="text-xs text-secondary text-center">
            Showing last 7 days · Refreshes every 30s
          </p>
        </div>
      )}
    </div>
  );
}
