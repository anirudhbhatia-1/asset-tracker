import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// Keep long groups of filters one row high, including on non-touch devices.
export default function FilterStrip({ label, value, children }) {
  const scroller = useRef(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useLayoutEffect(() => {
    const row = scroller.current;
    const measure = () => {
      const left = row.scrollLeft > 1;
      const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      setEdges(prev => prev.left === left && prev.right === right ? prev : { left, right });
    };
    const revealSelection = () => {
      const selected = row.querySelector('[aria-pressed="true"]');
      if (selected && row.scrollWidth > row.clientWidth) {
        const bounds = row.getBoundingClientRect();
        const item = selected.getBoundingClientRect();
        // Leave room for the arrow buttons without moving the entire page.
        if (item.left < bounds.left + 40 || item.right > bounds.right - 40) {
          row.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
        }
      }
      measure();
    };
    revealSelection();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(revealSelection);
    observer?.observe(row);
    observer?.observe(row.firstElementChild);
    row.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer?.disconnect();
      row.removeEventListener('scroll', measure);
    };
  }, [value]);
  const move = direction => {
    const row = scroller.current;
    row.scrollBy({ left: direction * row.clientWidth * 0.75,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  const arrow = (Icon, direction, show) => (
    <button type="button" aria-label={`Scroll ${label.toLowerCase()} ${direction < 0 ? 'left' : 'right'}`}
      disabled={!show} onClick={() => move(direction)}
      className={`absolute z-10 inset-y-0 my-auto size-9 grid place-items-center rounded-full border border-border bg-surface text-primary shadow-md cursor-pointer disabled:invisible ${direction < 0 ? 'left-0' : 'right-0'}`}>
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );

  return (
    <div role="group" aria-label={label} className="relative min-w-0 max-w-full">
      {arrow(ChevronLeft, -1, edges.left)}
      <div ref={scroller} className="overflow-x-auto overscroll-x-contain scrollbar-none scroll-px-12">
        <div className="flex w-max min-h-12 items-center gap-2 px-1 py-1">{children}</div>
      </div>
      {arrow(ChevronRight, 1, edges.right)}
    </div>
  );
}
