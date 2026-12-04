import { test } from 'node:test';
import assert from 'node:assert/strict';
import { en } from '../../i18n/en.ts';
import type { AiAttachment, AiMessage, AiStreamEvent } from './aiApi.ts';
import {
  AI_ERROR_MESSAGES, AI_GENERIC_KEY, AI_IMAGE_FAILED_KEY, AI_IMAGE_MAX_BYTES, AI_NETWORK_KEY, AI_TOO_FAST_KEY,
  advanceTurn, aiAttachmentPath, applyStreamEvent, buildAiMessageBody, checkAiImage, classifyAiError, defaultStyleChoice,
  failTurn, needsStyleChoice, normalizeAiMessage, showRefineHint, splitBold, startTurn, threadImages,
} from './aiLogic.ts';
import type { StreamTurn } from './aiLogic.ts';

const apiError = (code: string, status: number) => Object.assign(new Error('Thông điệp tiếng Việt'), { name: 'ApiError', code, status });
/** What aiApi.sendMessage throws for an SSE `error` event: a code, no HTTP status. */
const sseError = (code: string) => Object.assign(new Error('x'), { code });

const lookup = (key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);

// --- classifyAiError ---------------------------------------------------------

test('every AI error key has English copy', () => {
  for (const key of [...Object.values(AI_ERROR_MESSAGES), AI_TOO_FAST_KEY, AI_NETWORK_KEY, AI_GENERIC_KEY, AI_IMAGE_FAILED_KEY]) {
    assert.equal(typeof lookup(key), 'string', key);
  }
});

test('image errors: picker, hidden tools, dropped photo, logged client bugs', () => {
  assert.equal(classifyAiError(apiError('AI_STYLE_REQUIRED', 422)).action, 'style');
  assert.equal(classifyAiError(apiError('DESIGN_STYLE_INACTIVE', 422)).action, 'style');
  assert.equal(classifyAiError(apiError('DESIGN_STYLE_INACTIVE', 422)).messageKey, 'ai.errors.DESIGN_STYLE_INACTIVE');
  assert.equal(classifyAiError(apiError('AI_IMAGE_EDIT_FORBIDDEN', 403)).action, 'forbidden');
  assert.equal(classifyAiError(apiError('INVALID_AI_IMAGE', 422)).action, 'invalidImage');
  for (const code of ['AI_MESSAGE_EMPTY', 'INVALID_AI_IMAGE_REQUEST', 'INVALID_BASE_IMAGE']) {
    assert.deepEqual(classifyAiError(apiError(code, 400)), { code, messageKey: AI_GENERIC_KEY, action: 'clientBug', known: true });
  }
});

test('SSE AI_PROVIDER_ERROR on an image request: the image sentence, retry allowed', () => {
  assert.deepEqual(classifyAiError(sseError('AI_PROVIDER_ERROR'), { image: true }), {
    code: 'AI_PROVIDER_ERROR', messageKey: AI_IMAGE_FAILED_KEY, action: 'none', known: true,
  });
});

test('404 AI_CONVERSATION_NOT_FOUND: drop the conversation and reload the list', () => {
  assert.deepEqual(classifyAiError(apiError('AI_CONVERSATION_NOT_FOUND', 404)), {
    code: 'AI_CONVERSATION_NOT_FOUND', messageKey: 'ai.errors.AI_CONVERSATION_NOT_FOUND', action: 'deselect', known: true,
  });
});

test('422 PROJECT_CLOSED locks the page, 422 AI_QUOTA_EXCEEDED locks sending', () => {
  assert.equal(classifyAiError(apiError('PROJECT_CLOSED', 422)).action, 'closed');
  assert.equal(classifyAiError(apiError('PROJECT_CLOSED', 422)).messageKey, 'ai.errors.PROJECT_CLOSED');
  assert.equal(classifyAiError(apiError('AI_QUOTA_EXCEEDED', 422)).action, 'quota');
  assert.equal(classifyAiError(apiError('AI_QUOTA_EXCEEDED', 422)).messageKey, 'ai.errors.AI_QUOTA_EXCEEDED');
});

test('503 AI not configured: one "not available" sentence for both codes', () => {
  for (const code of ['AI_PROVIDER_NOT_CONFIGURED', 'AI_PROMPT_NOT_CONFIGURED']) {
    assert.deepEqual(classifyAiError(apiError(code, 503)), { code, messageKey: 'ai.errors.unavailable', action: 'none', known: true });
  }
});

test('429 throttle: "too fast", with or without a code', () => {
  assert.equal(classifyAiError(apiError('', 429)).messageKey, AI_TOO_FAST_KEY);
  assert.equal(classifyAiError(apiError('TOO_MANY_REQUESTS', 429)).messageKey, AI_TOO_FAST_KEY);
});

test('SSE error AI_PROVIDER_ERROR: its own message, retry allowed', () => {
  assert.deepEqual(classifyAiError(sseError('AI_PROVIDER_ERROR')), {
    code: 'AI_PROVIDER_ERROR', messageKey: 'ai.errors.AI_PROVIDER_ERROR', action: 'none', known: true,
  });
});

test('network error, unknown code, our own error: no HTTP status or backend text shown', () => {
  assert.equal(classifyAiError(apiError('', 0)).messageKey, AI_NETWORK_KEY);
  assert.deepEqual(classifyAiError(apiError('SOMETHING_NEW', 500)), { code: 'SOMETHING_NEW', messageKey: AI_GENERIC_KEY, action: 'none', known: false });
  assert.equal(classifyAiError(new Error('The AI stream ended early.')).messageKey, AI_GENERIC_KEY);
  assert.equal(classifyAiError(null).messageKey, AI_GENERIC_KEY);
});

// --- stream turn -------------------------------------------------------------

const saved = (id: string, role: AiMessage['role'], content: string, attachments: AiAttachment[] = []): AiMessage => ({
  id, conversationId: 'c1', role, content, products: [], attachments, createdAt: '2026-11-27T00:00:00.000Z',
});

/** Runs events through the turn the way the page does. */
function run(events: AiStreamEvent[]) {
  const older = saved('m0', 'ASSISTANT', 'Earlier answer');
  const started = startTurn('c1', 'Which sofa fits?', 1000);
  let turn: StreamTurn = started.turn;
  let messages = [older, started.message];
  for (const event of events) {
    messages = applyStreamEvent(messages, turn, event);
    turn = advanceTurn(turn, event);
  }
  return { messages, turn, tempUserId: started.turn.userId };
}

test('stream: message → delta → products → done ends with the two saved messages', () => {
  const answer = saved('m2', 'ASSISTANT', 'Try the 2.4 m sofa.');
  const { messages, turn } = run([
    { event: 'message', data: saved('m1', 'USER', 'Which sofa fits?') },
    { event: 'status', data: { kind: 'SEARCHING_PRODUCTS' } },
    { event: 'delta', data: { text: 'Try the ' } },
    { event: 'delta', data: { text: '2.4 m sofa.' } },
    { event: 'products', data: { items: [] } },
    { event: 'done', data: { message: answer, generationId: 'g', usage: { inputTokens: 1, outputTokens: 1 }, quota: { limit: 10, used: 1 } } },
  ]);
  assert.deepEqual(messages.map((m) => m.id), ['m0', 'm1', 'm2']);
  assert.equal(turn.done, true);
});

test('error after `message`: the saved question stays, only the half-written answer goes', () => {
  const { messages, turn } = run([
    { event: 'message', data: saved('m1', 'USER', 'Which sofa fits?') },
    { event: 'delta', data: { text: 'Try the' } },
  ]);
  assert.equal(turn.userSaved, true);
  assert.equal(turn.userId, 'm1');
  assert.deepEqual(messages.map((m) => m.content), ['Earlier answer', 'Which sofa fits?', 'Try the']);
  const after = failTurn(messages, turn);
  assert.deepEqual(after.map((m) => m.id), ['m0', 'm1']);
});

test('error before `message` (HTTP error, no stream): the temporary question goes too', () => {
  const { messages, turn, tempUserId } = run([]);
  assert.ok(messages.some((m) => m.id === tempUserId));
  assert.deepEqual(failTurn(messages, turn).map((m) => m.id), ['m0']);
});

// --- room photos -------------------------------------------------------------

const attachment = (id: string, source: AiAttachment['source'], extra: Partial<AiAttachment> = {}): AiAttachment => ({
  id, url: `/ai-messages/m/attachments/${id}`, mimeType: 'image/png', sizeBytes: 10, source, styleId: null, baseAttachmentId: null, ...extra,
});

test('photo check before sending: PNG/JPEG/WebP up to 20 MB', () => {
  assert.equal(checkAiImage({ type: 'image/png', size: 1 }), null);
  assert.equal(checkAiImage({ type: 'image/JPEG', size: AI_IMAGE_MAX_BYTES }), null);
  assert.equal(checkAiImage({ type: 'image/webp', size: AI_IMAGE_MAX_BYTES + 1 }), 'size');
  assert.equal(checkAiImage({ type: 'image/gif', size: 1 }), 'type');
  assert.equal(checkAiImage({ type: 'image/heic', size: 1 }), 'type');
});

test('body: a question is { content } only, never styleId', () => {
  assert.equal(buildAiMessageBody({ content: '  Which sofa?  ', styleId: 's1' }), JSON.stringify({ content: 'Which sofa?' }));
});

test('body: a new photo is multipart, file wins over baseImageId', () => {
  const file = new File([new Uint8Array([1, 2])], 'room.png', { type: 'image/png' });
  const form = buildAiMessageBody({ content: ' more plants ', file, baseImageId: 'a1', styleId: 's1' });
  assert.ok(form instanceof FormData);
  assert.deepEqual([...form.keys()], ['file', 'content', 'styleId']);
  assert.equal(form.get('content'), 'more plants');
  assert.equal(form.get('styleId'), 's1');
  const bare = buildAiMessageBody({ content: '', file }) as FormData;
  assert.deepEqual([...bare.keys()], ['file']);
});

test('body: editing an image is JSON { baseImageId, content?, styleId? }', () => {
  assert.equal(buildAiMessageBody({ content: 'grey sofa', baseImageId: 'a1' }), JSON.stringify({ baseImageId: 'a1', content: 'grey sofa' }));
  assert.equal(buildAiMessageBody({ content: ' ', baseImageId: 'a1', styleId: 's2' }), JSON.stringify({ baseImageId: 'a1', styleId: 's2' }));
});

test('attachment path: only this API path gets the token', () => {
  assert.equal(aiAttachmentPath('m1', { id: 'a1', url: '/ai-messages/m1/attachments/a1' }), '/ai-messages/m1/attachments/a1');
  assert.equal(aiAttachmentPath('m1', { id: 'a1', url: 'https://evil.example/x' }), '/ai-messages/m1/attachments/a1');
  assert.equal(aiAttachmentPath('m1', { id: 'a1', url: '/ai-messages/m1/attachments/a1?x=1' }), '/ai-messages/m1/attachments/a1');
});

test('old messages without attachments render as before', () => {
  const old = { id: 'm', conversationId: 'c1', role: 'USER', content: 'hi', products: [], createdAt: '' } as unknown as AiMessage;
  assert.deepEqual(normalizeAiMessage(old).attachments, []);
});

test('stream: photo → GENERATING_IMAGE placeholder → caption → done with the AI image', () => {
  const photo = attachment('p1', 'UPLOAD');
  const drawn = attachment('ai1', 'AI', { styleId: 's1', baseAttachmentId: 'p1' });
  const started = startTurn('c1', '', 1000, [attachment('pending-upload-1000', 'UPLOAD')]);
  let turn = started.turn;
  let messages = [started.message];
  const step = (event: AiStreamEvent) => { messages = applyStreamEvent(messages, turn, event); turn = advanceTurn(turn, event); };
  step({ event: 'message', data: saved('m1', 'USER', '', [photo]) });
  step({ event: 'status', data: { kind: 'GENERATING_IMAGE' } });
  assert.deepEqual(messages.map((m) => m.id), ['m1', turn.assistantId], 'placeholder answer in place');
  step({ event: 'status', data: { kind: 'GENERATING_IMAGE' } });
  assert.equal(messages.length, 2, 'a second status adds nothing');
  step({ event: 'delta', data: { text: 'Your room in **Japandi**' } });
  assert.equal(messages[1].content, 'Your room in **Japandi**');
  step({ event: 'done', data: { message: saved('m2', 'ASSISTANT', 'Your room in **Japandi**', [drawn]), generationId: 'g', usage: { inputTokens: 1, outputTokens: 1 }, quota: { limit: 10, used: 2 } } });
  assert.deepEqual(messages.map((m) => m.id), ['m1', 'm2']);
  assert.equal(messages[1].attachments[0].source, 'AI');
});

test('stream: error while drawing removes the placeholder, the saved photo stays', () => {
  const started = startTurn('c1', '', 1000, []);
  let turn = started.turn;
  let messages = [started.message];
  for (const event of [
    { event: 'message', data: saved('m1', 'USER', '', [attachment('p1', 'UPLOAD')]) },
    { event: 'status', data: { kind: 'GENERATING_IMAGE' } },
  ] as AiStreamEvent[]) { messages = applyStreamEvent(messages, turn, event); turn = advanceTurn(turn, event); }
  assert.deepEqual(failTurn(messages, turn).map((m) => m.id), ['m1']);
});

test('thread images: an edit points at an earlier image, an AI image has its "before"', () => {
  const photo = attachment('p1', 'UPLOAD');
  const drawn = attachment('ai1', 'AI', { styleId: 's1', baseAttachmentId: 'p1' });
  const { byId, references } = threadImages([
    saved('m1', 'USER', '', [photo]),
    saved('m2', 'ASSISTANT', 'caption', [drawn]),
    saved('m3', 'USER', 'grey sofa', [drawn]),
    saved('m4', 'USER', 'other style', [photo]),
  ]);
  assert.equal(byId.get('p1')?.messageId, 'm1');
  assert.equal(byId.get('ai1')?.messageId, 'm2');
  assert.deepEqual([...references].sort(), ['m3:ai1', 'm4:p1']);
});

test('thread images: an AI image in a question is an edit even when the original is not loaded', () => {
  const { references } = threadImages([saved('m3', 'USER', '', [attachment('ai1', 'AI')])]);
  assert.deepEqual([...references], ['m3:ai1']);
});

test('style picker default: keep the AI image style, otherwise the project style', () => {
  assert.equal(defaultStyleChoice(null, 's-pref'), 's-pref');
  assert.equal(defaultStyleChoice({ source: 'UPLOAD' }, 's-pref'), 's-pref');
  assert.equal(defaultStyleChoice({ source: 'AI' }, 's-pref'), null);
  assert.equal(defaultStyleChoice(null, null), null);
});

test('style required before sending only when the project is known to have none', () => {
  const file = new File([new Uint8Array([1])], 'r.png', { type: 'image/png' });
  const none = { loaded: true, preferredStyleId: null };
  assert.equal(needsStyleChoice({ content: '', file }, null, none), true);
  assert.equal(needsStyleChoice({ content: '', file, styleId: 's1' }, null, none), false);
  assert.equal(needsStyleChoice({ content: '', file }, null, { loaded: false, preferredStyleId: null }), false);
  assert.equal(needsStyleChoice({ content: '', baseImageId: 'ai1' }, { source: 'AI' }, none), false);
  assert.equal(needsStyleChoice({ content: '', baseImageId: 'p1' }, { source: 'UPLOAD' }, none), true);
  assert.equal(needsStyleChoice({ content: 'hi' }, null, none), false);
});

test('refine hint: AI image, same style, no words', () => {
  const ai = { source: 'AI' as const, styleId: 's1' };
  assert.equal(showRefineHint(ai, null, ''), true);
  assert.equal(showRefineHint(ai, 's1', '  '), true);
  assert.equal(showRefineHint(ai, 's1', 'grey sofa'), false);
  assert.equal(showRefineHint(ai, 's2', ''), false);
  assert.equal(showRefineHint({ source: 'UPLOAD', styleId: null }, null, ''), false);
});

test('bold runs of a caption', () => {
  assert.deepEqual(splitBold('Room in **Japandi** style'), [
    { text: 'Room in ', bold: false }, { text: 'Japandi', bold: true }, { text: ' style', bold: false },
  ]);
  assert.deepEqual(splitBold('no markup'), [{ text: 'no markup', bold: false }]);
  assert.deepEqual(splitBold('a ** b'), [{ text: 'a ** b', bold: false }]);
});
