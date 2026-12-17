import { describe, expect, it } from 'vitest';
import { groupLabels, layoutLabelPages, PAGE_SIZES } from './labelLayout';
import { defaultQrMm, resolveLabelSize } from './labelSizes';

const PAGE_MARGIN_MM = 10;
let nextId = 1;
const label = (category, employeeId = 1) => ({
  id: nextId++, employeeId, employeeName: `Person ${employeeId}`, employeeEmail: `p${employeeId}@x.test`, size: resolveLabelSize(category),
});
const many = (count, category, employeeId) => Array.from({ length: count }, () => label(category, employeeId));
const layout = (labels, orientation) => layoutLabelPages(groupLabels(labels), orientation);

// Every label inside the margins, none overlapping.
const expectSound = (pages, orientation = 'portrait') => {
  const { width, height } = PAGE_SIZES[orientation];
  for (const page of pages) {
    expect(page.labels.length).toBeGreaterThan(0);
    const boxes = [
      ...page.labels.map(({ label: l, x, y }) => ({ x, y, r: x + l.size.widthMm, b: y + l.size.heightMm })),
      ...page.headings.map((h) => ({ x: h.x, y: h.y, r: h.x + h.width, b: h.y + 4.5 })),
    ];
    boxes.forEach((a, i) => {
      expect(a.x).toBeGreaterThanOrEqual(PAGE_MARGIN_MM);
      expect(a.y).toBeGreaterThanOrEqual(PAGE_MARGIN_MM);
      expect(a.r).toBeLessThanOrEqual(width - PAGE_MARGIN_MM + 0.001);
      expect(a.b).toBeLessThanOrEqual(height - PAGE_MARGIN_MM + 0.001);
      boxes.slice(i + 1).forEach((b) => {
        expect(a.r <= b.x + 0.001 || b.r <= a.x + 0.001 || a.b <= b.y + 0.001 || b.b <= a.y + 0.001).toBe(true);
      });
    });
  }
};

describe('label sizes', () => {
  it('defaults by kind of asset, with stands and mounts as small accessories', () => {
    expect(['Laptop', 'Desktop', 'Monitor', 'Audio & Headset', 'Mouse', 'Keyboard & Mouse', 'Adaptor', 'Network Equipment', 'Laptop Stand', 'Monitor Mount', null].map(defaultQrMm))
      .toEqual([25, 25, 20, 15, 12, 15, 15, 20, 15, 15, 15]);
    expect(resolveLabelSize('Laptop').layout).toBe('full');
    expect(resolveLabelSize('Adaptor').layout).toBe('compact');
  });

  it('uses custom sizes but never one too small for the code', () => {
    expect(resolveLabelSize('Laptop', { qrMm: 30, widthMm: 60, heightMm: 70, layout: 'full' })).toMatchObject({ qrMm: 30, widthMm: 60, heightMm: 70 });
    const tight = resolveLabelSize('Laptop', { qrMm: 25, widthMm: 14, heightMm: 14, layout: 'compact' });
    expect(tight.widthMm).toBeGreaterThan(tight.qrBoxMm);
    expect(tight.heightMm).toBeGreaterThan(tight.qrBoxMm);
    expect(resolveLabelSize('Laptop', { qrMm: 2 }).qrMm).toBe(10);
  });
});

describe('A4 label layout', () => {
  it('fits several employees on a page and heads each group once', () => {
    const pages = layout([label('Laptop', 1), label('Adaptor', 1), label('Laptop', 2), label('Mouse', 2)]);
    expect(pages).toHaveLength(1);
    expect(pages[0].headings.map((h) => [h.title, h.continued])).toEqual([['Person 1', false], ['Person 2', false]]);
    expectSound(pages);
  });

  it.each(['portrait', 'landscape'])('fills pages without blanks or overlaps (%s)', (orientation) => {
    const labels = Array.from({ length: 30 }, (_, i) => [...many(1 + (i % 3), 'Laptop', i), ...many(i % 5, 'Mouse', i), ...many(i % 2, 'Monitor', i)]).flat();
    const pages = layout(labels, orientation);
    expectSound(pages, orientation);
    expect(pages.flatMap((p) => p.labels.map((l) => l.label.id)).sort((a, b) => a - b)).toEqual(labels.map((l) => l.id).sort((a, b) => a - b));
    // Every group fits a page here, so none is split.
    expect(pages.flatMap((p) => p.headings).some((h) => h.continued)).toBe(false);
  });

  it('puts small groups side by side instead of one per row', () => {
    const pages = layout([label('Laptop', 1), label('Laptop', 2), label('Mouse', 2), label('Laptop', 3)]);
    expect(pages).toHaveLength(1);
    expect(new Set(pages[0].headings.map((h) => h.y)).size).toBe(1);
    // The mouse label sits beside its laptop, under the same heading.
    expectSound(pages);
    const thirty = layout(Array.from({ length: 30 }, (_, i) => label('Laptop', i)));
    expect(thirty).toHaveLength(2);
    expectSound(thirty);
  });

  it('keeps each label under its own heading', () => {
    const labels = Array.from({ length: 25 }, (_, i) => [...many(1 + (i % 2), 'Laptop', i), ...many(i % 6, 'Adaptor', i)]).flat();
    const pages = layout(labels);
    expectSound(pages);
    for (const page of pages) {
      for (const { label: l, x, y } of page.labels) {
        const above = page.headings.filter((h) => h.y < y && x >= h.x - 0.001 && x + l.size.widthMm <= h.x + h.width + 0.001)
          .sort((a, b) => b.y - a.y)[0];
        expect(above?.key).toBe(String(l.employeeId));
      }
    }
  });

  it('never splits a group that fits on a page', () => {
    const pages = layout([...many(16, 'Laptop', 1), ...many(12, 'Laptop', 2)]);
    expect(pages.map((p) => p.headings.map((h) => h.title))).toEqual([['Person 1'], ['Person 2']]);
  });

  it('splits only a group longer than a page, repeating its heading, and fills the space around it', () => {
    const pages = layout([label('Mouse', 1), ...many(60, 'Laptop', 2), label('Mouse', 3)]);
    expectSound(pages);
    const own = pages.flatMap((p) => p.headings).filter((h) => h.title === 'Person 2');
    expect(own.map((h) => h.continued)).toEqual([false, ...own.slice(1).map(() => true)]);
    expect(own.length).toBeGreaterThan(1);
    expect(pages[0].headings.map((h) => h.title)).toEqual(['Person 1', 'Person 3']);
  });

  it('uses the paper for small labels and returns nothing for nothing', () => {
    expect(layout(many(70, 'Adaptor', 1))).toHaveLength(1);
    expect(layoutLabelPages(groupLabels([]))).toEqual([]);
    expect(layoutLabelPages(groupLabels([], { headings: false }))).toEqual([]);
  });

  it('tells two people with the same name apart, and can leave headings out', () => {
    const twins = [label('Laptop', 1), label('Laptop', 2)].map((l) => ({ ...l, employeeName: 'Aditi Sharma' }));
    expect(groupLabels(twins).map((g) => g.title)).toEqual(['Aditi Sharma (p1@x.test)', 'Aditi Sharma (p2@x.test)']);
    expect(layoutLabelPages(groupLabels(twins, { headings: false }))[0].headings).toEqual([]);
  });
});
