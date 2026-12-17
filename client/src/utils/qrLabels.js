import { escapeHtml } from './html';
import { PAGE_SIZES } from './labelLayout';

export const LABEL_COMPANY = 'Thinkvibes Asset Tag';

// Shared by the preview and the print window, so both look the same.
// Black on white only: labels are printed, whatever the app's theme.
export const LABEL_CSS = `
.ls-page { position: relative; overflow: hidden; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; text-align: center; }
.ls-page * { margin: 0; padding: 0; box-sizing: border-box; }
.ls-heading { position: absolute; height: 4.5mm; line-height: 4.2mm; font-size: 9pt; font-weight: 700; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-bottom: 0.2mm solid #000; }
.ls-label { position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden; background: #fff; color: #000; text-align: center; font-family: Arial, Helvetica, sans-serif; }
.ls-cut .ls-label { outline: 0.2mm dashed #777; outline-offset: -0.1mm; }
.ls-label svg { display: block; flex: none; }
.ls-company { height: 3mm; line-height: 3mm; font-size: 5.5pt; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; white-space: nowrap; }
.ls-name { width: 100%; padding: 0 1mm !important; max-height: 5.8mm; line-height: 2.9mm; font-size: 7pt; font-weight: 700; overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.ls-tag { height: 3.8mm; line-height: 3.8mm; font-family: 'Courier New', Courier, monospace; font-weight: 700; font-size: 9pt; white-space: nowrap; }
.ls-compact .ls-tag { height: 3mm; line-height: 3mm; font-size: 6.5pt; }
.ls-foot { position: absolute; left: 10mm; right: 10mm; bottom: 3.5mm; font-size: 6.5pt; color: #555; }
`;

/**
 * A printable HTML page around label pages the app rendered itself
 * (`pagesHtml`). No scripts: the caller prints the window, which the
 * production CSP requires. Margins are part of each page, so the browser
 * adds none, and a page is a hair shorter than the paper so rounding can't
 * push out a blank one.
 */
export function buildLabelSheetHtml(pagesHtml, { title = 'Asset QR labels', orientation = 'portrait' } = {}) {
  const { width, height } = PAGE_SIZES[orientation];
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(title)}</title>
    <style>
      @page { size: A4 ${orientation}; margin: 0; }
      html, body { margin: 0; padding: 0; background: #fff; }
      ${LABEL_CSS}
      .ls-page { width: ${width}mm !important; height: ${height - 0.5}mm !important; break-after: page; break-inside: avoid; }
      .ls-page:last-child { break-after: auto; }
    </style>
  </head>
  <body>${pagesHtml}</body>
</html>`;
}

/**
 * Closes a print popup once its print dialog is done. Closing synchronously
 * after `print()` cuts the dialog short in browsers where `print()` returns
 * at once (Safari), so the window closes on `afterprint` instead, with a
 * timeout fallback for browsers that never fire it. Call before `print()`.
 * Returns the close function (exposed for tests and manual cleanup).
 */
export function closeAfterPrint(printWindow, { timeoutMs = 60000 } = {}) {
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    try {
      printWindow.close();
    } catch {
      // Already closed by the user.
    }
  };
  try {
    printWindow.addEventListener('afterprint', close);
  } catch {
    // No listener support: the timeout still closes it.
  }
  setTimeout(close, timeoutMs);
  return close;
}
