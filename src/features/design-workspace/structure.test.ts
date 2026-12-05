import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floorSlabs, holesIn, railingSegments, sameStairwell, pickLamps, stairFlights, stairOpenings, stairSteps, stairTreadLines, structurePoints } from './structure.ts';
import type { Pt, SceneJson } from './types.ts';

const square = (x: number, y: number, w: number, d: number): Pt[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
const room = (boundary: Pt[] | null, room_type: string | null = null): SceneJson['rooms'][number] =>
  ({ name: 'R', area: 1, label: [0, 0], boundary, room_type });

test('slabs: the scene slabs first, else the balcony rooms, else nothing', () => {
  const slab = square(0, 0, 5, 4), balcony = square(5, 0, 1.2, 3);
  assert.deepEqual(floorSlabs({ slabs: [slab], rooms: [room(balcony, 'BALCONY')] }), [slab]);
  assert.deepEqual(floorSlabs({ slabs: [], rooms: [room(square(0, 0, 3, 3), 'BEDROOM'), room(balcony, 'BALCONY'), room(null, 'BALCONY')] }), [balcony]);
  // a drawing from before balconies: nothing new is drawn
  assert.deepEqual(floorSlabs({ rooms: [room(square(0, 0, 3, 3))] }), []);
});

test('railing pieces: consecutive points, closed back to the start when it is a loop', () => {
  const pts: Pt[] = [[0, 0], [2, 0], [2, 1]];
  assert.deepEqual(railingSegments({ points: pts, closed: false }), [[[0, 0], [2, 0]], [[2, 0], [2, 1]]]);
  assert.equal(railingSegments({ points: pts, closed: true }).length, 3);
  assert.deepEqual(railingSegments({ points: [[0, 0], [0, 0], [1, 0]], closed: false }), [[[0, 0], [1, 0]]]);
});

test('stair: 12 steps along the long side, filling the outline', () => {
  // 1 m wide, 3.6 m long along y
  const steps = stairSteps(square(2, 1, 1, 3.6));
  assert.equal(steps.length, 12);
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  close(steps.reduce((s, x) => s + x.run, 0), 3.6);
  for (const s of steps) {
    close(s.width, 1);
    close(s.center[0], 2.5);
    assert.ok(s.center[1] > 1 && s.center[1] < 4.6);
  }
  // steps climb one way, evenly
  const ys = steps.map((s) => s.center[1]);
  const dir = Math.sign(ys[1] - ys[0]);
  ys.slice(1).forEach((y, i) => close((y - ys[i]) * dir, 0.3));
  assert.deepEqual(steps.map((s) => s.index), [...Array(12).keys()]);
});

test('stair: tread lines between the steps, across the climb; a degenerate outline gives none', () => {
  const lines = stairTreadLines(stairSteps(square(0, 0, 2.4, 1)));
  assert.equal(lines.length, 11);
  for (const [a, b] of lines) {
    assert.ok(Math.abs(a[0] - b[0]) < 1e-9, 'a tread line runs across the climb');
    assert.ok(Math.abs(Math.abs(a[1] - b[1]) - 1) < 1e-9);
  }
  assert.deepEqual(stairSteps([[0, 0], [1, 0]]), []);
  assert.deepEqual(stairSteps([[0, 0], [1, 0], [2, 0]]), []);
});

test('structure points: slabs, railings and stairs for the plan frame', () => {
  const pts = structurePoints({ rooms: [room(square(9, 9, 1, 1), 'BALCONY')], railings: [{ points: [[20, 0], [21, 0]], closed: false }], stairs: [square(-5, 0, 1, 3)] });
  assert.equal(pts.length, 4 + 2 + 4);
  assert.deepEqual(structurePoints({ rooms: [] }), []);
});

const storeyOf = (id: string, level: number, stairs?: Pt[][]) => ({ id, level, scene_json: { stairs } });

test('stairwell: two floors with the stair on the same spot', () => {
  const st = square(2, 1, 1, 3.6);
  const floors = [storeyOf('f2', 2, [st]), storeyOf('f1', 1, [st])];
  const holes = stairOpenings(floors);
  assert.deepEqual(holes.get('f2'), [st]);
  assert.equal(holes.has('f1'), false);
  const flights = stairFlights(floors);
  assert.deepEqual(flights.get('f1'), [true]);
  // the top floor has nowhere to climb: its stair is only the hole of the one below
  assert.deepEqual(flights.get('f2'), [false]);
});

test('stairwell: one hole when the upper outline is a little off; a stair elsewhere is its own flight', () => {
  const low = square(0, 0, 1, 3), high = square(0.1, 0, 1, 3), other = square(10, 10, 1, 3);
  const floors = [storeyOf('f1', 1, [low]), storeyOf('f2', 2, [high, other]), storeyOf('f3', 3)];
  assert.deepEqual(stairOpenings(floors).get('f2'), [[[0, 0], [1.1, 0], [1.1, 3], [0, 3]]]);
  // f3 above: both of f2's stairs climb, the stacked one too
  assert.deepEqual(stairFlights(floors).get('f2'), [true, true]);
  // f3 sees f2's stairs from below
  assert.equal(stairOpenings(floors).get('f3')?.length, 2);
  assert.deepEqual(stairFlights(floors).get('f3'), []);
});

test('stairwell: one floor or no stairs changes nothing', () => {
  assert.equal(stairOpenings([storeyOf('f1', 1, [square(0, 0, 1, 3)])]).size, 0);
  // the only floor is the top one: no floor to climb to
  assert.deepEqual(stairFlights([storeyOf('f1', 1, [square(0, 0, 1, 3)])]).get('f1'), [false]);
  const plain = [storeyOf('f1', 1), storeyOf('f2', 2)];
  assert.equal(stairOpenings(plain).size, 0);
  assert.deepEqual(stairFlights(plain).get('f1'), []);
  assert.equal(sameStairwell(square(0, 0, 1, 1), square(0.6, 0, 1, 1)), false);
  assert.equal(sameStairwell(square(0, 0, 1, 1), square(0.4, 0, 1, 1)), true);
});

test('holes inside a slab box: clamped, far ones dropped', () => {
  const b = { minX: 0, minY: 0, maxX: 10, maxY: 8 };
  const [h] = holesIn([square(-1, 2, 2, 2), square(50, 50, 1, 1)], b);
  assert.equal(holesIn([square(50, 50, 1, 1)], b).length, 0);
  assert.ok(h.every(([x, y]) => x > 0 && x < 10 && y > 0 && y < 8));
});

test('stairwell: three floors stacked on one spot climb twice, holes on floors 2 and 3', () => {
  const st = square(2, 1, 1, 3.6);
  const floors = [storeyOf('f1', 1, [st]), storeyOf('f2', 2, [st]), storeyOf('f3', 3, [st])];
  const flights = stairFlights(floors);
  assert.deepEqual(flights.get('f1'), [true]);
  assert.deepEqual(flights.get('f2'), [true]);
  assert.deepEqual(flights.get('f3'), [false]);
  const holes = stairOpenings(floors);
  assert.equal(holes.has('f1'), false);
  assert.deepEqual(holes.get('f2'), [st]);
  assert.deepEqual(holes.get('f3'), [st]);
});

test('lamps: one per floor per round, the floor in view first', () => {
  assert.deepEqual(pickLamps([10, 6], 8, 0), [4, 4]);
  assert.deepEqual(pickLamps([10, 6], 8, 1), [4, 4]);
  // an odd cap: the floor in view gets the extra one
  assert.deepEqual(pickLamps([10, 6], 7, 1), [3, 4]);
  // a floor with fewer lamps than its share leaves the rest to the others
  assert.deepEqual(pickLamps([10, 2, 10], 12, 0), [5, 2, 5]);
  assert.deepEqual(pickLamps([1, 20], 12, 0), [1, 11]);
  // everything fits: all on
  assert.deepEqual(pickLamps([3, 2], 24, 1), [3, 2]);
  // one floor: as before
  assert.deepEqual(pickLamps([20], 16, 0), [16]);
  assert.deepEqual(pickLamps([5], 8, 0), [5]);
  assert.deepEqual(pickLamps([], 8, 0), []);
  // every floor keeps some light whichever floor is in view
  for (const first of [0, 1, 2]) assert.ok(pickLamps([9, 9, 9], 12, first).every((n) => n > 0));
});
