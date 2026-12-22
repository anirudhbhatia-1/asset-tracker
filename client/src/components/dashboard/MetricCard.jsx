import React, { useState, useEffect, useRef } from 'react';

const prefersReducedMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

export default function MetricCard({ title, subtitle, count = 0, icon: Icon, colorClass = 'text-accent bg-accent/10 border-accent/20', onClick }) {
  const target = Number(count) || 0;
  // Starts at the real value (no count-up from 0 on every visit); only a
  // later change animates, from the value shown before.
  const [displayCount, setDisplayCount] = useState(target);
  const shownRef = useRef(target);

  useEffect(() => {
    const from = shownRef.current;
    if (from === target) return undefined;
    if (prefersReducedMotion() || document.hidden) {
      const next = requestAnimationFrame(() => {
        shownRef.current = target;
        setDisplayCount(target);
      });
      return () => cancelAnimationFrame(next);
    }
    const duration = 600;
    const startTime = performance.now();
    let frame;

    const animate = (currentTime) => {
      const progress = Math.min((currentTime - startTime) / duration, 1);
      // easeOutQuart
      const easeProgress = 1 - Math.pow(1 - progress, 4);
      const current = progress < 1 ? Math.round(from + (target - from) * easeProgress) : target;
      shownRef.current = current;
      setDisplayCount(current);
      if (progress < 1) frame = requestAnimationFrame(animate);
    };

    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      onClick={onClick}
      type={onClick ? 'button' : undefined}
      className={`bg-surface rounded-xl p-3.5 sm:p-4 min-w-0 border border-border transition-colors flex flex-col justify-between text-left w-full
        ${onClick ? 'hover:border-accent/45 hover:bg-raised cursor-pointer' : 'hover:border-border'}`}
    >
      <div className="flex gap-2 justify-between">
        <span className="text-xs sm:text-sm font-medium wrap-anywhere text-secondary">{title}</span>
        {Icon && (
          <div className={`flex items-center justify-center shrink-0 bg-transparent! ${colorClass}`}>
            <Icon className="w-4.5 h-4.5" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-baseline justify-between mt-3">
        <span className="text-2xl sm:text-[1.75rem] leading-none font-semibold text-primary tracking-[-0.04em] tabular-nums wrap-anywhere">{displayCount.toLocaleString()}</span>
      </div>
      {subtitle && (
        <div className="mt-2 text-xs text-secondary">{subtitle}</div>
      )}
    </Wrapper>
  );
}
