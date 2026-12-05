// No '@/' imports: unit-tested with node --test.
import type { Pt, SceneJson } from './types';

/** Stair flights are drawn with this many steps: a sketch of the stair, not its real treads. */
export const STAIR_STEPS = 12;

/**
 * Floor slabs to draw besides the usual floor under the walls: the scene's slabs, or when there are none, the
 * balcony rooms' outlines (a balcony sits outside the walls, so its items would float without one).
 */
export function floorSlabs(s: Pick<SceneJson, 'slabs' | 'rooms'>): Pt[][] {
  if (s.slabs?.length) return s.slabs;
  return s.rooms.flatMap((r) => (r.room_type === 'BALCONY' && r.boundary && r.boundary.length >= 3 ? [r.boundary] : []));
}

/** Straight pieces of a railing, closing it when it is a loop. */
export function railingSegments(r: { points: Pt[]; closed: boolean }): [Pt, Pt][] {
  const p = r.points;
  const out: [Pt, Pt][] = [];
  for (let i = 0; i + 1 < p.length; i++) out.push([p[i], p[i + 1]]);
  if (r.closed && p.length > 2) out.push([p[p.length - 1], p[0]]);
  return out.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6);
}

export interface StairStep {
  /** Centre of the step's footprint, DXF metres. */
  center: Pt;
  /** Length along the climb. */
  run: number;
  /** Across the climb. */
  width: number;
  /** Angle of the climb direction (radians, DXF x towards y), as wall boxes use. */
  rot: number;
  /** 0 = bottom step. */
  index: number;
}

/**
 * A stair outline cut into n equal steps along its longest edge (the climb), from the low end of that axis up.
 * The footprint is the outline's box in that direction: a sketch, not the real treads.
 */
export function stairSteps(poly: Pt[], n = STAIR_STEPS): StairStep[] {
  if (poly.length < 3 || n < 1) return [];
  let rot = 0, longest = -1;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > longest) { longest = len; rot = Math.atan2(b[1] - a[1], b[0] - a[0]); }
  });
  const ux = Math.cos(rot), uy = Math.sin(rot);
  const us = poly.map(([x, y]) => x * ux + y * uy), vs = poly.map(([x, y]) => -x * uy + y * ux);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const run = (u1 - u0) / n, width = v1 - v0, vm = (v0 + v1) / 2;
  // points in a line: rounding leaves a width of ~1e-16, not 0
  if (run < 1e-6 || width < 1e-6) return [];
  return Array.from({ length: n }, (_, i) => {
    const u = u0 + run * (i + 0.5);
    return { center: [u * ux - vm * uy, u * uy + vm * ux] as Pt, run, width, rot, index: i };
  });
}

/** Lines between the steps, across the climb, for the plan. */
export function stairTreadLines(steps: StairStep[]): [Pt, Pt][] {
  return steps.slice(1).map((s) => {
    const ux = Math.cos(s.rot), uy = Math.sin(s.rot);
    // back edge of this step = front edge of the one below
    const cx = s.center[0] - (ux * s.run) / 2, cy = s.center[1] - (uy * s.run) / 2;
    const hx = (-uy * s.width) / 2, hy = (ux * s.width) / 2;
    return [[cx - hx, cy - hy], [cx + hx, cy + hy]];
  });
}

/** Every point of the slabs, railings and stairs, so the plan's frame takes in a balcony outside the walls. */
export function structurePoints(s: Pick<SceneJson, 'slabs' | 'rooms' | 'railings' | 'stairs'>): Pt[] {
  return [...floorSlabs(s).flat(), ...(s.railings ?? []).flatMap((r) => r.points), ...(s.stairs ?? []).flat()];
}

export interface Box2D { minX: number; minY: number; maxX: number; maxY: number }
export const polyBox = (poly: readonly Pt[]): Box2D => ({
  minX: Math.min(...poly.map((p) => p[0])), minY: Math.min(...poly.map((p) => p[1])),
  maxX: Math.max(...poly.map((p) => p[0])), maxY: Math.max(...poly.map((p) => p[1])),
});
const boxArea = (b: Box2D) => Math.max(0, b.maxX - b.minX) * Math.max(0, b.maxY - b.minY);
const boxOverlap = (a: Box2D, b: Box2D): Box2D => ({ minX: Math.max(a.minX, b.minX), minY: Math.max(a.minY, b.minY), maxX: Math.min(a.maxX, b.maxX), maxY: Math.min(a.maxY, b.maxY) });

/**
 * Two stair outlines on consecutive floors are the same stairwell when their boxes overlap by more than half of the
 * smaller one. (A sketch test on boxes, like the steps themselves.)
 */
export function sameStairwell(a: readonly Pt[], b: readonly Pt[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const ba = polyBox(a), bb = polyBox(b);
  const small = Math.min(boxArea(ba), boxArea(bb));
  return small > 1e-9 && boxArea(boxOverlap(ba, bb)) / small > 0.5;
}

type StairFloor = { id: string; level: number; scene_json: Pick<SceneJson, 'stairs'> };
const stairsOf = (f: StairFloor) => (f.scene_json.stairs ?? []).filter((p) => p.length >= 3);
const levelOrder = <T extends StairFloor>(floors: readonly T[]) => [...floors].sort((a, b) => a.level - b.level);

/**
 * Holes in each floor's slab: the stairs of the floor just below climb through it. A stair this floor draws on the
 * same spot is the same stairwell, so the hole grows to take it in (one hole, never two overlapping ones, which the
 * triangulation could not cut). The lowest floor has no hole. By floor id; floors without one are left out.
 */
export function stairOpenings(floors: readonly StairFloor[]): Map<string, Pt[][]> {
  const out = new Map<string, Pt[][]>();
  const sorted = levelOrder(floors);
  sorted.forEach((f, i) => {
    if (i === 0) return;
    const own = stairsOf(f);
    const holes = stairsOf(sorted[i - 1]).map((below) => {
      const same = own.filter((p) => sameStairwell(p, below));
      if (!same.length) return below;
      // identical outlines (the usual stacked stair): the lower one as drawn, else the box around them all
      const all = [below, ...same];
      if (same.every((p) => samePoly(p, below))) return below;
      const b = all.map(polyBox).reduce((m, x) => ({ minX: Math.min(m.minX, x.minX), minY: Math.min(m.minY, x.minY), maxX: Math.max(m.maxX, x.maxX), maxY: Math.max(m.maxY, x.maxY) }));
      return [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]] as Pt[];
    });
    if (holes.length) out.set(f.id, holes);
  });
  return out;
}
const samePoly = (a: readonly Pt[], b: readonly Pt[]) => a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) < 1e-6 && Math.abs(p[1] - b[i][1]) < 1e-6);

/**
 * Which of each floor's stairs get steps (by index of scene_json.stairs): every stair of a floor that has a floor
 * above to climb to, also when it stacks on the stair below (that one is the hole it climbs out of). The top floor
 * has none.
 */
export function stairFlights(floors: readonly StairFloor[]): Map<string, boolean[]> {
  const out = new Map<string, boolean[]>();
  const sorted = levelOrder(floors);
  sorted.forEach((f, i) => {
    const top = i === sorted.length - 1;
    out.set(f.id, (f.scene_json.stairs ?? []).map((p) => !top && p.length >= 3));
  });
  return out;
}

/** A hole kept inside a slab's box: points clamped a hair inside it, so the outline never crosses the edge. */
export function clampToBox(poly: readonly Pt[], b: Box2D, inset = 0.01): Pt[] {
  const cx = (x: number) => Math.min(b.maxX - inset, Math.max(b.minX + inset, x));
  const cy = (y: number) => Math.min(b.maxY - inset, Math.max(b.minY + inset, y));
  return poly.map(([x, y]) => [cx(x), cy(y)] as Pt);
}
/** Holes that touch the box, clamped inside it; holes elsewhere are dropped. */
export function holesIn(holes: readonly Pt[][], b: Box2D): Pt[][] {
  return holes.filter((h) => boxArea(boxOverlap(polyBox(h), b)) > 1e-9).map((h) => clampToBox(h, b)).filter((h) => boxArea(polyBox(h)) > 1e-6);
}

/**
 * How many lamps each floor may light under one cap: round-robin, one lamp per floor per round, the floor being
 * looked at (firstIndex) first in every round. A floor with fewer lamps drops out and leaves its share to the others.
 * One floor: min(n, cap), as it always was.
 */
export function pickLamps(perFloor: readonly number[], cap: number, firstIndex: number): number[] {
  const on = perFloor.map(() => 0);
  const order = perFloor.map((_, i) => i);
  if (firstIndex >= 0 && firstIndex < order.length) order.unshift(...order.splice(firstIndex, 1));
  let left = Math.max(0, cap);
  while (left > 0) {
    let took = false;
    for (const i of order) {
      if (left === 0) break;
      if (on[i] < perFloor[i]) { on[i]++; left--; took = true; }
    }
    if (!took) break;
  }
  return on;
}
