/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelledByReopen, changeNoteKey, quotationChipValue } from './quotationStatus.ts';
import { t } from '../../i18n/index.ts';

const reopened = { status: 'CHANGES_REQUESTED' as const, cancelReason: 'LAYOUT_REOPENED' as const };

test('cancelledByReopen: only LAYOUT_REOPENED; null or missing (older backend) is not', () => {
  assert.equal(cancelledByReopen(reopened), true);
  assert.equal(cancelledByReopen({ cancelReason: null }), false);
  assert.equal(cancelledByReopen({}), false);
});

test('quotationChipValue: Cancelled after a reopen, else Expired past its date, else the status', () => {
  assert.equal(quotationChipValue(reopened), 'CANCELLED');
  assert.equal(quotationChipValue(reopened, true), 'CANCELLED');
  assert.equal(quotationChipValue({ status: 'SENT' }, true), 'EXPIRED');
  assert.equal(quotationChipValue({ status: 'CHANGES_REQUESTED' }), 'CHANGES_REQUESTED');
  assert.equal(quotationChipValue({ status: 'SENT', cancelReason: null }), 'SENT');
  assert.equal(t(`status.quotation.${quotationChipValue(reopened)}`), 'Cancelled');
});

test('changeNoteKey: the reopen text for every role, the change-request text otherwise', () => {
  const text = 'Cancelled because the layout was reopened. A new quotation comes after products are chosen again.';
  for (const homeowner of [true, false]) assert.equal(t(changeNoteKey(reopened, homeowner)!), text);
  assert.equal(changeNoteKey({ status: 'CHANGES_REQUESTED' }, true), 'quotation.changesRequestedHomeowner');
  assert.equal(changeNoteKey({ status: 'CHANGES_REQUESTED', cancelReason: null }, false), 'quotation.changesRequestedTeam');
  assert.equal(changeNoteKey({ status: 'SENT' }, true), null);
  assert.equal(changeNoteKey({ status: 'ACCEPTED' }, false), null);
});
