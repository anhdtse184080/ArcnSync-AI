import type { DiffKind } from './logic';
import { getRoomBoundary, pointInLoop } from './rooms.ts';
import type { DesignElement, Pt, SceneJson, VersionComparison } from './types';

/** Moves under this (mm) are noise from re-drawing, not a change worth an arrow. */
export const MOVE_MIN_MM = 5;
/** Turns under this (degrees) are noise too. */
const TURN_MIN_DEG = 0.5;

/** One numbered change between two versions of a floor: what the plan draws and the change list shows. */
export interface ChangeMark {
  /** 1, 2, 3… in reading order (top-left first), the same number on both halves and in the list. */
  n: number;
  kind: DiffKind;
  /** A move with no real shift that only turned. Drawn with an arc instead of an arrow. */
  turnedOnly: boolean;
  /** Item id on the left (older) version, when it exists there. */
  fromId: string | null;
  /** Item id on the right (newer) version, when it exists there. */
  toId: string | null;
  name: string;
  room: string | null;
  /** Where the item is now (or was, when removed), DXF metres. */
  at: { x: number; y: number };
  /** Where it was, for a move. */
  from: { x: number; y: number } | null;
  /** Shift in mm, rounded; 0 when under MOVE_MIN_MM. */
  dx: number;
  dy: number;
  /** Turn in degrees, -180..180, 0 when none. */
  turn: number;
  /** Rotation before and after (degrees), for drawing the turn. */
  rotFrom: number;
  rotTo: number;
  /** Footprint before → after (mm), when it changed. */
  size: { from: [number, number]; to: [number, number] } | null;
  /** Product before → after (Products stage), when it changed. */
  product: { from: string | null; to: string | null } | null;
  /** Footprint of the item now, metres, for the arc radius. */
  radius: number;
}

const turnOf = (a: number, b: number) => {
  let d = ((b - a) % 360 + 540) % 360 - 180;
  if (Math.abs(d) < TURN_MIN_DEG) d = 0;
  return Math.round(d * 10) / 10;
};

/** Number badges pushed apart until none is closer than gap to another (same order, same unit): a lamp over its table keeps both numbers readable. */
export function spreadBadges(points: { x: number; y: number }[], gap: number): { x: number; y: number }[] {
  const out = points.map((p) => ({ x: p.x, y: p.y }));
  for (let pass = 0; pass < 20; pass++) {
    let clean = true;
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (len >= gap - 1e-6) continue;
      clean = false;
      // on the same spot: side by side
      const ux = len > 1e-6 ? dx / len : 1, uy = len > 1e-6 ? dy / len : 0, push = (gap - len) / 2;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
    }
    if (clean) break;
  }
  return out;
}

/** The room a point is in, or null. */
export function roomAt(scene: SceneJson, p: { x: number; y: number }): SceneJson['rooms'][number] | null {
  for (const r of scene.rooms) {
    const loop = getRoomBoundary(scene, r);
    if (loop && pointInLoop([p.x, p.y] as Pt, loop)) return r;
  }
  return null;
}

/**
 * The backend comparison turned into numbered marks with positions: arrows for moves (ΔX / ΔY in mm), arcs for turns,
 * old → new product for swaps. Items are found by id in the two versions' element lists; a row whose item is missing
 * there (another floor) is left out.
 */
export function changeMarks(diff: VersionComparison, a: DesignElement[], b: DesignElement[], scene: SceneJson): ChangeMark[] {
  const byA = new Map(a.map((e) => [e.id, e])), byB = new Map(b.map((e) => [e.id, e]));
  const out: Omit<ChangeMark, 'n'>[] = [];
  const base = (kind: DiffKind, from: DesignElement | undefined, to: DesignElement | undefined): Omit<ChangeMark, 'n'> | null => {
    const e = to ?? from;
    if (!e) return null;
    const at = { x: e.position.x, y: e.position.y };
    return {
      kind, turnedOnly: false, fromId: from?.id ?? null, toId: to?.id ?? null, name: e.name, room: roomAt(scene, at)?.name ?? null, at, from: null,
      dx: 0, dy: 0, turn: 0, rotFrom: from?.position.rotation_deg ?? e.position.rotation_deg, rotTo: e.position.rotation_deg,
      size: from && to && (from.width_mm !== to.width_mm || from.depth_mm !== to.depth_mm) ? { from: [from.width_mm, from.depth_mm], to: [to.width_mm, to.depth_mm] } : null,
      product: from && to && (from.product?.id ?? null) !== (to.product?.id ?? null) ? { from: from.product?.name ?? null, to: to.product?.name ?? null } : null,
      radius: Math.max(e.width_mm, e.depth_mm) / 2000,
    };
  };
  for (const r of diff.added) { const m = base('added', undefined, byB.get(r.id)); if (m) out.push(m); }
  for (const r of diff.removed) { const m = base('removed', byA.get(r.id), undefined); if (m) out.push(m); }
  for (const r of diff.moved) {
    const f = byA.get(r.from.id), to = byB.get(r.to.id);
    const m = base('moved', f, to);
    if (!m || !f || !to) continue;
    const dx = Math.round((to.position.x - f.position.x) * 1000), dy = Math.round((to.position.y - f.position.y) * 1000);
    const shifted = Math.hypot(dx, dy) >= MOVE_MIN_MM;
    m.dx = shifted ? dx : 0;
    m.dy = shifted ? dy : 0;
    m.turn = turnOf(f.position.rotation_deg, to.position.rotation_deg);
    m.from = shifted ? { x: f.position.x, y: f.position.y } : null;
    m.turnedOnly = !shifted && m.turn !== 0;
    out.push(m);
  }
  // the same item can be moved and changed at once: one mark per item, the move wins (it carries the product too)
  for (const r of diff.replaced) {
    if (out.some((o) => o.toId === r.to.id)) continue;
    const m = base('replaced', byA.get(r.from.id), byB.get(r.to.id));
    if (m) out.push(m);
  }
  for (const r of diff.overrides_changed) {
    if (out.some((o) => o.toId === r.to.id)) continue;
    const m = base('changed', byA.get(r.from.id), byB.get(r.to.id));
    if (m) out.push(m);
  }
  // reading order: top to bottom, then left to right, in rows of half a metre
  out.sort((p, q) => Math.round(q.at.y * 2) - Math.round(p.at.y * 2) || p.at.x - q.at.x);
  return out.map((m, i) => ({ ...m, n: i + 1 }));
}

/**
 * After a new layout is approved, Products starts again with nothing picked: every item "lost" its product. That is work
 * still to do, not a change to the design, so those marks go and the caller says how many items it is.
 */
export function withoutUnchosen(marks: ChangeMark[]): { marks: ChangeMark[]; unchosen: number } {
  const open = (m: ChangeMark) => !!m.product && !m.product.to;
  return {
    marks: marks.filter((m) => !(m.kind === 'replaced' && open(m) && !m.size)).map((m) => (open(m) ? { ...m, product: null } : m)),
    unchosen: marks.filter(open).length,
  };
}

/** Changes that read the same (four chairs given one product, in one room): one number and one line in the list. */
export interface ChangeGroup {
  n: number;
  kind: DiffKind;
  name: string;
  room: string | null;
  detail: string;
  /** Their `n` is the group's. */
  marks: ChangeMark[];
  /** Smaller items that went along with these (the chairs of a table, the nightstands of a bed): no number of their own. */
  members: ChangeMark[];
}

/** Items closer than this (metres) stand together. */
const SET_GAP = 0.3;

/** How far apart two footprints are (metres, 0 when they touch or overlap). Along the sides only: never more than the real distance. */
function gapBetween(a: DesignElement, b: DesignElement): number {
  const box = (e: DesignElement) => {
    const r = (e.position.rotation_deg * Math.PI) / 180;
    return { x: e.position.x, y: e.position.y, u: [Math.cos(r), Math.sin(r)], v: [-Math.sin(r), Math.cos(r)], w: e.width_mm / 2000, d: e.depth_mm / 2000 };
  };
  const p = box(a), q = box(b);
  const reach = (o: typeof p, n: number[]) => Math.abs(o.u[0] * n[0] + o.u[1] * n[1]) * o.w + Math.abs(o.v[0] * n[0] + o.v[1] * n[1]) * o.d;
  return Math.max(0, ...[p.u, p.v, q.u, q.v].map((n) => Math.abs((q.x - p.x) * n[0] + (q.y - p.y) * n[1]) - reach(p, n) - reach(q, n)));
}

/**
 * Furniture moved as a set: a small item that stands by the same bigger one before and after belongs to it. Only plain
 * moves join: a new product or size keeps its own line. Returns member item id → leader item id (ids on the right).
 */
export function movedSets(marks: ChangeMark[], a: DesignElement[], b: DesignElement[]): Map<string, string> {
  const byA = new Map(a.map((e) => [e.id, e])), byB = new Map(b.map((e) => [e.id, e]));
  const area = (e: DesignElement) => e.width_mm * e.depth_mm;
  const items = marks.flatMap((m) => {
    const was = byA.get(m.fromId ?? ''), now = byB.get(m.toId ?? '');
    return m.kind === 'moved' && was && now ? [{ m, was, now }] : [];
  }).sort((p, q) => area(q.now) - area(p.now));
  const sets = new Map<string, string>(), leaders: typeof items = [];
  for (const it of items) {
    const lead = it.m.product || it.m.size ? undefined : leaders.find((l) => l.m.room === it.m.room && area(l.now) >= area(it.now) * 1.5
      && gapBetween(l.was, it.was) <= SET_GAP && gapBetween(l.now, it.now) <= SET_GAP);
    if (lead) sets.set(it.now.id, lead.now.id);
    else leaders.push(it);
  }
  return sets;
}

/** Marks put together by room, then by what they say, numbered in that order. Rooms keep the order of the marks; no room comes last. */
export function groupMarks(marks: ChangeMark[], nameOf: (m: ChangeMark) => string, detailOf: (m: ChangeMark) => string, sets?: Map<string, string>): ChangeGroup[] {
  const rooms = new Map<string | null, Map<string, ChangeGroup>>();
  const leadOf = (m: ChangeMark) => sets?.get(m.toId ?? '');
  for (const m of marks) {
    if (leadOf(m)) continue;
    const name = nameOf(m), detail = detailOf(m), key = JSON.stringify([m.kind, name, detail]);
    const inRoom = rooms.get(m.room) ?? rooms.set(m.room, new Map()).get(m.room)!;
    const g = inRoom.get(key);
    if (g) g.marks.push(m);
    else inRoom.set(key, { n: 0, kind: m.kind, name, room: m.room, detail, marks: [m], members: [] });
  }
  const all = [...rooms.values()].flatMap((r) => [...r.values()]);
  for (const m of marks) {
    const lead = leadOf(m);
    if (lead) all.find((g) => g.marks.some((x) => x.toId === lead))?.members.push(m);
  }
  const order = [...rooms.keys()].sort((a, b) => Number(a === null) - Number(b === null));
  return order.flatMap((r) => [...rooms.get(r)!.values()]).map((g, i) => ({ ...g, n: i + 1, marks: g.marks.map((m) => ({ ...m, n: i + 1 })), members: g.members.map((m) => ({ ...m, n: i + 1 })) }));
}

const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
/** "ΔX +320 · ΔY −150 mm", or '' when it did not shift. */
export const shiftText = (m: Pick<ChangeMark, 'dx' | 'dy'>) => (m.dx || m.dy ? `ΔX ${signed(m.dx)} · ΔY ${signed(m.dy)} mm` : '');
/** "+90°" (counter-clockwise), "180°" (no way round is shorter), or '' when it did not turn. */
export const turnText = (m: Pick<ChangeMark, 'turn'>) => (!m.turn ? '' : Math.abs(m.turn) === 180 ? '180°' : `${signed(m.turn)}°`);

const csvCell = (v: string | number | null) => {
  const s = v == null ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const mm = (v: number | undefined) => (v == null ? '' : Math.round(v * 1000));

/** The change list as CSV (UTF-8 with BOM, so Excel reads accents): one row per mark, coordinates in mm. */
export function changesCsv(marks: ChangeMark[], kindLabel: (k: DiffKind) => string): string {
  const head = ['#', 'Change', 'Item', 'Room', 'Old X (mm)', 'Old Y (mm)', 'New X (mm)', 'New Y (mm)', 'ΔX (mm)', 'ΔY (mm)', 'Turn (°)', 'Old size (mm)', 'New size (mm)', 'Old product', 'New product'];
  const rows = marks.map((m) => {
    const old = m.from ?? (m.kind === 'added' ? null : m.at);
    const now = m.kind === 'removed' ? null : m.at;
    return [m.n, kindLabel(m.kind), m.name, m.room, mm(old?.x), mm(old?.y), mm(now?.x), mm(now?.y), m.dx || '', m.dy || '', m.turn || '',
      m.size ? m.size.from.join('×') : '', m.size ? m.size.to.join('×') : '', m.product?.from ?? '', m.product?.to ?? ''];
  });
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** A change as the 3D view draws it: on the floor of the version on the right, positions in DXF metres. */
/** Space an item takes in 3D. x, y: plan; z: its underside over the floor; metres, degrees. */
export interface ItemBox { x: number; y: number; z: number; rot: number; w: number; d: number; h: number }

export interface Change3D {
  n: number;
  color: string;
  /** Item on the right, outlined while picked (null: removed). */
  toId: string | null;
  at: { x: number; y: number };
  /** Old place of a move: arrow on the floor from there. */
  from: { x: number; y: number } | null;
  /** Turn, degrees: arc on the floor around the item. r: metres. */
  turn: { from: number; to: number; r: number } | null;
  /** Old footprint (removed or moved): a faint block where the item was. */
  ghost: ItemBox | null;
  /** Top of the item over the floor (metres): the floating label sits over it. */
  top: number;
  /** Floating text after the number: only on the picked change, the others are just a number. */
  label: string;
  active: boolean;
  /** Another change is picked: this one steps back. */
  dim?: boolean;
}
