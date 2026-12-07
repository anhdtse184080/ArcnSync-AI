import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeDrafts } from './roomDrafts.ts';

const row = (count: number, dirty: boolean, ready: boolean) => ({ count, dirty, ready });

test('drafts summary: nothing to show for no rows', () => {
  assert.deepEqual(summarizeDrafts([]), { rooms: 0, changes: 0, dirty: 0, notReady: 0 });
});

test('drafts summary: Kitchen 4 changes and WC 1 change read as 2 rooms · 5 changes', () => {
  assert.deepEqual(summarizeDrafts([row(4, true, false), row(1, false, false)]), { rooms: 2, changes: 5, dirty: 1, notReady: 2 });
});

test('drafts summary: a ready room is not counted as not ready; a ready room edited again is dirty', () => {
  assert.deepEqual(summarizeDrafts([row(3, false, true), row(2, true, true), row(1, false, false)]), { rooms: 3, changes: 6, dirty: 1, notReady: 1 });
});

test('drafts summary: a room with only comment ticks counts as a room but has no change to mark ready', () => {
  assert.deepEqual(summarizeDrafts([row(0, true, false)]), { rooms: 1, changes: 0, dirty: 1, notReady: 0 });
});
