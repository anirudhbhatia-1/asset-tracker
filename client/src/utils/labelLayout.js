// Places QR labels on A4 pages. Everything is in millimetres, worked out
// here rather than left to the browser, so the preview is exactly what prints.

export const PAGE_SIZES = {
  portrait: { width: 210, height: 297 },
  landscape: { width: 297, height: 210 },
};
const PAGE_MARGIN_MM = 10;
const LABEL_GAP_MM = 2;
const GROUP_GAP_MM = 4;
const HEADING_MM = 6;
// About how wide one character of a heading prints (9pt bold).
const HEADING_CHAR_MM = 1.9;
// Group widths to try, from narrow and tall to the full page.
const WIDTH_STEP_MM = 6;
const ROUNDING = 1e-6;

/**
 * A strip of fixed width that boxes are dropped into, each as high up as it
 * goes and then as far left. `levels` is the lower edge of what's been
 * placed so far, left to right: [{ x, width, y }].
 */
const newStrip = (width, gap) => ({ width: width + gap, gap, levels: [{ x: 0, width: width + gap, y: 0 }] });

const findSpot = (strip, boxWidth) => {
  const width = boxWidth + strip.gap;
  let best = null;
  strip.levels.forEach(({ x }, index) => {
    if (x + width > strip.width + ROUNDING) return;
    let y = 0;
    for (let i = index; i < strip.levels.length && strip.levels[i].x < x + width - ROUNDING; i += 1) {
      y = Math.max(y, strip.levels[i].y);
    }
    if (!best || y < best.y - ROUNDING) best = { x, y };
  });
  return best;
};

const fillSpot = (strip, { x, y }, boxWidth, boxHeight) => {
  const right = x + boxWidth + strip.gap;
  const levels = [];
  for (const level of strip.levels) {
    const levelRight = level.x + level.width;
    if (level.x < x - ROUNDING) levels.push({ ...level, width: Math.min(levelRight, x) - level.x });
    if (levelRight > right + ROUNDING) {
      const from = Math.max(level.x, right);
      levels.push({ ...level, x: from, width: levelRight - from });
    }
  }
  levels.push({ x, width: right - x, y: y + boxHeight + strip.gap });
  strip.levels = levels.sort((a, b) => a.x - b.x);
};

// Packs labels into a block no wider than `maxWidth`, tallest first so small
// ones stack up beside a big one. Stops at the first that would pass
// `maxHeight`; `placed` then holds fewer than were given.
const packLabels = (labels, maxWidth, maxHeight = Infinity) => {
  const strip = newStrip(maxWidth, LABEL_GAP_MM);
  const block = { placed: [], width: 0, height: 0 };
  for (const label of labels) {
    const { widthMm, heightMm } = label.size;
    const spot = findSpot(strip, widthMm);
    if (!spot || spot.y + heightMm > maxHeight + ROUNDING) break;
    fillSpot(strip, spot, widthMm, heightMm);
    block.placed.push({ label, ...spot });
    block.width = Math.max(block.width, spot.x + widthMm);
    block.height = Math.max(block.height, spot.y + heightMm);
  }
  return block;
};

const byHeight = (labels) => labels.map((label, index) => ({ label, index }))
  .sort((a, b) => b.label.size.heightMm - a.label.size.heightMm || a.index - b.index)
  .map(({ label }) => label);

/**
 * groups: [{ key, title?, labels: [{ id, size: { widthMm, heightMm }, … }] }].
 * Returns pages: [{ headings: [{ key, title, continued, x, y, width }],
 *                   labels: [{ label, x, y }] }], never an empty one.
 *
 * Each group is one block under its heading, and blocks sit side by side:
 * every group goes on the first page with room for it, in whichever shape
 * fits highest up. Only a group too big for a whole page is split.
 */
export function layoutLabelPages(groups, orientation = 'portrait') {
  const page = PAGE_SIZES[orientation];
  const width = page.width - 2 * PAGE_MARGIN_MM;
  const height = page.height - 2 * PAGE_MARGIN_MM;
  const pages = [];

  const put = (target, group, block, spot, continued) => {
    const heading = group.title ? HEADING_MM : 0;
    const x = PAGE_MARGIN_MM + spot.x;
    const y = PAGE_MARGIN_MM + spot.y;
    fillSpot(target.strip, spot, block.width, block.height + heading);
    if (heading) target.headings.push({ key: group.key, title: group.title, continued, x, y, width: block.width });
    for (const item of block.placed) target.labels.push({ label: item.label, x: x + item.x, y: y + heading + item.y });
  };
  const addPage = () => {
    const added = { headings: [], labels: [], strip: newStrip(width, GROUP_GAP_MM) };
    pages.push(added);
    return added;
  };

  for (const group of groups) {
    const heading = group.title ? HEADING_MM : 0;
    const room = height - heading;
    let labels = byHeight(group.labels);
    let continued = false;
    let firstPage = 0;

    while (labels.length) {
      const full = packLabels(labels, width, room);
      if (full.placed.length < labels.length) {
        put(addPage(), group, { ...full, width }, { x: 0, y: 0 }, continued);
        labels = labels.slice(full.placed.length);
        continued = true;
        firstPage = pages.length; // the rest follows, never goes before
        continue;
      }

      const title = `${group.title || ''}${continued ? ' (continued)' : ''}`;
      const narrowest = Math.min(width, Math.max(title.length * HEADING_CHAR_MM, ...labels.map((label) => label.size.widthMm)));
      const shapes = [];
      for (let limit = narrowest; limit < width + WIDTH_STEP_MM; limit += WIDTH_STEP_MM) {
        const block = packLabels(labels, Math.min(limit, width), room);
        if (block.placed.length === labels.length) shapes.push({ ...block, width: Math.max(block.width, narrowest) });
      }
      // Shapes full of gaps would waste what this is meant to save.
      const area = (shape) => (shape.width + GROUP_GAP_MM) * (shape.height + heading + GROUP_GAP_MM);
      const smallest = Math.min(...shapes.map(area));
      const tidy = shapes.filter((shape) => area(shape) <= smallest * 1.15);

      const placeOn = (target, choices) => {
        let best = null;
        for (const block of choices) {
          const spot = findSpot(target.strip, block.width);
          const bottom = spot ? spot.y + heading + block.height : Infinity;
          if (bottom <= height + ROUNDING && (!best || bottom < best.bottom - ROUNDING)) best = { block, spot, bottom };
        }
        if (best) put(target, group, best.block, best.spot, continued);
        return Boolean(best);
      };
      const open = pages.slice(firstPage);
      // A looser shape still beats starting another page.
      if (!open.some((target) => placeOn(target, tidy)) && !open.some((target) => placeOn(target, shapes))) {
        placeOn(addPage(), tidy);
      }
      labels = [];
    }
  }
  return pages.map(({ headings, labels }) => ({ headings, labels }));
}

/**
 * One group per employee in list order. Two people with the same name are
 * told apart by email. With `headings` off, everything is one plain grid.
 */
export function groupLabels(labels, { headings = true } = {}) {
  if (!headings) return labels.length ? [{ key: 'all', title: null, labels }] : [];
  const groups = new Map();
  for (const label of labels) {
    const key = String(label.employeeId ?? label.employeeName ?? 'stock');
    if (!groups.has(key)) {
      groups.set(key, { key, name: label.employeeName || 'Not assigned', email: label.employeeEmail, labels: [] });
    }
    groups.get(key).labels.push(label);
  }
  const all = [...groups.values()];
  return all.map(({ key, name, email, labels: own }) => ({
    key,
    title: email && all.some((other) => other.key !== key && other.name === name) ? `${name} (${email})` : name,
    labels: own,
  }));
}
