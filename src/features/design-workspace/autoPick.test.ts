import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoPick } from './autoPick.ts';
import type { Candidate } from './autoPick.ts';
import type { DesignElement, Product } from './types.ts';

const prod = (id: string, w: number | null, d: number | null, price = '100') => ({ id, name: id, width_mm: w, depth_mm: d, unit_price: price }) as Product;
const el = (id: string, handle: string, block: string, w = 2000, d = 900, product: Product | null = null, extra: object = {}) =>
  ({ level: 1, element: { id, dxf_handle: handle, block_name: block, width_mm: w, depth_mm: d, category: { id: 'c' }, element_type: 'FURNITURE', product, ...extra } as unknown as DesignElement });
const cand = (product: Product, inStyle = true, inStock = true): Candidate => ({ product, inStyle, inStock });
const of = (r: ReturnType<typeof autoPick>) => Object.fromEntries([...r.picks].map(([id, p]) => [id, [p.product.id, p.kept]]));

test('auto pick: the item keeps its product of the last version, an added copy takes the same one', () => {
  const old = prod('old', 1500, 900), near = prod('near', 2000, 900);
  const r = autoPick([el('n1', 'A1', 'SOFA'), el('n2', 'FF', 'SOFA')], [el('o1', 'A1', 'SOFA', 2000, 900, old)], new Map([['c', [cand(near), cand(old)]]]));
  assert.deepEqual(of(r), { n1: ['old', true], n2: ['old', true] });
});

test('auto pick: no longer sold, so by style, then size (either way round), then price; out of stock is skipped', () => {
  const list = [cand(prod('exactOther', 2000, 900), false), cand(prod('sold out', 2000, 900), true, false), cand(prod('dear', 900, 1900, '900')), cand(prod('cheap', 900, 1900, '500')), cand(prod('far', 2300, 900))];
  const r = autoPick([el('n1', 'A1', 'SOFA')], [el('o1', 'A1', 'SOFA', 2000, 900, prod('gone', 2000, 900))], new Map([['c', list]]));
  assert.deepEqual(of(r), { n1: ['cheap', false] });
});

test('auto pick: nothing near the size is left to the designer; lamps take any size', () => {
  const catalog = new Map([['c', [cand(prod('big', 4000, 900)), cand(prod('unknown', null, null))]]]);
  const r = autoPick([el('n1', 'A1', 'SOFA'), el('n2', 'A2', 'LAMP', 100, 100, null, { element_type: 'LIGHTING' }), el('n3', 'A3', 'X', 100, 100, null, { category: null })], [], catalog);
  assert.deepEqual(r.none, ['n1', 'n3']);
  assert.ok(r.picks.has('n2'));
});
