import type { ReactNode } from 'react';
import { MousePointerClick } from 'lucide-react';
import { t } from '@/i18n';
import { Segment } from './wsUi';

export type InspectorMode = 'room' | 'item';

/** The floor's rooms with their areas, to pick one (homeowner at Layout, nothing selected). */
export function RoomList({ rooms, onPick }: { rooms: { key: string; name: string; area: number }[]; onPick: (key: string) => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <h3 className="shrink-0 px-4 pb-1 pt-3 text-[13px] font-medium text-ink-2">{t('ws.roomsOnFloor')}</h3>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {!rooms.length && <li className="px-2 py-4 text-center text-sm text-subtext">{t('ws.noRooms')}</li>}
        {rooms.map((r) => (
          <li key={r.key}>
            <button type="button" onClick={() => onPick(r.key)}
              className="flex min-h-8 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-[13px] text-ink transition-colors hover:bg-canvas focus-visible:outline-2 focus-visible:outline-brand">
              <span className="min-w-0 truncate">{r.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-subtext">{t('ws.area', { n: r.area })}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Shown in place of a selection: an icon and what to do. */
export function InspectorEmpty() {
  return (
    <div className="mx-3 mt-3 flex items-start gap-3 rounded-lg border border-dashed border-line-strong bg-canvas px-3 py-3">
      <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand"><MousePointerClick className="h-4 w-4" /></span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-ink">{t('ws.inspectorEmpty')}</span>
        <span className="block text-xs text-subtext">{t('ws.inspectorEmptyHint')}</span>
      </span>
    </div>
  );
}

/**
 * Right column: the Inspector of what is selected. Room shows the room (or the whole floor) and its items, Item the
 * selected item's product and alternatives. The switch is only there when the stage has an Item view (Products).
 */
export function InspectorPanel({ mode, onMode, hasItemView, empty, room, item, pulse, footer }: {
  mode: InspectorMode;
  onMode: (m: InspectorMode) => void;
  hasItemView: boolean;
  /** Nothing selected on the plan: no room, no item. */
  empty: boolean;
  room: ReactNode;
  item: ReactNode;
  /** Bumped when an item just changed: a short highlight over the panel's top (no animation in the canvas). */
  pulse: number;
  footer?: ReactNode;
}) {
  const shown = hasItemView ? mode : 'room';
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <h2 className="text-[13px] font-semibold text-ink">{t('ws.inspector')}</h2>
        {hasItemView && (
          <Segment<InspectorMode> size="md" label={t('ws.inspector')} value={shown} onChange={onMode}
            items={[{ id: 'room', label: t('ws.tabRoom') }, { id: 'item', label: t('ws.tabItem') }]} />
        )}
      </div>
      {pulse > 0 && <span key={pulse} aria-hidden className="ws-pulse pointer-events-none absolute inset-x-2 top-12 h-24 rounded-lg" />}
      <div key={shown} className="ws-fade-in flex min-h-0 flex-1 flex-col">
        {shown === 'room' && empty && <InspectorEmpty />}
        <div className="min-h-0 flex-1 overflow-hidden">{shown === 'room' ? room : item}</div>
      </div>
      {footer}
    </div>
  );
}
