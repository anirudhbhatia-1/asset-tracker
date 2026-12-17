import React, { useLayoutEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { LABEL_COMPANY, LABEL_CSS } from '../../utils/qrLabels';
import { PAGE_SIZES } from '../../utils/labelLayout';

const PX_PER_MM = 96 / 25.4;

/**
 * One label at its real size. The code holds only the product's serial number
 * (never a person); the Asset ID is printed under it for reading and typing.
 */
export function Label({ label, style }) {
  const { size } = label;
  return (
    <div className={`ls-label ls-${size.layout}`} data-label={label.assetTag}
      style={{ width: `${size.widthMm}mm`, height: `${size.heightMm}mm`, ...style }}>
      {size.layout === 'full' && <div className="ls-company">{LABEL_COMPANY}</div>}
      <QRCodeSVG value={label.serialNumber} level="Q" marginSize={4} title={label.serialNumber}
        style={{ width: `${size.qrBoxMm}mm`, height: `${size.qrBoxMm}mm` }} />
      {size.layout === 'full' && <div className="ls-name">{label.name}</div>}
      <div className="ls-tag">{label.assetTag}</div>
    </div>
  );
}

export const LabelStyles = () => <style>{LABEL_CSS}</style>;

/**
 * A4 pages scaled to the space available. The .ls-page elements are the very
 * markup that goes to the printer (see QrLabelsModal).
 */
export default function LabelPages({ pages, orientation, cutLines, footer }) {
  const holder = useRef(null);
  const [scale, setScale] = useState(0.5);
  const { width, height } = PAGE_SIZES[orientation];
  const widthPx = width * PX_PER_MM;

  useLayoutEffect(() => {
    const element = holder.current;
    if (!element) return undefined;
    const fit = () => setScale(Math.min(1, Math.max(0.2, element.clientWidth / widthPx)));
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [widthPx]);

  return (
    <div ref={holder} className="space-y-4">
      <LabelStyles />
      {pages.map((page, index) => (
        <div key={index} role="img" aria-label={`Page ${index + 1} of ${pages.length}: ${page.labels.length} labels`}
          className="mx-auto overflow-hidden shadow-md ring-1 ring-border"
          style={{ width: widthPx * scale, height: height * PX_PER_MM * scale }}>
          <div className={`ls-page ${cutLines ? 'ls-cut' : ''}`}
            style={{ width: `${width}mm`, height: `${height}mm`, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
            {page.headings.map((heading) => (
              <div key={`${heading.key}-${heading.y}`} className="ls-heading"
                style={{ left: `${heading.x}mm`, top: `${heading.y}mm`, width: `${heading.width}mm` }}>
                {heading.title}{heading.continued ? ' (continued)' : ''}
              </div>
            ))}
            {page.labels.map(({ label, x, y }) => (
              <Label key={label.id} label={label} style={{ left: `${x}mm`, top: `${y}mm` }} />
            ))}
            <div className="ls-foot">{footer} | Page {index + 1} of {pages.length}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
