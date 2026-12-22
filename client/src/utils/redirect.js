/**
 * Where to go after signing in: the page ProtectedRoute bounced the user
 * from, with its query string and hash (e.g. /tickets?ticket=12), else "/".
 * Only same-app paths are accepted, and never /login itself.
 */
export const getPostLoginPath = (from) => {
  const path = typeof from === 'string'
    ? from
    : `${from?.pathname || ''}${from?.search || ''}${from?.hash || ''}`;
  // '//host' and '/\\host' are protocol-relative URLs to another origin
  // (browsers treat a backslash like a slash).
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\') || path.startsWith('/login')) return '/';
  return path;
};

// The page an expired session was on, kept in this tab so the same person
// lands back on it after signing in again.
const RETURN_KEY = 'returnTo';

export const rememberReturnPath = () => {
  try {
    const { pathname, search = '', hash = '' } = window.location;
    const userId = JSON.parse(sessionStorage.getItem('user') || 'null')?.id;
    if (userId && pathname) sessionStorage.setItem(RETURN_KEY, JSON.stringify({ userId, path: `${pathname}${search}${hash}` }));
  } catch {
    // Not worth interrupting a sign-out for.
  }
};

/** The remembered page if it was this user's, else null. Used once. */
export const takeReturnPath = (userId) => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
    sessionStorage.removeItem(RETURN_KEY);
    return saved && String(saved.userId) === String(userId) ? getPostLoginPath(saved.path) : null;
  } catch {
    return null;
  }
};
