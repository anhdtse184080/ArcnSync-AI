import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chipFits, chipText, roomDesigners, shortName } from './roomDesigners.ts';
import type { Pt } from './types.ts';

const lead = { id: 'lead', name: 'Trần Minh Khoa' };
const an = { id: 'an', name: 'Nguyễn Văn An' };
const room = (room_id: string | null) => ({ room_id });
const assign = (roomId: string, d: { id: string; name: string }) => ({ roomId, designerId: d.id, designerName: d.name });

test('roomDesigners: an assigned room goes to its designer, an unassigned room to the Lead', () => {
  const { byRoom } = roomDesigners([room('kitchen'), room('bed1')], [assign('kitchen', an)], lead, [an]);
  assert.deepEqual(byRoom.get('kitchen'), an);
  assert.deepEqual(byRoom.get('bed1'), lead);
});

test("roomDesigners: a removed member's room falls back to the Lead", () => {
  const { byRoom, legend } = roomDesigners([room('kitchen')], [assign('kitchen', an)], lead, []);
  assert.deepEqual(byRoom.get('kitchen'), lead);
  assert.deepEqual(legend.map((r) => r.designer.id), ['lead']);
});

test('roomDesigners: without a members list the assignment is trusted', () => {
  assert.deepEqual(roomDesigners([room('kitchen')], [assign('kitchen', an)], lead).byRoom.get('kitchen'), an);
});

test('roomDesigners: legend per designer, in first-room order, with counts; unnamed areas skipped', () => {
  const { byRoom, legend } = roomDesigners(
    [room('bed1'), room('kitchen'), room(null), room('bed2'), room('bath')],
    [assign('kitchen', an), assign('bath', an)], lead, [an]);
  assert.equal(byRoom.size, 4);
  assert.deepEqual(legend.map((r) => [r.designer.name, r.count, r.roomIds]), [
    ['Trần Minh Khoa', 2, ['bed1', 'bed2']],
    ['Nguyễn Văn An', 2, ['kitchen', 'bath']],
  ]);
});

test('roomDesigners: no Lead and no assignment → no owner', () => {
  assert.equal(roomDesigners([room('bed1')], [], null).byRoom.size, 0);
});

test('shortName / chipText', () => {
  assert.equal(shortName('Trần Minh Khoa'), 'Khoa');
  assert.equal(shortName('  An  '), 'An');
  assert.equal(chipText('Trần Minh Khoa'), 'TM · Khoa');
  assert.equal(chipText('Trần Minh Khoa', 'TM2'), 'TM2 · Khoa');
});

test('chipFits: a 4 × 3 m room holds the chip, a 0.6 m closet does not', () => {
  const box = (w: number, d: number): Pt[] => [[0, 0], [w, 0], [w, d], [0, d]];
  assert.equal(chipFits({ boundary: box(4, 3), area: 12 }, 'Khoa'), true);
  assert.equal(chipFits({ boundary: box(0.6, 1.2), area: 0.72 }, 'Khoa'), false);
  assert.equal(chipFits({ boundary: box(4, 0.8), area: 3.2 }, 'Khoa'), false);
  // no outline: a square of the area
  assert.equal(chipFits({ boundary: null, area: 9 }, 'Khoa'), true);
  assert.equal(chipFits({ boundary: null, area: 0.5 }, 'Khoa'), false);
});
