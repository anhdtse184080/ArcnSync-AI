import type { Pt } from './types';

/** How far a room outline may run from the middle of the railing that bounds it: the outline follows the inside of the glass. */
const RAIL_REACH = 0.15;
/** The same for a wall face itself (a sunken floor's walls): far less than a thin wall, or the room behind it is cut too. */
export const FACE_REACH = 0.03;

/** Stretches of the edge a-b that stand on a railing, as intervals along it (m): glass, not a wall, so no skirting there. */
export function railCuts(a: Pt, b: Pt, rails: readonly (readonly [Pt, Pt])[], reach = RAIL_REACH): [number, number][] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!len) return [];
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
  return rails.flatMap(([p, q]): [number, number][] => {
    const at = ([x, y]: Pt) => ({ t: (x - a[0]) * ux + (y - a[1]) * uy, off: Math.abs((x - a[0]) * uy - (y - a[1]) * ux) });
    const s = at(p), e = at(q), from = Math.max(0, Math.min(s.t, e.t)), to = Math.min(len, Math.max(s.t, e.t));
    // along the edge, not a short piece across its end
    const parallel = Math.abs(e.t - s.t) > 0.9 * Math.hypot(q[0] - p[0], q[1] - p[1]);
    return parallel && s.off < reach && e.off < reach && to - from > 1e-3 ? [[from, to]] : [];
  });
}

/**
 * Outline without the notches the room finder leaves at doors and windows: a short step in, a run, the same short
 * step back. The run is dropped and its two ends join, so the outline follows the wall face straight past the opening.
 * A notch only ever eats into the room: a step the other way is a real piece of wall between two notches and stays.
 */
export function dropNotches(loop: Pt[], depth: number): Pt[] {
  let l = loop.slice();
  const turn = Math.sign(loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0));
  const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
  for (let changed = true; changed && l.length > 4;) {
    changed = false;
    const n = l.length;
    for (let i = 0; i < n; i++) {
      const B = l[i], C = l[(i + 1) % n], D = l[(i + 2) % n], E = l[(i + 3) % n];
      const v1: Pt = [C[0] - B[0], C[1] - B[1]], v3: Pt = [E[0] - D[0], E[1] - D[1]], v2: Pt = [D[0] - C[0], D[1] - C[1]];
      const l1 = Math.hypot(...v1), l3 = Math.hypot(...v3), l2 = Math.hypot(...v2);
      if (!l1 || !l2 || l1 > depth || Math.abs(l1 - l3) > 1e-3 || Math.hypot(v1[0] + v3[0], v1[1] + v3[1]) > 1e-3) continue;
      if (Math.abs(v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2) > 0.05) continue; // the step must be square to the run
      if ((v1[0] * v2[1] - v1[1] * v2[0]) * turn > 0) continue; // the room lies outside this run: the wall itself, not a notch
      const drop = new Set([(i + 1) % n, (i + 2) % n]);
      l = l.filter((_, k) => !drop.has(k));
      changed = true;
      break;
    }
  }
  // then the points left standing in the middle of a straight run
  return l.filter((p, i) => {
    const a = l[(i - 1 + l.length) % l.length], b = l[(i + 1) % l.length];
    if (near(a, p) || near(p, b)) return false;
    return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9;
  });
}
