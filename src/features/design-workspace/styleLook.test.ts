import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookOf } from './styleLook.ts';

test('every catalog style has its own look, by English or Vietnamese name', () => {
  for (const [name, look] of [
    ['Japandi', 'japandi'], ['Minimalist', 'minimalist'], ['Scandinavian', 'scandinavian'],
    ['Industrial', 'industrial'], ['Indochine', 'indochine'], ['Contemporary', 'contemporary'],
    ['Tối giản', 'minimalist'], ['Bắc Âu', 'scandinavian'], ['Công nghiệp', 'industrial'],
    ['Đông Dương', 'indochine'], ['Phong cách đương đại', 'contemporary'],
  ] as const) assert.equal(lookOf(name), look, name);
});

test('no style or an unknown one falls back to the default look', () => {
  for (const name of [null, undefined, '', 'Neoclassical']) assert.equal(lookOf(name), 'default');
});
