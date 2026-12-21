import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutPits, sunkenPit } from './sunken.ts';
import type { Pt } from './types.ts';

// a hall 1.2 x 3.3 m, its last 0.9 m sunken, the front door in the 0.2 m wall at the end
const hall: Pt[] = [[6.3, 3.9], [7.5, 3.9], [7.5, 7.2], [6.3, 7.2]];
const pit: Pt[] = [[6.3, 6.3], [7.5, 6.3], [7.5, 7.2], [6.3, 7.2]];
const front = { x: 6.9, y: 7.3, rotation: 0, width: 1, thickness: 0.2 };

test('sunken floor: the front door stands on it and the outline runs through the doorway', () => {
  for (const outline of [pit, [...pit].reverse()]) {
    const p = sunkenPit(outline, [front], [hall]);
    assert.deepEqual(p.lowered, [0]);
    assert.deepEqual(p.edges.filter((e) => e.kind === 'step').length, 1);
    const sill = p.edges.filter((e) => e.kind === 'sill');
    assert.equal(sill.length, 1);
    assert.deepEqual([sill[0].a, sill[0].b].map((q) => q.map((v) => +v.toFixed(3))), [[7.4, 7.45], [6.4, 7.45]]);
    assert.equal(p.loop.length, p.edges.length);
    // closed: every edge starts where the one before it ends
    p.edges.forEach((e, i) => e.b.forEach((v, k) => assert.ok(Math.abs(v - p.edges[(i + 1) % p.edges.length].a[k]) < 1e-9)));
  }
});

test('sunken floor: a door to another room keeps its level', () => {
  const bath: Pt[] = [[7.6, 4.9], [11.4, 4.9], [11.4, 7.2], [7.6, 7.2]];
  const side = { x: 7.55, y: 6.75, rotation: Math.PI / 2, width: 0.7, thickness: 0.1 };
  const p = sunkenPit(pit, [front, side], [hall, bath]);
  assert.deepEqual(p.lowered, [0]);
});

test('slab: a pit at the side is a notch, one in the middle a hole, one beside it nothing', () => {
  const slab: Pt[] = [[0, 0], [10, 0], [10, 6], [0, 6]];
  const size = (l: readonly Pt[]) => l.reduce((s, [x1, y1], i) => { const [x2, y2] = l[(i + 1) % l.length]; return s + x1 * y2 - x2 * y1; }, 0) / 2;
  // T-shaped: a hall's end and the doorway through the wall, run on past the slab, on each side in turn
  const top: Pt[] = [[4, 4], [6, 4], [6, 5], [5.5, 5], [5.5, 6.1], [4.5, 6.1], [4.5, 5], [4, 5]];
  const at = cutPits(slab, [top]);
  assert.equal(at.holes.length, 0);
  assert.ok(Math.abs(size(at.outline) - (60 - 3)) < 1e-9);
  assert.equal(at.outline.length, 12);
  for (const side of [[[4, -0.1], [5, -0.1], [5, 1], [4, 1]], [[9, 2], [10.1, 2], [10.1, 3], [9, 3]], [[-0.1, 2], [1, 2], [1, 3], [-0.1, 3]]] as Pt[][]) {
    assert.ok(Math.abs(size(cutPits(slab, [side]).outline) - 59) < 1e-9);
    assert.ok(Math.abs(size(cutPits([...slab].reverse(), [[...side].reverse()]).outline) - 59) < 1e-9);
  }
  const mid = cutPits(slab, [[[4, 2], [5, 2], [5, 3], [4, 3]]]);
  assert.deepEqual([mid.outline.length, mid.holes.length], [4, 1]);
  assert.deepEqual(cutPits(slab, [[[4, -3], [5, -3], [5, -1], [4, -1]]]), { outline: slab, holes: [] });
});
