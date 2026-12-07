import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitInsideInsets, sameInsets } from './view.ts';

/** Where a plan point lands on screen for a viewBox drawn edge to edge in an element of `w` px. */
const toPx = (v: { x: number; y: number; w: number }, w: number, p: { x: number; y: number }) => ({ x: ((p.x - v.x) * w) / v.w, y: ((p.y - v.y) * w) / v.w });

test('fit: a tall plan fills the safe height, under the toolbar and above the zoom cluster', () => {
  const ins = { top: 100, right: 16, bottom: 60, left: 16 };
  const v = fitInsideInsets({ x: 0, y: 0, w: 10, h: 20 }, { w: 1200, h: 800 }, ins);
  assert.equal(v.w / v.h, 1200 / 800); // the element's own aspect: drawn edge to edge
  assert.deepEqual(toPx(v, 1200, { x: 0, y: 0 }).y, 100); // top wall just under the overlays
  assert.equal(Math.round(toPx(v, 1200, { x: 0, y: 20 }).y), 740); // bottom wall just above the zoom cluster
  const left = toPx(v, 1200, { x: 0, y: 0 }).x, right = toPx(v, 1200, { x: 10, y: 0 }).x;
  assert.equal(Math.round((left + right) / 2), 600); // centred across the width
});

test('fit: a wide plan fills the safe width between the side margins', () => {
  const v = fitInsideInsets({ x: 5, y: -3, w: 40, h: 10 }, { w: 1000, h: 800 }, { top: 120, right: 16, bottom: 16, left: 16 });
  assert.equal(Math.round(toPx(v, 1000, { x: 5, y: -3 }).x), 16);
  assert.equal(Math.round(toPx(v, 1000, { x: 45, y: -3 }).x), 984);
});

test('fit: no room left after the insets gives the content back unchanged', () => {
  const c = { x: 0, y: 0, w: 10, h: 10 };
  assert.equal(fitInsideInsets(c, { w: 100, h: 100 }, { top: 60, right: 0, bottom: 60, left: 0 }), c);
});

test('insets within a pixel count as the same (no refit on sub-pixel jitter)', () => {
  assert.equal(sameInsets({ top: 10, right: 16, bottom: 60, left: 16 }, { top: 10.4, right: 16, bottom: 60.6, left: 16 }), true);
  assert.equal(sameInsets({ top: 10, right: 16, bottom: 60, left: 16 }, { top: 48, right: 16, bottom: 60, left: 16 }), false);
});
