import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropNotches, FACE_REACH, railCuts } from './notches.ts';
import type { Pt } from './types.ts';

const area = (l: Pt[]) => Math.abs(l.reduce((s, a, i) => { const b = l[(i + 1) % l.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

// an entrance hall with a door on all four sides, as the backend outlines it: 1.2 x 3.3 m
const hall: Pt[] = [
  [6.3, 3.9], [6.4, 3.9], [6.4, 4], [7.4, 4], [7.4, 3.9], [7.5, 3.9], [7.5, 5.05], [7.4, 5.05], [7.4, 5.95], [7.5, 5.95],
  [7.5, 7.2], [7.45, 7.2], [7.45, 7.15], [6.35, 7.15], [6.35, 7.2], [6.3, 7.2], [6.3, 5.25], [6.4, 5.25], [6.4, 4.25], [6.3, 4.25],
];

test('dropNotches: the wall between two doors is not taken for a notch', () => {
  for (const loop of [hall, hall.slice().reverse()]) {
    const l = dropNotches(loop, 0.26);
    assert.equal(l.length, 4);
    assert.ok(Math.abs(area(l) - 1.2 * 3.3) < 1e-6);
  }
});

test('dropNotches: a plain room and a real recess deeper than the wall are kept', () => {
  const box: Pt[] = [[0, 0], [4, 0], [4, 3], [0, 3]];
  assert.deepEqual(dropNotches(box, 0.26), box);
  const ell: Pt[] = [[0, 0], [4, 0], [4, 3], [2, 3], [2, 2], [0, 2]];
  assert.deepEqual(dropNotches(ell, 0.26), ell);
});

test('railCuts: a balcony has skirting on the house wall only', () => {
  // glass on three sides, its middle 5 cm outside the outline
  const rails: [Pt, Pt][] = [[[0, 0], [0, -1.5]], [[0, -1.5], [6.2, -1.5]], [[6.2, -1.5], [6.2, 0]]];
  const c: Pt[] = [[0.05, -1.45], [6.15, -1.45], [6.15, 0], [0.05, 0]];
  const covered = c.map((a, i) => {
    const b = c[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return railCuts(a, b, rails).some(([s, e]) => s < 1e-6 && e > len - 1e-6);
  });
  assert.deepEqual(covered, [true, true, false, true]);
});

test('railCuts: a railing along part of an edge cuts that part only', () => {
  assert.deepEqual(railCuts([0, 0], [4, 0], [[[1, 0.05], [3, 0.05]]]), [[1, 3]]);
  assert.deepEqual(railCuts([0, 0], [4, 0], [[[1, 1], [3, 1]]]), []);
});

test('railCuts: a short piece beside a door is cut too, a piece across the edge is not', () => {
  assert.deepEqual(railCuts([0, 0], [1.2, 0], [[[0, 0], [0.1, 0]]]), [[0, 0.1]]);
  assert.deepEqual(railCuts([0, 0], [1.2, 0], [[[0.5, 0], [0.5, 0.12]]]), []);
});

test('railCuts: a wall face finished elsewhere leaves the room behind a 10 cm wall alone', () => {
  const pitWall: [Pt, Pt][] = [[[6.3, 6.3], [6.3, 7.2]]];
  assert.equal(railCuts([6.2075, 0.2], [6.2075, 7.2], pitWall, FACE_REACH).length, 0);
  assert.equal(railCuts([6.3075, 7.2], [6.3075, 3.9], pitWall, FACE_REACH).length, 1);
});
