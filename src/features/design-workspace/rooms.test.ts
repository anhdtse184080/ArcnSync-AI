import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupItems } from './rooms.ts';

const it = (id: string, block: string, product: string | null, choice: 'CHOSEN' | 'NOT_CHOSEN' | null = null) =>
  ({ id, block_name: block, product: product ? ({ id: product } as never) : null, choice });

test('group items: same block + product + choice, in first-seen order', () => {
  const g = groupItems([it('1', 'CHAIR', null), it('2', 'SOFA', 'p1'), it('3', 'CHAIR', null), it('4', 'CHAIR', 'p2'), it('5', 'CHAIR', null, 'NOT_CHOSEN')]);
  assert.deepEqual(g.map((x) => x.items.map((e) => e.id)), [['1', '3'], ['2'], ['4'], ['5']]);
  assert.deepEqual(groupItems([]), []);
});
