import React from 'react';

/**
 * Shared page title block: the page's single <h1>, an optional subtitle and a
 * right-aligned action area that stacks under the title below lg (1024px), so
 * long titles don't wrap beside a toolbar on tablets and small laptops.
 *
 * - `icon`     lucide icon component shown before the title (decorative)
 * - `leading`  element rendered before the title block (e.g. a back link)
 * - `children` extra content rendered under the subtitle
 */
export default function PageHeader({ icon: Icon, title, subtitle, actions, leading, children, className = '' }) {
  return (
    <header className={`page-heading flex flex-wrap items-center justify-between gap-3 sm:gap-4 ${className}`}>
      <div className="flex items-center gap-4 min-w-0 flex-1 basis-72">
        {leading}
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-[1.75rem] font-bold text-primary tracking-[-0.035em] flex items-center gap-2.5">
            {Icon && <Icon className="size-10 p-2 rounded-xl text-accent bg-accent/10 ring-1 ring-inset ring-accent/10 shrink-0" aria-hidden="true" />}
            <span className="min-w-0 text-balance wrap-anywhere">{title}</span>
          </h1>
          {subtitle && <p className="text-sm text-secondary mt-1 text-pretty">{subtitle}</p>}
          {children}
        </div>
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {actions}
        </div>
      )}
    </header>
  );
}
