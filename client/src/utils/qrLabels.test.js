import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLabelSheetHtml, closeAfterPrint } from './qrLabels';

describe('buildLabelSheetHtml', () => {
  it('sets the A4 orientation, adds no browser margins and includes no scripts', () => {
    const html = buildLabelSheetHtml('<div class="ls-page"></div>', { title: '<b>Labels</b>', orientation: 'landscape' });
    expect(html).toContain('@page { size: A4 landscape; margin: 0; }');
    expect(html).toContain('width: 297mm');
    expect(html).toContain('<div class="ls-page"></div>');
    expect(html).toContain('&lt;b&gt;Labels');
    expect(html).not.toMatch(/<script/i);
  });
});

describe('closeAfterPrint', () => {
  afterEach(() => vi.useRealTimers());

  const fakeWindow = () => {
    const listeners = {};
    return {
      closed: 0,
      listeners,
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      close() { this.closed += 1; },
      fire(type) { (listeners[type] || []).forEach((fn) => fn()); },
    };
  };

  it('closes on afterprint, not synchronously (Safari keeps its dialog)', () => {
    vi.useFakeTimers();
    const win = fakeWindow();
    closeAfterPrint(win);
    expect(win.closed).toBe(0);
    win.fire('afterprint');
    expect(win.closed).toBe(1);
    // The fallback timeout never closes it a second time.
    vi.runAllTimers();
    expect(win.closed).toBe(1);
  });

  it('falls back to a timeout when afterprint never fires', () => {
    vi.useFakeTimers();
    const win = fakeWindow();
    closeAfterPrint(win, { timeoutMs: 5000 });
    vi.advanceTimersByTime(4999);
    expect(win.closed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(win.closed).toBe(1);
  });

  it('survives a window the user already closed', () => {
    vi.useFakeTimers();
    const win = { addEventListener() {}, close() { throw new Error('closed'); } };
    const close = closeAfterPrint(win);
    expect(close).not.toThrow();
    expect(() => vi.runAllTimers()).not.toThrow();
  });
});
