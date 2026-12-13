import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { en } from '../../i18n/en.ts';
import { stageNext } from './stageNext.ts';
import type { StageFacts } from './stageNext.ts';

const today = '2026-12-14';
type Contract = NonNullable<StageFacts['contract']>;
type M = Contract['milestones'][number];
const stages = ['DEPOSIT', 'LAYOUT_2D', 'RENDER_3D', 'FINAL_PACKAGE'] as const;
/** Signed contract with the first `paid` installments paid and, when `due`, the next one invoiced. */
const signed = (paid: number, due: boolean): Contract => ({
  status: 'ACTIVE', esignStatus: 'SIGNED', unsignedFile: null,
  milestones: stages.map((stageType, i): M => ({
    id: stageType, seqNo: i + 1, name: stageType, stageType, amount: '1', dueDate: null,
    status: i < paid ? 'PAID' : i === paid && due ? 'INVOICED' : 'PENDING',
  })),
});
const draft = (esignStatus: 'NOT_SENT' | 'AWAITING_CUSTOMER', pdf = true): Contract => ({
  ...signed(0, false), status: 'DRAFT', esignStatus, unsignedFile: pdf ? { hash: 'h', fileName: 'c.pdf' } as Contract['unsignedFile'] : null,
});
const at = (role: Parameters<typeof stageNext>[0], f: Omit<StageFacts, 'today'>) => stageNext(role, { ...f, today });

test('the homeowner is asked to sign, then to pay the deposit', () => {
  assert.equal(at('homeowner', { status: 'CONTRACT_PENDING', contract: null })?.act, false);
  assert.equal(at('homeowner', { status: 'CONTRACT_PENDING', contract: draft('AWAITING_CUSTOMER') })?.key, 'sign');
  const pay = at('homeowner', { status: 'CONTRACT_PENDING', contract: signed(0, true) });
  assert.deepEqual([pay?.key, pay?.to, pay?.act, pay?.milestone?.id], ['pay', 'payments', true, 'DEPOSIT']);
});

test('after the layout is approved the homeowner pays; a version waiting for review comes first', () => {
  const contract = signed(1, true);
  assert.equal(at('homeowner', { status: 'PRODUCT_SELECTION', contract })?.key, 'pay');
  assert.equal(at('homeowner', { status: 'PRODUCT_SELECTION', contract, reviewing: true }), null);
  assert.equal(at('homeowner', { status: 'PRODUCT_SELECTION', contract: signed(2, false) }), null);
  assert.equal(at('designer', { status: 'PRODUCT_SELECTION', contract, lead: true })?.key, 'waitPayment');
  // the 3D installment does not stop the Lead from changing products
  assert.equal(at('designer', { status: 'PRODUCT_SELECTION', contract: signed(2, true), lead: true }), null);
});

test('staff see whether the contract still has to be sent', () => {
  assert.equal(at('staff', { status: 'CONTRACT_PENDING', contract: draft('NOT_SENT', false) })?.key, 'uploadContract');
  assert.equal(at('staff', { status: 'CONTRACT_PENDING', contract: draft('NOT_SENT') })?.key, 'sendContract');
  assert.equal(at('staff', { status: 'CONTRACT_PENDING', contract: draft('AWAITING_CUSTOMER') })?.key, 'waitSignature');
  assert.equal(at('staff', { status: 'CONTRACT_PENDING', contract: signed(0, true) })?.key, 'waitDeposit');
});

test('the quotation can be answered up to its last valid day', () => {
  const quote = (validUntil: string) => ({ status: 'QUOTING' as const, contract: signed(2, true), quotation: { status: 'SENT' as const, validUntil } });
  assert.equal(at('homeowner', quote(today))?.key, 'reviewQuote');
  assert.equal(at('homeowner', quote('2026-12-13'))?.key, 'quoteExpired');
  const staff = at('staff', quote('2026-12-13'));
  assert.deepEqual([staff?.key, staff?.act], ['extendQuote', true]);
  assert.equal(at('designer', quote('2026-12-13'))?.key, 'quoteExpiredTeam');
});

test('an accepted quotation moves everyone on to the handover', () => {
  const accepted = { status: 'QUOTING' as const, quotation: { status: 'ACCEPTED' as const, validUntil: today } };
  const open = { ...accepted, contract: signed(3, false) };
  assert.equal(at('homeowner', { ...accepted, contract: signed(2, true), handover: 'NOT_SUBMITTED' })?.key, 'pay');
  assert.equal(at('designer', { ...accepted, contract: signed(2, true), handover: 'NOT_SUBMITTED', lead: true })?.key, 'waitPayment');
  assert.equal(at('homeowner', { ...open, handover: 'NOT_SUBMITTED' })?.key, 'handoverPreparing');
  assert.equal(at('staff', { ...open, handover: 'NOT_SUBMITTED' })?.key, 'handoverPreparingTeam');
  assert.equal(at('designer', { ...open, handover: 'NOT_SUBMITTED', lead: true })?.key, 'prepareHandover');
  assert.equal(at('designer', { ...open, handover: 'NOT_SUBMITTED' })?.act, false);
  assert.equal(at('homeowner', { ...open, handover: 'SUBMITTED' })?.key, 'reviewHandover');
  assert.equal(at('homeowner', { ...accepted, contract: signed(3, true), handover: 'APPROVED' })?.milestone?.id, 'FINAL_PACKAGE');
});

test('nothing is claimed before the data is loaded', () => {
  assert.equal(at('homeowner', { status: 'CONTRACT_PENDING' }), null);
  assert.equal(at('homeowner', { status: 'QUOTING' }), null);
  assert.equal(at('staff', { status: 'QUOTING' }), null);
});

test('every key has a sentence', async () => {
  const source = await readFile(new URL('./stageNext.ts', import.meta.url), 'utf8');
  const places = ['contract', 'payments', 'quotation', 'handover'];
  const keys = [...source.matchAll(/\b(?:act|wait)\(([^;]*?)\)/g)]
    .flatMap((m) => [...m[1].matchAll(/'([a-z][A-Za-z]+)'/g)].map((k) => k[1]))
    .filter((k) => !places.includes(k));
  assert.ok(keys.length > 15);
  for (const k of keys) assert.ok(k in en.stageNext, `missing stageNext.${k}`);
});
