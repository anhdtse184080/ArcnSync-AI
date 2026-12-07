import { useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Box, Info, LayoutGrid, X } from 'lucide-react';
import { t } from '@/i18n';
import { base } from './wsClasses';

export const Divider = () => <span aria-hidden className="h-5 w-px shrink-0 bg-line" />;

/** Count of open items (comments) on a tab, floor or room. Brown: red is kept for errors. */
export function CountBadge({ n, className = '' }: { n?: number; className?: string }) {
  if (!n) return null;
  return <span className={`min-w-[18px] rounded-full bg-ink px-1 text-center text-[11px] font-semibold leading-[18px] tabular-nums text-surface ${className}`}>{n}</span>;
}

/** CountBadge that pops once each time the count goes up (a new comment). */
export function PopBadge({ n, className = '' }: { n: number; className?: string }) {
  const [seen, setSeen] = useState(n);
  const [pops, setPops] = useState(0);
  if (seen !== n) { setSeen(n); if (n > seen) setPops((x) => x + 1); }
  return <CountBadge key={pops} n={n} className={`${className} ${pops ? 'ws-badge-pop' : ''}`} />;
}

/** Small status dot: olive = live / current. */
export const StatusDot = ({ on = true }: { on?: boolean }) => (
  <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${on ? 'bg-brand' : 'bg-line-strong'}`} />
);

/** Switch on a visually hidden checkbox, so labels and keyboard work as for any checkbox. */
export function Switch({ checked, onChange, label, children, size = 'md', className = '' }: {
  checked: boolean; onChange: (v: boolean) => void; label?: string; children?: ReactNode; size?: 'sm' | 'md'; className?: string;
}) {
  const track = size === 'sm'
    ? 'h-4 w-7 after:h-3 after:w-3 peer-checked:after:translate-x-3'
    : 'h-5 w-9 after:h-4 after:w-4 peer-checked:after:translate-x-4';
  return (
    <label className={`flex min-h-6 cursor-pointer items-center gap-2 ${className}`}>
      {children}
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} className="peer sr-only" />
      <span aria-hidden className={`relative shrink-0 rounded-full bg-line-strong transition-colors peer-checked:bg-brand peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand after:absolute after:left-0.5 after:top-0.5 after:rounded-full after:bg-surface after:shadow-sm after:transition-transform ${track}`} />
    </label>
  );
}

/** Radio group of tool buttons (2D | 3D, Pan | Orbit). accent: the drag mode, its active choice is olive. */
export function Segment<T extends string>({ label, value, onChange, items, accent, size = 'sm', tabs }: {
  label: string; value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode; title?: string }[]; accent?: boolean;
  /** md: 32px targets, for the ribbon. */
  size?: 'sm' | 'md';
  /**
   * Set: a tablist instead of a radiogroup, with this id prefix. Tab x is `${tabs}-tab-x` and controls the tabpanel
   * `${tabs}-panel-x`, which the caller renders.
   */
  tabs?: string;
}) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = items.findIndex((x) => x.id === value);
    const next = (i + step + items.length) % items.length;
    onChange(items[next].id);
    (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div role={tabs ? 'tablist' : 'radiogroup'} aria-label={label} onKeyDown={onKey} className="flex gap-0.5 rounded-md bg-muted p-0.5">
      {items.map((it) => {
        const on = value === it.id;
        const a11y = tabs
          ? { role: 'tab', 'aria-selected': on, id: `${tabs}-tab-${it.id}`, 'aria-controls': `${tabs}-panel-${it.id}` }
          : { role: 'radio', 'aria-checked': on };
        return (
          <button key={it.id} type="button" {...a11y} tabIndex={on ? 0 : -1} title={it.title} onClick={() => onChange(it.id)}
            className={`${base} ${size === 'md' ? 'h-8 min-w-8 px-2' : 'h-6 px-2.5'} ${on ? (accent ? 'bg-brand text-surface' : 'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]') : 'text-ink-2 hover:bg-surface/60 hover:text-ink'}`}>
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

/** What this step asks of the viewer, as a small floating chip with an X (narrow screens; wider ones show it in the top bar). */
export function StepHintChip({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div className="pointer-events-auto flex max-w-[min(420px,100%)] items-start gap-1.5 rounded-lg border border-line bg-surface/95 py-1.5 pl-2.5 pr-1 text-xs leading-5 text-ink-2 shadow-float backdrop-blur-sm">
      <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtext" />
      <p className="line-clamp-2 min-w-0 flex-1" title={text}>{text}</p>
      <button type="button" onClick={onDismiss} aria-label={t('ws.hideHint')} title={t('ws.hideHint')}
        className="-my-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-subtext hover:bg-muted hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-brand"><X aria-hidden className="h-3.5 w-3.5" /></button>
    </div>
  );
}

/**
 * Type of a version, before its name: "2D" (layout, neutral) or "3D" (products, accent). dark: on the ink-coloured
 * canvas pills. The tooltip and screen readers get the whole word ("2D layout version").
 */
export function VersionBadge({ kind, dark = false }: { kind: '2d' | '3d' | null; dark?: boolean }) {
  if (!kind) return null;
  const three = kind === '3d';
  const Icon = three ? Box : LayoutGrid;
  const tone = dark ? (three ? 'bg-accent-soft text-accent-text' : 'bg-surface/20 text-surface') : three ? 'bg-accent-soft text-accent-text' : 'bg-muted text-ink-2';
  return (
    <span title={t(three ? 'ws.ver.kind3d' : 'ws.ver.kind2d')}
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded px-1.5 text-[10px] font-bold leading-none tracking-wide ${tone}`}>
      <Icon aria-hidden className="h-3 w-3" />
      <span aria-hidden>{t(three ? 'ws.ver.badge3d' : 'ws.ver.badge2d')}</span>
      <span className="sr-only">{t(three ? 'ws.ver.kind3d' : 'ws.ver.kind2d')}</span>
    </span>
  );
}
