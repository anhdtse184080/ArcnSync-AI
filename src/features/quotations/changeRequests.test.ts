/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeRequestsLeft } from './changeRequests.ts';
import { errorText, t } from '../../i18n/index.ts';

test('changeRequestsLeft: limit minus used, never below 0', () => {
  assert.equal(changeRequestsLeft({ changeRequestsUsed: 0, changeRequestLimit: 3 }), 3);
  assert.equal(changeRequestsLeft({ changeRequestsUsed: 2, changeRequestLimit: 3 }), 1);
  assert.equal(changeRequestsLeft({ changeRequestsUsed: 3, changeRequestLimit: 3 }), 0);
  assert.equal(changeRequestsLeft({ changeRequestsUsed: 5, changeRequestLimit: 3 }), 0);
});

test('changeRequestsLeft: null when the backend sent no counts', () => {
  assert.equal(changeRequestsLeft({}), null);
  assert.equal(changeRequestsLeft({ changeRequestsUsed: 1 }), null);
});

test('QUOTATION_CHANGE_LIMIT_REACHED reads the same as the disabled button tooltip', () => {
  assert.equal(errorText({ code: 'QUOTATION_CHANGE_LIMIT_REACHED', details: { limit: 3, used: 3 } }), t('quotation.noChangeRequestsLeft'));
  assert.equal(t('quotation.changeRequestsLeft', { n: 1 }), '1 change request left');
  assert.equal(t('quotation.changeRequestsLeft', { n: 2 }), '2 change requests left');
});
