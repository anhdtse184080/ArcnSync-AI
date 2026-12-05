import type { KeyboardEvent, ReactNode } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { t } from '@/i18n';
import type { LeftTab } from './logic';
import { CountBadge } from './wsUi';
import { ribbonBtn } from './wsClasses';

export interface RailTab { id: LeftTab; label: string; icon: ReactNode; badge?: number; /** false: greyed, does nothing; reason = i18n key for the tooltip. */ enabled?: boolean; reason?: string }

/**
 * Left rail: a strip of icon tabs (Floors & rooms, Library, AI) and the open tab's panel. Collapsed, only the strip
 * stays; picking a tab opens it again. A tab this step does not offer stays in place, greyed, and says why.
 * Every panel stays mounted (the AI tab keeps its history), only the open one shows.
 */
export function LeftRail({ tabs, value, onChange, collapsed, onCollapsed, panels }: {
  tabs: RailTab[];
  value: LeftTab;
  onChange: (tab: LeftTab) => void;
  collapsed: boolean;
  /** null: the rail can't collapse (below 1024px it is a drawer). */
  onCollapsed: ((v: boolean) => void) | null;
  panels: Partial<Record<LeftTab, ReactNode>>;
}) {
  const usable = tabs.filter((x) => x.enabled !== false);
  const pick = (id: LeftTab) => { onChange(id); if (collapsed) onCollapsed?.(false); };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step || !usable.length) return;
    e.preventDefault();
    const i = usable.findIndex((x) => x.id === value);
    const next = usable[(i + step + usable.length) % usable.length];
    pick(next.id);
    (e.currentTarget.querySelector<HTMLElement>(`[data-tab="${next.id}"]`))?.focus();
  };
  // one tab (the homeowner): no strip and no gutter, the panel fills the rail and holds its own collapse button
  if (tabs.length === 1) return <div hidden={collapsed} className="h-full min-h-0 bg-surface">{panels[tabs[0].id]}</div>;
  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-canvas py-2">
        <div role="tablist" aria-label={t('ws.rail')} aria-orientation="vertical" onKeyDown={onKey} className="flex flex-col items-center gap-1">
          {tabs.map((tb) => {
            const off = tb.enabled === false;
            const on = tb.id === value && !collapsed;
            const tip = off && tb.reason ? `${tb.label} · ${t(tb.reason)}` : tb.label;
            return (
              <button key={tb.id} data-tab={tb.id} type="button" role="tab" id={`rail-tab-${tb.id}`} aria-controls={off ? undefined : `rail-panel-${tb.id}`}
                aria-selected={tb.id === value} aria-disabled={off || undefined} tabIndex={tb.id === value ? 0 : -1} aria-label={tip} title={tip}
                onClick={off ? undefined : () => (on && onCollapsed ? onCollapsed(true) : pick(tb.id))} className={`${ribbonBtn(on)} relative h-9 w-9`}>
                {tb.icon}
                <CountBadge n={tb.badge} className="absolute -right-1 -top-1" />
              </button>
            );
          })}
        </div>
        {onCollapsed && (
          <button type="button" onClick={() => onCollapsed(!collapsed)} aria-expanded={!collapsed}
            aria-label={t(collapsed ? 'ws.railExpand' : 'ws.railCollapse')} title={t(collapsed ? 'ws.railExpand' : 'ws.railCollapse')}
            className={`${ribbonBtn()} mt-auto h-9 w-9 text-subtext`}>
            {collapsed ? <PanelLeftOpen aria-hidden className="h-4 w-4" /> : <PanelLeftClose aria-hidden className="h-4 w-4" />}
          </button>
        )}
      </div>
      <div hidden={collapsed} className="min-h-0 min-w-0 flex-1 bg-surface">
        {usable.map((tb) => (
          <div key={tb.id} id={`rail-panel-${tb.id}`} role="tabpanel" aria-labelledby={`rail-tab-${tb.id}`}
            hidden={tb.id !== value} className="ws-fade-in h-full min-h-0">
            {panels[tb.id]}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Library tab: the catalog opens on the selected item's category (the drawer is tied to one item, so it is not
 * embedded here). With nothing selected it says how to get there.
 */
export function LibraryPanel({ item, onBrowse }: {
  /** The selected item: its name and category; category null = unidentified. */
  item: { name: string; category: string | null } | null;
  onBrowse: (() => void) | null;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center border-b border-line px-3">
        <h2 className="text-[13px] font-semibold text-ink">{t('ws.tabLibrary')}</h2>
      </div>
      <div className="space-y-3 p-3 text-[13px]">
        {!item ? <p className="text-subtext">{t('ws.libraryEmpty')}</p> : !item.category || !onBrowse ? (
          <p className="text-subtext">{t('ws.libraryUnknown')}</p>
        ) : (
          <>
            <div className="rounded-lg border border-line bg-canvas p-3">
              <p className="text-xs text-subtext">{t('ws.libraryFor', { name: item.name })}</p>
              <p className="mt-0.5 font-semibold text-ink">{item.category}</p>
            </div>
            <button type="button" onClick={onBrowse}
              className="inline-flex h-8 w-full items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink transition-[background-color,transform] duration-150 hover:bg-canvas active:translate-y-px focus-visible:outline-2 focus-visible:outline-brand">
              {t('ws.browseCatalog')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
