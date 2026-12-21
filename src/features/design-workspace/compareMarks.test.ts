import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeMarks, changesCsv, groupMarks, movedSets, shiftText, spreadBadges, turnText, withoutUnchosen } from './compareMarks.ts';
import { drawnSize, mountY } from './logic.ts';
import type { DesignElement, SceneJson, VersionComparison } from './types.ts';

const el = (id: string, x: number, y: number, rot = 0, extra: Partial<DesignElement> = {}) =>
  ({ id, floor_id: 'f', name: `Item ${id}`, position: { x, y, rotation_deg: rot }, width_mm: 450, depth_mm: 450, product: null, ...extra }) as DesignElement;
const ref = (e: DesignElement) => ({ id: e.id, floor_id: 'f', dxf_handle: null, name: e.name });
const scene = { rooms: [{ name: 'Kitchen', area: 9, label: [1.5, 1.5], boundary: [[0, 0], [3, 0], [3, 3], [0, 3]] }], walls: [] } as unknown as SceneJson;
const diff = (p: Partial<VersionComparison>): VersionComparison =>
  ({ from: { id: 'a', label: 'a' }, to: { id: 'b', label: 'b' }, added: [], removed: [], moved: [], replaced: [], overrides_changed: [], walls_changed: false, openings_changed: false, totals: null, ...p });

test('change marks: shift in mm, turn, room, numbering top to bottom', () => {
  const a1 = el('a1', 1, 1), b1 = el('b1', 1.32, 0.85);
  const a2 = el('a2', 2, 2.5, 0), b2 = el('b2', 2.002, 2.5, 90);
  const gone = el('a3', 5, 5);
  const marks = changeMarks(diff({ moved: [{ from: ref(a1), to: ref(b1), distance: 0.35, rotation_deg: 0 }, { from: ref(a2), to: ref(b2), distance: 0, rotation_deg: 90 }], removed: [ref(gone)] }),
    [a1, a2, gone], [b1, b2], scene);
  assert.deepEqual(marks.map((m) => [m.n, m.fromId, m.kind]), [[1, 'a3', 'removed'], [2, 'a2', 'moved'], [3, 'a1', 'moved']]);
  const [removed, turned, moved] = marks;
  assert.equal(removed.room, null);
  assert.deepEqual([moved.dx, moved.dy, moved.turn, moved.room], [320, -150, 0, 'Kitchen']);
  assert.equal(shiftText(moved), 'ΔX +320 · ΔY −150 mm');
  // 2 mm is noise: a turn only, drawn with an arc and no arrow
  assert.deepEqual([turned.dx, turned.dy, turned.turn, turned.turnedOnly, turned.from], [0, 0, 90, true, null]);
  assert.equal(turnText(turned), '+90°');
  assert.equal(turnText({ turn: -180 }), '180°');
});

test('change marks: swapped product and resize; a moved item is not listed twice', () => {
  const a = el('a', 1, 1, 0, { product: { id: 'p1', name: 'Oak chair' } as never });
  const b = el('b', 1, 1, 350, { product: { id: 'p2', name: 'Ash chair' } as never, width_mm: 500 });
  const m = changeMarks(diff({ replaced: [{ from: ref(a), to: ref(b) }], overrides_changed: [{ from: ref(a), to: ref(b) }] }), [a], [b], scene);
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].product, { from: 'Oak chair', to: 'Ash chair' });
  assert.deepEqual(m[0].size, { from: [450, 450], to: [500, 450] });
});

test('change list csv: BOM, header, quoted cells', () => {
  const a = el('a', 1, 1), b = el('b', 1.5, 1, 0, { name: 'Sofa, 3 seats' });
  const csv = changesCsv(changeMarks(diff({ moved: [{ from: ref(a), to: ref(b), distance: 0.5, rotation_deg: 0 }] }), [a], [b], scene), (k) => k);
  const lines = csv.slice(1).trim().split('\r\n');
  assert.equal(csv[0], '﻿');
  assert.equal(lines.length, 2);
  assert.equal(lines[1], '1,moved,"Sofa, 3 seats",Kitchen,1000,1000,1500,1000,500,,,,,,');
});

test('change groups: same words in one room share a number; rooms in order, no room last', () => {
  const chair = (id: string, x: number, y: number) => [el(`a${id}`, x, y), el(`b${id}`, x, y, 0, { product: { id: 'p1', name: 'Oak chair' } as never })];
  const pairs = [chair('1', 8, 9), chair('2', 1, 2), chair('3', 2, 1)];
  const marks = changeMarks(diff({ replaced: pairs.map(([a, b]) => ({ from: ref(a), to: ref(b) })) }), pairs.map((p) => p[0]), pairs.map((p) => p[1]), scene);
  const groups = groupMarks(marks, () => 'Chair', (m) => m.product?.to ?? '');
  assert.deepEqual(groups.map((g) => [g.n, g.room, g.marks.map((m) => m.toId)]), [[1, 'Kitchen', ['b2', 'b3']], [2, null, ['b1']]]);
  assert.ok(groups.every((g) => g.marks.every((m) => m.n === g.n)));
  // another wording is another line
  assert.equal(groupMarks(marks, (m) => m.toId!, () => '').length, 3);
});

test('change marks: an item moved and given another product is one mark with both', () => {
  const a = el('a', 1, 1, 0, { product: { id: 'p1', name: 'Oak' } as never }), b = el('b', 2, 1, 0, { product: { id: 'p2', name: 'Ash' } as never });
  const m = changeMarks(diff({ moved: [{ from: ref(a), to: ref(b), distance: 1, rotation_deg: 0 }], replaced: [{ from: ref(a), to: ref(b) }] }), [a], [b], scene);
  assert.deepEqual(m.map((x) => [x.kind, x.dx, x.product?.to]), [['moved', 1000, 'Ash']]);
});

test('item height in 3D: wall items off the floor, ceiling lights under the ceiling, own mount height first', () => {
  const e = (element_type: string, overrides: object | null = null) => ({ ...el('e', 1, 1), element_type, overrides }) as DesignElement;
  assert.equal(mountY(e('FURNITURE', { mountHeight: 2 }), 2.8, 0.8), 0);
  assert.equal(mountY(e('DECOR'), 2.8, 0.8), 1.2);
  assert.equal(mountY(e('DECOR', { mountHeight: 1.6 }), 2.8, 0.8), 1.6);
  assert.equal(mountY(e('LIGHTING'), 2.8, 0.5).toFixed(2), '2.30');
});

test('size in 3D: the chosen product keeps its own size; a block drawn along the other side turns it; kitchens fill the drawing', () => {
  const e = (w: number, d: number, pw: number | null, pd: number | null, code = 'SOFA') =>
    ({ ...el('e', 1, 1), element_type: 'FURNITURE', width_mm: w, depth_mm: d, category: { code }, product: { width_mm: pw, depth_mm: pd } }) as unknown as DesignElement;
  assert.deepEqual(drawnSize(e(800, 800, 600, 1200)), { w: 0.6, d: 1.2, turned: false });
  assert.deepEqual(drawnSize(e(900, 1600, 2020, 880)), { w: 2.02, d: 0.88, turned: true });
  assert.deepEqual(drawnSize(e(800, 600, 770, 600, 'KITCHEN_BASE')), { w: 0.8, d: 0.6, turned: false });
  assert.deepEqual(drawnSize(e(800, 600, null, null)), { w: 0.8, d: 0.6, turned: false });
});

test('number badges: same spot or too close are pushed apart, the rest stay', () => {
  const far = { x: 9, y: 9 }, p = spreadBadges([{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1.1, y: 1.05 }, far], 0.3);
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) assert.ok(Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y) > 0.29);
  assert.deepEqual(p[3], far);
  assert.ok(p.slice(0, 3).every((q) => Math.hypot(q.x - 1, q.y - 1) < 0.5));
});

test('moved sets: chairs go with their table; far items, other rooms and new products stay on their own', () => {
  const size = (w: number, d: number) => ({ width_mm: w, depth_mm: d });
  const a = [el('t', 1, 1, 0, size(1200, 800)), el('c', 1, 1.7), el('swap', 1, 0.3), el('lone', 2.8, 2.8)];
  const b = [el('t2', 1.5, 1, 90, size(1200, 800)), el('c2', 2.2, 1), el('swap2', 0.8, 1, 0, { product: { id: 'p', name: 'Ash' } as never }), el('lone2', 0.3, 2.8)];
  const marks = changeMarks(diff({ moved: a.map((e, i) => ({ from: ref(e), to: ref(b[i]), distance: 1, rotation_deg: 0 })) }), a, b, scene);
  const sets = movedSets(marks, a, b);
  assert.deepEqual([...sets], [['c2', 't2']]);
  const groups = groupMarks(marks, (m) => m.toId!, () => '', sets);
  assert.deepEqual(groups.map((g) => [g.marks.map((m) => m.toId), g.members.map((m) => m.toId)]).sort(), [[['lone2'], []], [['swap2'], []], [['t2'], ['c2']]]);
  assert.ok(groups.every((g, i) => g.n === i + 1 && g.members.every((m) => m.n === g.n)));
});

test('no product chosen yet is not a change: counted, not marked; a move stays, a real swap too', () => {
  const p = (id: string) => ({ product: { id, name: id } as never });
  const a = [el('a', 1, 1, 0, p('x')), el('m', 2, 2, 0, p('x')), el('s', 1, 2, 0, p('x'))], b = [el('a2', 1, 1), el('m2', 2.5, 2), el('s2', 1, 2, 0, p('y'))];
  const pairs = a.map((e, i) => ({ from: ref(e), to: ref(b[i]) }));
  const { marks, unchosen } = withoutUnchosen(changeMarks(diff({ moved: [{ ...pairs[1], distance: 0.5, rotation_deg: 0 }], replaced: pairs }), a, b, scene));
  assert.equal(unchosen, 2);
  assert.deepEqual(marks.map((m) => [m.toId, m.kind, m.product?.to ?? null]).sort(), [['m2', 'moved', null], ['s2', 'replaced', 'y']]);
});
