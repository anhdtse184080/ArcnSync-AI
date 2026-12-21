// No '@/' imports: unit-tested with node --test.
import type { Pt } from './types';

/** An edge of a sunken floor: against a wall, the step up to the room, or the doorway's far side (nothing to draw). */
export interface PitEdge { a: Pt; b: Pt; kind: 'wall' | 'step' | 'sill' }
export interface Pit {
  /** The outline, counter-clockwise, run on through the wall at every lowered door. */
  loop: Pt[];
  /** One per point of `loop`. */
  edges: PitEdge[];
  /** Doors (by index) that stand on the sunken floor. */
  lowered: number[];
}
export interface PitDoor { x: number; y: number; rotation: number; width: number; thickness: number }

/** How far the floor slab stands out of the outer walls, metres: a lowered doorway is cut through that too. */
const SLAB_OVERHANG = 0.05;

const area = (l: readonly Pt[]) => l.reduce((s, [x1, y1], i) => { const [x2, y2] = l[(i + 1) % l.length]; return s + x1 * y2 - x2 * y1; }, 0) / 2;
export const inPoly = ([x, y]: Pt, l: readonly Pt[]) => {
  let inside = false;
  for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
    const [xi, yi] = l[i], [xj, yj] = l[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/**
 * A slab (outline and holes) with the sunken floors cut out of it. One in the middle is a hole; one that reaches the
 * slab's side, where the front door is, is a notch in the outline: a hole there would leave a sliver of slab across
 * the door. Notches are cut into rectangular slabs, the ones drawn under the walls.
 */
export function cutPits(slab: readonly Pt[], pits: readonly (readonly Pt[])[]): { outline: Pt[]; holes: Pt[][] } {
  const xs = slab.map((p) => p[0]), ys = slab.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const rect = slab.length === 4 && Math.abs(Math.abs(area(slab)) - (x1 - x0) * (y1 - y0)) < 1e-9;
  const holes: Pt[][] = [], notches: { side: number; at: number; path: Pt[] }[] = [];
  // sides of the rectangle, counter-clockwise from the bottom: which points lie on it, and how far along it they are
  const sides = [
    { on: (p: Pt) => p[1] === y0, t: (p: Pt) => p[0] }, { on: (p: Pt) => p[0] === x1, t: (p: Pt) => p[1] },
    { on: (p: Pt) => p[1] === y1, t: (p: Pt) => -p[0] }, { on: (p: Pt) => p[0] === x0, t: (p: Pt) => -p[1] },
  ];
  for (const pit of pits) {
    const l = (area(pit) >= 0 ? [...pit] : [...pit].reverse()).map(([x, y]): Pt => [Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y))]);
    if (Math.abs(area(l)) < 1e-6) continue; // beside this slab
    const n = l.length;
    const cut = rect ? sides.flatMap(({ on, t }, side) => l.flatMap((p, i) => (on(p) && on(l[(i + 1) % n]) && t(l[(i + 1) % n]) - t(p) > 1e-6 ? [{ side, i, at: t(p) }] : [])))[0] : undefined;
    // round the pit the other way, from the start of the shared stretch to its end
    if (cut) notches.push({ side: cut.side, at: cut.at, path: l.map((_, k) => l[(cut.i - k + n) % n]) });
    else holes.push(l);
  }
  if (!notches.length) return { outline: [...slab], holes };
  const corners: Pt[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return { outline: corners.flatMap((c, side) => [c, ...notches.filter((q) => q.side === side).sort((p, q) => p.at - q.at).flatMap((q) => q.path)]), holes };
}

/**
 * A sunken floor (a genkan: the low step inside the front door where shoes come off) made ready to draw.
 * A door on its edge with no room behind it, i.e. the front door, stands on the low floor; a door to another room
 * keeps that room's level.
 */
export function sunkenPit(outline: readonly Pt[], doors: readonly PitDoor[], rooms: readonly (readonly Pt[])[]): Pit {
  const l = area(outline) >= 0 ? [...outline] : [...outline].reverse();
  const indoors = (p: Pt) => rooms.some((r) => inPoly(p, r));
  const edges: PitEdge[] = [], lowered: number[] = [];
  l.forEach((a, i) => {
    const b = l[(i + 1) % l.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) return;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    // t along the edge, k out of the pit
    const at = (t: number, k = 0): Pt => [a[0] + ux * t + uy * k, a[1] + uy * t - ux * k];
    const kind = indoors(at(len / 2, 0.05)) ? 'step' : 'wall';
    const gaps = doors.flatMap((d, di) => {
      const dx = d.x - a[0], dy = d.y - a[1], t = dx * ux + dy * uy, out = dx * uy - dy * ux;
      if (Math.abs(Math.cos(d.rotation) * ux + Math.sin(d.rotation) * uy) < 0.9 || t < 0 || t > len) return [];
      if (out < 0 || out > d.thickness / 2 + 0.1 || indoors(at(t, out + d.thickness / 2 + 0.15))) return [];
      lowered.push(di);
      return [{ from: Math.max(0, t - d.width / 2), to: Math.min(len, t + d.width / 2), out: out + d.thickness / 2 + SLAB_OVERHANG }];
    }).sort((p, q) => p.from - q.from);
    let from = 0;
    for (const g of gaps) {
      if (g.from - from > 1e-6) edges.push({ a: at(from), b: at(g.from), kind });
      edges.push({ a: at(g.from), b: at(g.from, g.out), kind: 'wall' }, { a: at(g.from, g.out), b: at(g.to, g.out), kind: 'sill' }, { a: at(g.to, g.out), b: at(g.to), kind: 'wall' });
      from = g.to;
    }
    if (len - from > 1e-6) edges.push({ a: at(from), b, kind });
  });
  return { loop: edges.map((e) => e.a), edges, lowered };
}
