import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { t } from '@/i18n';

/** Page title block: back link, title + chip, description, at most one primary action plus secondary ones. */
export function PageHeader({ back, title, chip, description, primary, secondary }: {
  back?: { to: string; label: string }; title: ReactNode; chip?: ReactNode; description?: ReactNode; primary?: ReactNode; secondary?: ReactNode;
}) {
  return (
    <div className="mb-6">
      {back && (
        <Link to={back.to} className="mb-3 inline-flex items-center gap-1 rounded text-[13px] font-medium text-slate-600 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
          <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4"><path fill="currentColor" d="M12.7 4.3 7 10l5.7 5.7-1.06 1.06L4.88 10l6.76-6.76 1.06 1.06Z" /></svg>
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
            {chip}
          </div>
          {description && <p className="mt-1 max-w-2xl text-sm text-slate-600">{description}</p>}
        </div>
        {(primary || secondary) && <div className="flex flex-wrap items-center gap-2">{secondary}{primary}</div>}
      </div>
    </div>
  );
}

/**
 * Compact progress track in the same look as the project page (StepTrack): a circle per step joined by a plain
 * rule that fills in the primary colour once both ends are reached. Done steps are filled with a check, the current
 * step is tinted with a ring, upcoming ones are outlined.
 */
export function Stepper({ steps, current, size = 'md', className = '', emphasis = false, optional, compact = false }: {
  steps: string[]; current: number; size?: 'sm' | 'md'; className?: string;
  /** Never scrolls: below 1440px only the dots and the current step's name; each dot's tooltip names its step. */
  compact?: boolean;
  /** Current step label as a filled chip in the primary colour (homeowner overview). */
  emphasis?: boolean;
  /** A step that may be skipped (e.g. the AI concept stage, not built yet): never auto-checked, drawn dashed,
   * with a small tag under the label (md only) and an explanation on hover. */
  optional?: { index: number; tag: string; hint: string };
}) {
  const sm = size === 'sm';
  const dot = sm ? 20 : 28; // circle size in px; the rule runs between circle edges
  return (
    <ol aria-label={t('steps.label')} className={`flex min-w-0 items-start ${compact ? '' : 'overflow-x-auto'} ${className}`}>
      {steps.map((label, i) => {
        const skip = optional?.index === i && i !== current;
        const done = i < current && !skip, now = i === current;
        // the rule into the next step keeps its colour through a skipped step so progress still reads as continuous
        const filled = i < current;
        return (
          <li key={label} aria-current={now ? 'step' : undefined} title={skip ? optional!.hint : compact ? label : undefined}
            className={`relative flex min-w-0 flex-1 flex-col items-center px-1 ${compact ? 'min-w-[32px] min-[1440px]:min-w-[64px]' : sm ? 'min-w-[64px]' : 'min-w-[84px]'} ${skip ? 'cursor-help' : ''}`}>
            {i < steps.length - 1 && (
              <span aria-hidden className={`absolute h-0.5 rounded-full ${filled ? 'bg-brand' : 'bg-slate-200'}`}
                style={{ top: dot / 2 - 1, left: `calc(50% + ${dot / 2 + 6}px)`, right: `calc(-50% + ${dot / 2 + 6}px)` }} />
            )}
            <span style={{ width: dot, height: dot }}
              className={`relative grid shrink-0 place-items-center rounded-full transition-colors duration-300 motion-reduce:transition-none ${
                skip ? 'border border-dashed border-slate-400 bg-surface'
                  : now ? 'border-2 border-brand bg-brand/10 ring-4 ring-brand/10'
                    : done ? 'border-2 border-brand bg-brand text-white'
                      : 'border border-slate-300 bg-surface'}`}>
              {done && <svg aria-hidden viewBox="0 0 12 12" className={sm ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'}><path fill="none" stroke="currentColor" strokeWidth="2" d="m2.5 6.2 2.2 2.2 4.8-4.8" /></svg>}
              {now && <span className={`rounded-full bg-brand ${sm ? 'h-1.5 w-1.5' : 'h-2 w-2'}`} />}
            </span>
            <span className={`mt-1.5 text-center ${!compact ? 'max-w-full truncate'
              // compact: the current name may run past its dot (the others have none there); the rest are read aloud only
              : now ? 'whitespace-nowrap min-[1440px]:max-w-full min-[1440px]:truncate' : 'sr-only min-[1440px]:not-sr-only min-[1440px]:max-w-full min-[1440px]:truncate'} ${sm ? 'text-[11px]' : 'text-xs'} ${now ? (emphasis ? 'rounded-full bg-brand px-2.5 py-0.5 font-semibold text-white' : 'font-semibold text-brand') : skip ? 'text-slate-500' : done ? 'text-slate-700' : 'text-slate-500'}`}>
              {label}
              {(done || now) && <span className="sr-only"> ({t(now ? 'steps.current' : 'steps.done')})</span>}
              {skip && <span className="sr-only"> ({optional!.tag}: {optional!.hint})</span>}
            </span>
            {skip && !sm && <span aria-hidden className="mt-0.5 truncate text-center text-[11px] text-slate-500">{optional!.tag}</span>}
          </li>
        );
      })}
    </ol>
  );
}
