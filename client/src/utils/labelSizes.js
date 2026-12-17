// QR label sizes in millimetres. A category can store its own size
// (Settings → Categories); anything left empty uses the default for the kind
// of asset, worked out from the category name.

export const MIN_QR_MM = 10;
export const MAX_QR_MM = 60;

// The smallest QR code is 21 modules wide and needs 4 blank modules on every
// side to scan reliably, so it takes up 29/21 of its own size. Long serials
// make finer codes; they share this box and print a little larger than asked.
const QUIET_ZONE_RATIO = 29 / 21;

// From this size up there is room for the company name and asset name.
const FULL_LABEL_FROM_MM = 20;
// Text rows around the code, and the narrowest label their text fits on.
const FULL_TEXT_MM = 14.5;
const FULL_MIN_WIDTH_MM = 36;
const COMPACT_TEXT_MM = 4;
const COMPACT_MIN_WIDTH_MM = 17;

// Order matters: "Laptop Stand" and "Monitor Mount" are small accessories.
const DEFAULT_QR_MM = [
  [/stand|mount|adaptor|adapter|charger|cable|hub|dock|bag|sleeve|accessor/i, 15],
  [/laptop|notebook|macbook|desktop|workstation|printer/i, 25],
  [/monitor|display|screen|network|router|switch|firewall|access point/i, 20],
  [/keyboard|head|ear|audio|phone/i, 15],
  [/mouse|mice/i, 12],
];

export const defaultQrMm = (categoryName) => (
  DEFAULT_QR_MM.find(([pattern]) => pattern.test(categoryName || ''))?.[1] ?? 15
);

const round = (value) => Math.round(value * 10) / 10;

/**
 * The size and layout to print: { qrMm, qrBoxMm, widthMm, heightMm, layout }.
 * A custom width or height too small for the code and its text is raised to
 * the smallest one that works, so a label can never print cut off.
 */
export function resolveLabelSize(categoryName, settings) {
  const qrMm = Math.min(MAX_QR_MM, Math.max(MIN_QR_MM, Number(settings?.qrMm) || defaultQrMm(categoryName)));
  const layout = settings?.layout || (qrMm >= FULL_LABEL_FROM_MM ? 'full' : 'compact');
  const qrBoxMm = round(qrMm * QUIET_ZONE_RATIO);
  const full = layout === 'full';
  const minWidth = Math.max(full ? FULL_MIN_WIDTH_MM : COMPACT_MIN_WIDTH_MM, qrBoxMm + 1);
  const minHeight = qrBoxMm + (full ? FULL_TEXT_MM : COMPACT_TEXT_MM);
  return {
    qrMm,
    qrBoxMm,
    layout,
    widthMm: round(Math.max(minWidth, Number(settings?.widthMm) || 0)),
    heightMm: round(Math.max(minHeight, Number(settings?.heightMm) || 0)),
  };
}
