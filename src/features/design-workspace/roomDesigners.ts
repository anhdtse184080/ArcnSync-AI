// No '@/' imports here: unit-tested with node --test (roomDesigners.test.ts).
import { initials } from '../../components/ui/status.ts';
import { roomSize } from './rooms.ts';
import type { RoomInfo } from './rooms.ts';

/** The designer in charge of a room, as the homeowner sees them: id and full name, nothing else. */
export interface Designer { id: string; name: string }
export interface DesignerLegendRow { designer: Designer; roomIds: string[]; count: number }

/**
 * Who is in charge of each room (GET /projects/:id/room-assignments, readable by the homeowner), and the legend of the
 * rooms passed (the floor on screen). Rules, same as the backend after Unassign / Remove member:
 * - a room nobody is assigned to belongs to the Lead;
 * - a room still assigned to someone who is no longer on the team (`members` given) belongs to the Lead.
 * Rooms without a room_id (older versions, unnamed areas) have no owner and are left out. No Lead and no
 * assignment: no owner either.
 */
export function roomDesigners(
  rooms: readonly Pick<RoomInfo, 'room_id'>[],
  assignments: readonly { roomId: string; designerId: string; designerName: string }[],
  lead: Designer | null,
  members?: readonly Designer[],
): { byRoom: Map<string, Designer>; legend: DesignerLegendRow[] } {
  const onTeam = (id: string) => !members || id === lead?.id || members.some((m) => m.id === id);
  const assigned = new Map(assignments.map((a) => [a.roomId, a]));
  const byRoom = new Map<string, Designer>();
  const rows = new Map<string, DesignerLegendRow>();
  for (const r of rooms) {
    if (!r.room_id || byRoom.has(r.room_id)) continue;
    const a = assigned.get(r.room_id);
    const who = a && onTeam(a.designerId) ? { id: a.designerId, name: a.designerName } : lead;
    if (!who) continue;
    byRoom.set(r.room_id, who);
    const row = rows.get(who.id) ?? { designer: who, roomIds: [], count: 0 };
    row.roomIds.push(r.room_id);
    row.count += 1;
    rows.set(who.id, row);
  }
  return { byRoom, legend: [...rows.values()] };
}

/** Given name for a chip: the last word of a Vietnamese full name ("Trần Minh Khoa" → "Khoa"). */
export const shortName = (name: string) => name.trim().split(/\s+/).pop() ?? '';
/** "TM · Khoa": the avatar letters (avatarLabels, else initials) and the given name. */
export const chipText = (name: string, label?: string) => `${label ?? initials(name)} · ${shortName(name)}`;

/** Plan chip size in DXF metres: font, avatar circle and padding (Plan2D draws it with the same numbers). */
export const CHIP = { font: 0.13, circle: 0.2, pad: 0.06, gap: 0.04, height: 0.26, below: 0.2 } as const;
/** Width of the chip of this short name, metres (about 0.55 em per character). */
export const chipWidth = (short: string) => CHIP.pad * 2 + CHIP.circle + CHIP.gap + short.length * CHIP.font * 0.55;

/**
 * The chip fits under the room's name: the room's box (its outline, else a square of its area) is wider than the chip
 * with a margin, and tall enough for the name and the chip.
 */
export function chipFits(room: Pick<RoomInfo, 'boundary' | 'area'>, short: string): boolean {
  const size = roomSize(room as RoomInfo);
  const w = size?.w ?? Math.sqrt(Math.max(room.area, 0)), d = size?.d ?? w;
  return w >= chipWidth(short) + 0.2 && d >= CHIP.below + CHIP.height + 0.6;
}
