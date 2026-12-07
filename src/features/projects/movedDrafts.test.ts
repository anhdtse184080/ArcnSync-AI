/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedDraftsByTarget, movedDraftsMessages } from './movedDrafts.ts';

const names: Record<string, string> = { b: 'Bình', c: 'Chi' };
const nameOf = (id: string) => names[id];

test('movedDraftsByTarget: nothing moved → []', () => {
  assert.deepEqual(movedDraftsByTarget(undefined), []);
  assert.deepEqual(movedDraftsByTarget([]), []);
  assert.deepEqual(movedDraftsByTarget([{ roomId: 'k', fromDesignerId: 'a', toDesignerId: 'b', count: 0 }]), []);
});

test('movedDraftsMessages: one room A → B names B', () => {
  assert.deepEqual(
    movedDraftsMessages([{ roomId: 'kitchen', fromDesignerId: 'a', toDesignerId: 'b', count: 1 }], nameOf, 'lead'),
    ['Moved 1 draft to Bình'],
  );
});

test('movedDraftsMessages: several rooms are summed per target; the Lead reads "the Lead"', () => {
  const moved = [
    { roomId: 'k', fromDesignerId: 'a', toDesignerId: 'b', count: 1 },
    { roomId: 'l', fromDesignerId: 'a', toDesignerId: 'lead', count: 2 },
    { roomId: 'm', fromDesignerId: 'c', toDesignerId: 'b', count: 1 },
  ];
  assert.deepEqual(movedDraftsByTarget(moved), [{ toDesignerId: 'b', count: 2 }, { toDesignerId: 'lead', count: 2 }]);
  assert.deepEqual(movedDraftsMessages(moved, nameOf, 'lead'), ['Moved 2 drafts to Bình', 'Moved 2 drafts to the Lead']);
});
