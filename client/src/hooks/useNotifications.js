import { useState, useCallback, useEffect, useRef } from 'react';
import { getNotifications } from '../api/notificationsApi';
import { useAuth } from '../context/AuthContext';

// Matches the "Refreshes every 30s" note in the notification panel footer.
export const NOTIFICATION_POLL_INTERVAL_MS = 30000;
// Focus and visibilitychange often fire back to back; don't refetch twice.
const REFOCUS_MIN_GAP_MS = 5000;

// "Read up to" marker, kept per account so people sharing a browser don't
// clear each other's unread dot. Storage can be unavailable (private mode,
// blocked site data); then nothing is remembered.
const readMarkerKey = (userId) => `last_notification_read_at:${userId ?? 'anonymous'}`;
const readLastReadAt = (userId) => {
  try {
    return localStorage.getItem(readMarkerKey(userId));
  } catch {
    return null;
  }
};
const writeLastReadAt = (userId, value) => {
  try {
    localStorage.setItem(readMarkerKey(userId), value);
  } catch {
    // Not persisted; the badge still clears for this session.
  }
};

export default function useNotifications(isOpen) {
  const { user } = useAuth();
  const userId = user?.id;
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState(false);
  const pending = useRef(null);
  const cancelPending = useCallback(() => pending.current?.abort(), []);
  const openRef = useRef(isOpen);
  useEffect(() => { openRef.current = isOpen; }, [isOpen]);
  const hasLoadedRef = useRef(false);
  const lastFetchAtRef = useRef(0);

  const fetchNotifications = useCallback(async () => {
    cancelPending();
    const controller = new AbortController();
    pending.current = controller;
    lastFetchAtRef.current = Date.now();
    // Only the first load shows the skeleton; background polls swap the
    // list in place so an open panel doesn't flicker every 30 seconds.
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const res = await getNotifications(controller.signal);
      if (controller.signal.aborted) return;
      const fetchedNotifications = res.data?.data;
      if (!Array.isArray(fetchedNotifications)) throw new Error('Invalid notification response');
      setError(false);
      setNotifications(fetchedNotifications);
      hasLoadedRef.current = true;

      if (openRef.current && !document.hidden) {
        const latest = Math.max(0, ...fetchedNotifications.map(n => Date.parse(n.createdAt) || 0));
        if (latest > (Date.parse(readLastReadAt(userId)) || 0)) {
          writeLastReadAt(userId, new Date(latest).toISOString());
        }
        setUnreadCount(0);
        return;
      }
      const lastRead = readLastReadAt(userId);
      const lastReadTime = lastRead ? new Date(lastRead).getTime() : 0;

      const unread = fetchedNotifications.filter(n => new Date(n.createdAt).getTime() > lastReadTime);
      setUnreadCount(unread.length);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [userId, cancelPending]);

  // Poll while the tab is visible; pause when hidden and catch up as soon as
  // the user comes back (visibilitychange or window focus).
  useEffect(() => {
    let intervalId = null;

    const stopPolling = () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };
    const startPolling = () => {
      stopPolling();
      intervalId = setInterval(fetchNotifications, NOTIFICATION_POLL_INTERVAL_MS);
    };
    const handleVisible = () => {
      if (document.hidden) {
        stopPolling();
        return;
      }
      if (Date.now() - lastFetchAtRef.current >= REFOCUS_MIN_GAP_MS) {
        fetchNotifications();
        startPolling(); // restart so the next poll is a full interval away
      } else if (intervalId === null) {
        startPolling();
      }
    };

    fetchNotifications();
    if (!document.hidden) startPolling();

    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('focus', handleVisible);
    return () => {
      cancelPending();
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('focus', handleVisible);
    };
  }, [fetchNotifications, cancelPending]);

  return {
    notifications,
    loading,
    count: notifications.length,
    hasUnread: unreadCount > 0,
    refresh: fetchNotifications,
    error,
  };
}
