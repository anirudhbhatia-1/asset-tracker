import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPostLoginPath, rememberReturnPath, takeReturnPath } from './redirect';

describe('getPostLoginPath', () => {
  it('keeps the query string and hash of the original location', () => {
    expect(getPostLoginPath({ pathname: '/tickets', search: '?ticket=12', hash: '' })).toBe('/tickets?ticket=12');
    expect(getPostLoginPath({ pathname: '/inventory', search: '?status=available', hash: '#top' })).toBe('/inventory?status=available#top');
  });

  it('falls back to the dashboard', () => {
    expect(getPostLoginPath(undefined)).toBe('/');
    expect(getPostLoginPath({})).toBe('/');
    expect(getPostLoginPath({ pathname: '/login' })).toBe('/');
  });

  it('rejects paths that leave the app', () => {
    expect(getPostLoginPath('//evil.example.com')).toBe('/');
    expect(getPostLoginPath('https://evil.example.com')).toBe('/');
    expect(getPostLoginPath('/\\evil.example.com')).toBe('/');
    expect(getPostLoginPath({ pathname: '/\\evil.example.com', search: '?x=1' })).toBe('/');
  });
});

describe('page kept across an expired session', () => {
  afterEach(() => vi.unstubAllGlobals());
  const expireAs = (user) => {
    const store = { user: JSON.stringify(user) };
    vi.stubGlobal('sessionStorage', {
      getItem: (key) => store[key] ?? null,
      setItem: (key, value) => { store[key] = value; },
      removeItem: (key) => { delete store[key]; },
    });
    vi.stubGlobal('window', { location: { pathname: '/tickets', search: '?ticket=12', hash: '' } });
    rememberReturnPath();
  };

  it('is restored once, and only for the same person', () => {
    expireAs({ id: 7 });
    expect(takeReturnPath('7')).toBe('/tickets?ticket=12');
    expect(takeReturnPath(7)).toBeNull();
    expireAs({ id: 7 });
    expect(takeReturnPath(8)).toBeNull();
  });
});
