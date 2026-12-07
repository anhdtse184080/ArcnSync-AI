import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight, PanelLeftClose } from 'lucide-react';
import { t } from '@/i18n';
import type { RoomInfo } from './rooms';
import type { Floor } from './types';
import { CountBadge } from './wsUi';
import { iconBtn } from './wsClasses';

interface Props {
  floors: Floor[];
  floorId: string;
  onFloor: (id: string) => void;
  /** Rooms of the current floor. */
  rooms: RoomInfo[];
  roomKey: string | null;
  onRoom: (key: string | null) => void;
  /** Open comments per floor id and per room key, shown as badges. */
  floorCounts: Record<string, number>;
  roomCounts: Record<string, number>;
  /** Products: items with a product / items the viewer may choose for, per room; null = not counted. */
  roomChosen?: (room: RoomInfo) => { done: number; total: number } | null;
  /** Extra line under a room name. */
  roomMeta?: (room: RoomInfo) => ReactNode;
  /** Control beside the room row: the designer in charge. */
  roomAction?: (room: RoomInfo) => ReactNode;
  /** Member: their own rooms (room ids), listed first with a dot. */
  mineIds?: readonly string[];
  /** Homeowner (no tab strip): the rail's collapse button, in this header. */
  onCollapse?: () => void;
  /** Rooms (room ids) of the designer picked in the "Show designers" legend: a soft ring around their rows. */
  highlightIds?: readonly string[];
}

/** Row of the tree: the selected room gets the olive soft fill and a 2px bar on its left edge. */
const row = (on: boolean) => `relative flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-brand ${on
  ? 'bg-brand-soft font-semibold text-brand before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-brand'
  : 'text-ink-2 hover:bg-muted hover:text-ink'}`;

/** Floors → Rooms. Clicking a room zooms the 2D/3D view to it; clicking it again clears the selection. */
export function FloorRoomTree({ floors, floorId, onFloor, rooms, roomKey, onRoom, floorCounts, roomCounts, roomChosen, roomMeta, roomAction, mineIds, onCollapse, highlightIds }: Props) {
  const sorted = [...floors].sort((a, b) => a.level - b.level);
  const multi = sorted.length > 1;
  const isMine = (r: RoomInfo) => !!mineIds && !!r.room_id && mineIds.includes(r.room_id);
  // stable: own rooms first, each part in drawing order
  const shown = mineIds ? [...rooms.filter(isMine), ...rooms.filter((r) => !isMine(r))] : rooms;

  const roomList = (
    <ul className={`space-y-0.5 ${multi ? 'ml-3 border-l border-line pl-2' : ''}`}>
      {!rooms.length && <li className="px-2 py-1.5 text-xs text-subtext">{t('ws.noRooms')}</li>}
      {shown.map((r) => {
        const on = r.key === roomKey;
        return (
          <li key={r.key} className={`flex min-w-0 items-center gap-1 rounded-md ${r.room_id && highlightIds?.includes(r.room_id) ? 'bg-brand-soft/40 ring-1 ring-inset ring-brand/40' : ''}`}>
            <button type="button" aria-pressed={on} onClick={() => onRoom(on ? null : r.key)}
              className={row(on)}>
              {/* the name keeps its width: the area is cut first */}
              <span className="min-w-0 flex-auto">
                <span className="flex min-w-0 items-center gap-1.5">
                  {isMine(r) && <span role="img" aria-label={t('ws.myRoom')} title={t('ws.myRoom')} className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />}
                  <span className="truncate" title={r.name}>{r.name}</span>
                </span>
                {roomMeta?.(r)}
              </span>
              {(() => {
                const c = roomChosen?.(r);
                return c && c.total > 0
                  ? <span title={t('ws.roomChosen', c)} className={`shrink-0 text-[11px] tabular-nums ${c.done === c.total ? 'text-brand' : on ? 'text-brand' : 'text-subtext'}`}>{c.done}/{c.total}</span>
                  : <span title={t('ws.area', { n: r.area })} className={`min-w-0 shrink-[8] truncate text-[11px] tabular-nums ${on ? 'text-brand' : 'text-subtext'}`}>{t('ws.area', { n: r.area })}</span>;
              })()}
              <CountBadge n={roomCounts[r.key]} />
            </button>
            {roomAction && <span className="flex shrink-0 items-center gap-0.5">{roomAction(r)}</span>}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line pl-3 pr-1">
        <h2 className="truncate text-[13px] font-semibold text-ink">{multi ? t('ws.floorsRooms') : t('ws.rooms')}</h2>
        {onCollapse && (
          <button type="button" onClick={onCollapse} aria-label={t('ws.collapsePanel')} title={t('ws.collapsePanel')} className={iconBtn}>
            <PanelLeftClose aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav aria-label={t('ws.floorsRooms')} className="min-h-0 flex-1 overflow-y-auto p-2">
        {!multi ? roomList : (
          <ul className="space-y-1">
            {sorted.map((f) => {
              const open = f.id === floorId;
              return (
                <li key={f.id}>
                  <button type="button" aria-expanded={open} onClick={() => onFloor(f.id)}
                    className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-brand ${open ? 'text-ink' : 'text-ink-2 hover:bg-muted hover:text-ink'}`}>
                    {open ? <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0 text-subtext" /> : <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-subtext" />}
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <CountBadge n={floorCounts[f.id]} />
                  </button>
                  {open && <div className="mt-0.5">{roomList}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </div>
  );
}
