// No '@/' runtime imports here: aiLogic.test.ts loads this file with plain `node --test`.
import type { AiAttachment, AiMessage, AiSendInput, AiStreamEvent } from './aiApi';

/**
 * AI chat error codes → i18n key. Branch on the backend `code` ({ code, message, details }), never on the message,
 * and never show the HTTP status. 429 is matched on the status: the throttle may answer without an AI code.
 */
export const AI_ERROR_MESSAGES = {
  AI_CONVERSATION_NOT_FOUND: 'ai.errors.AI_CONVERSATION_NOT_FOUND',
  PROJECT_CLOSED: 'ai.errors.PROJECT_CLOSED',
  AI_QUOTA_EXCEEDED: 'ai.errors.AI_QUOTA_EXCEEDED',
  AI_PROVIDER_NOT_CONFIGURED: 'ai.errors.unavailable',
  AI_PROMPT_NOT_CONFIGURED: 'ai.errors.unavailable',
  /** SSE `error` mid-answer: the model failed, the request is not counted. */
  AI_PROVIDER_ERROR: 'ai.errors.AI_PROVIDER_ERROR',
  INSUFFICIENT_ROLE: 'ai.errors.INSUFFICIENT_ROLE',
  // Room photo restyling (Customer only)
  AI_IMAGE_EDIT_FORBIDDEN: 'ai.errors.AI_IMAGE_EDIT_FORBIDDEN',
  INVALID_AI_IMAGE: 'ai.errors.INVALID_AI_IMAGE',
  AI_STYLE_REQUIRED: 'ai.errors.AI_STYLE_REQUIRED',
  DESIGN_STYLE_INACTIVE: 'ai.errors.DESIGN_STYLE_INACTIVE',
  DESIGN_STYLE_NOT_FOUND: 'ai.errors.DESIGN_STYLE_INACTIVE',
  /** 400s the page should never cause (both file and baseImageId, an image that isn't in the conversation…). */
  AI_MESSAGE_EMPTY: 'ai.errors.generic',
  INVALID_AI_IMAGE_REQUEST: 'ai.errors.generic',
  INVALID_BASE_IMAGE: 'ai.errors.generic',
} as const;

export const AI_TOO_FAST_KEY = 'ai.errors.tooFast';
export const AI_NETWORK_KEY = 'ai.errors.network';
export const AI_GENERIC_KEY = 'ai.errors.generic';
/** SSE `error` while drawing: the photo was refused or the provider failed; not counted. */
export const AI_IMAGE_FAILED_KEY = 'ai.errors.AI_IMAGE_PROVIDER_ERROR';

/**
 * What the page does besides showing the message: drop the conversation and reload the list (deselect),
 * lock sending and New chat (closed), lock sending (quota), open the style picker (style), hide the image tools
 * (forbidden), drop the chosen photo (invalidImage), log a request the page should never have sent (clientBug).
 */
export type AiErrorAction = 'deselect' | 'closed' | 'quota' | 'style' | 'forbidden' | 'invalidImage' | 'clientBug' | 'none';

export interface AiError {
  /** Backend code, '' when there is none (network error, an error of our own). */
  code: string;
  messageKey: string;
  action: AiErrorAction;
  /** False for a code this table doesn't know: the caller logs it. */
  known: boolean;
}

const ACTIONS: Partial<Record<string, AiErrorAction>> = {
  AI_CONVERSATION_NOT_FOUND: 'deselect',
  PROJECT_CLOSED: 'closed',
  AI_QUOTA_EXCEEDED: 'quota',
  AI_STYLE_REQUIRED: 'style',
  DESIGN_STYLE_INACTIVE: 'style',
  DESIGN_STYLE_NOT_FOUND: 'style',
  AI_IMAGE_EDIT_FORBIDDEN: 'forbidden',
  INVALID_AI_IMAGE: 'invalidImage',
  AI_MESSAGE_EMPTY: 'clientBug',
  INVALID_AI_IMAGE_REQUEST: 'clientBug',
  INVALID_BASE_IMAGE: 'clientBug',
};

const isMapped = (code: string): code is keyof typeof AI_ERROR_MESSAGES => Object.hasOwn(AI_ERROR_MESSAGES, code);

/** `image`: the request carried a photo or an image to edit (its SSE `error` gets the image sentence). */
export function classifyAiError(error: unknown, { image = false }: { image?: boolean } = {}): AiError {
  const e = (typeof error === 'object' && error !== null ? error : {}) as { name?: unknown; code?: unknown; status?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const status = typeof e.status === 'number' ? e.status : 0;
  if (status === 429) return { code, messageKey: AI_TOO_FAST_KEY, action: 'none', known: true };
  if (image && code === 'AI_PROVIDER_ERROR') return { code, messageKey: AI_IMAGE_FAILED_KEY, action: 'none', known: true };
  if (isMapped(code)) return { code, messageKey: AI_ERROR_MESSAGES[code], action: ACTIONS[code] ?? 'none', known: true };
  // the request never reached the server
  if (e.name === 'ApiError' && !code && !status) return { code, messageKey: AI_NETWORK_KEY, action: 'none', known: true };
  return { code, messageKey: AI_GENERIC_KEY, action: 'none', known: false };
}

/** One question being answered: the temporary ids on screen until the server's messages replace them. */
export interface StreamTurn {
  conversationId: string;
  /** Temporary id, then the saved message's id once `message` arrives. */
  userId: string;
  assistantId: string;
  /** `message` arrived: the question is saved on the server and stays in the thread whatever happens next. */
  userSaved: boolean;
  /** `done` arrived. */
  done: boolean;
}

/** `attachments`: what the question shows until the server's copy arrives (the photo being sent, the image edited). */
export function startTurn(
  conversationId: string, content: string, now = Date.now(), attachments: AiAttachment[] = [],
): { turn: StreamTurn; message: AiMessage } {
  const turn: StreamTurn = { conversationId, userId: `pending-user-${now}`, assistantId: `pending-assistant-${now}`, userSaved: false, done: false };
  return { turn, message: { id: turn.userId, conversationId, role: 'USER', content, products: [], attachments, createdAt: new Date(now).toISOString() } };
}

const assistantDraft = (turn: StreamTurn, patch: Partial<AiMessage>): AiMessage => ({
  id: turn.assistantId, conversationId: turn.conversationId, role: 'ASSISTANT', content: '', products: [], attachments: [], createdAt: new Date().toISOString(), ...patch,
});

/** The turn after an event; pass the turn from BEFORE the event to applyStreamEvent. */
export function advanceTurn(turn: StreamTurn, event: AiStreamEvent): StreamTurn {
  if (event.event === 'message') return { ...turn, userId: event.data.id, userSaved: true };
  if (event.event === 'done') return { ...turn, done: true };
  return turn;
}

/**
 * Applies one SSE event to the thread. `status: GENERATING_IMAGE` puts an empty answer in place, where the page draws
 * the "redrawing" placeholder until `done` brings the image; other statuses and `error` change nothing here.
 */
export function applyStreamEvent(messages: AiMessage[], turn: StreamTurn, event: AiStreamEvent): AiMessage[] {
  const has = messages.some((m) => m.id === turn.assistantId);
  switch (event.event) {
    case 'status':
      return event.data.kind === 'GENERATING_IMAGE' && !has ? [...messages, assistantDraft(turn, {})] : messages;
    case 'message':
      return messages.map((m) => (m.id === turn.userId ? event.data : m));
    case 'delta':
      return has
        ? messages.map((m) => (m.id === turn.assistantId ? { ...m, content: m.content + event.data.text } : m))
        : [...messages, assistantDraft(turn, { content: event.data.text })];
    case 'products':
      return has
        ? messages.map((m) => (m.id === turn.assistantId ? { ...m, products: event.data.items } : m))
        : [...messages, assistantDraft(turn, { products: event.data.items })];
    case 'done':
      return has ? messages.map((m) => (m.id === turn.assistantId ? event.data.message : m)) : [...messages, event.data.message];
    default:
      return messages;
  }
}

/**
 * The answer failed. The half-written answer goes; the question stays once the server saved it (`message` arrived),
 * so the error and "Try again" sit under it. Before that (an HTTP error, not a stream) the temporary question goes too.
 */
export function failTurn(messages: AiMessage[], turn: StreamTurn): AiMessage[] {
  return messages.filter((m) => m.id !== turn.assistantId && (turn.userSaved || m.id !== turn.userId));
}

/** Messages saved before images existed have no `attachments` (and maybe no `products`). */
export function normalizeAiMessage(message: AiMessage): AiMessage {
  return { ...message, products: message.products ?? [], attachments: message.attachments ?? [] };
}

// --- Room photos -------------------------------------------------------------

export const AI_IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];
/** For <input type="file" accept>. */
export const AI_IMAGE_ACCEPT = AI_IMAGE_TYPES.join(',');
export const AI_IMAGE_MAX_BYTES = 20 * 1024 * 1024;

/** Why a chosen file can't be sent ('type' | 'size'), or null. Checked before any request. */
export function checkAiImage(file: { type: string; size: number }): 'type' | 'size' | null {
  if (!AI_IMAGE_TYPES.includes(file.type.toLowerCase())) return 'type';
  if (file.size > AI_IMAGE_MAX_BYTES) return 'size';
  return null;
}

export const isImageRequest = (input: AiSendInput) => !!input.file || !!input.baseImageId;

/**
 * The request body. A photo → multipart (`file`, `content?`, `styleId?`); an image to edit → JSON
 * `{ baseImageId, content?, styleId? }`; a question → `{ content }` only. Never `file` with `baseImageId`, never
 * `styleId` without an image (both are 400s).
 */
export function buildAiMessageBody(input: AiSendInput): FormData | string {
  const content = input.content.trim();
  if (input.file) {
    const form = new FormData();
    form.append('file', input.file);
    if (content) form.append('content', content);
    if (input.styleId) form.append('styleId', input.styleId);
    return form;
  }
  if (input.baseImageId) {
    return JSON.stringify({
      baseImageId: input.baseImageId,
      ...(content ? { content } : {}),
      ...(input.styleId ? { styleId: input.styleId } : {}),
    });
  }
  return JSON.stringify({ content });
}

/** Only this API's attachment paths get the Bearer token; anything else is rebuilt from the ids. */
const SAFE_ATTACHMENT_PATH = /^\/ai-messages\/[^/?#]+\/attachments\/[^/?#]+$/;
export function aiAttachmentPath(messageId: string, attachment: Pick<AiAttachment, 'id' | 'url'>): string {
  return SAFE_ATTACHMENT_PATH.test(attachment.url)
    ? attachment.url
    : `/ai-messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachment.id)}`;
}

/** An image and the message it is first shown in (its download path belongs to that message). */
export interface ThreadImage { messageId: string; attachment: AiAttachment }

/**
 * Images of the loaded thread. `byId`: each attachment where it first appears (for "Compare before / after").
 * `references`: `messageId:attachmentId` of the images a question only points at (an edit of an image shown earlier,
 * or of an AI image): drawn as a small "Editing this image" thumbnail, not again in full.
 */
export function threadImages(messages: AiMessage[]): { byId: Map<string, ThreadImage>; references: Set<string> } {
  const byId = new Map<string, ThreadImage>();
  const references = new Set<string>();
  for (const message of messages) {
    for (const attachment of message.attachments) {
      const seen = byId.has(attachment.id);
      if (message.role === 'USER' && (seen || attachment.source === 'AI')) references.add(`${message.id}:${attachment.id}`);
      if (!seen) byId.set(attachment.id, { messageId: message.id, attachment });
    }
  }
  return { byId, references };
}

/**
 * The style picker's first choice: editing an AI image keeps its style (null = send no `styleId`); a new photo or an
 * edit of the customer's own photo starts on the project's preferred style (null when the project has none).
 */
export function defaultStyleChoice(base: Pick<AiAttachment, 'source'> | null, preferredStyleId: string | null): string | null {
  return base?.source === 'AI' ? null : preferredStyleId;
}

/**
 * The image must be drawn in a style the server can't find: no choice, not an AI image to keep the style of, and the
 * project is known to have no preferred style. (When the project is unknown the server decides: AI_STYLE_REQUIRED.)
 */
export function needsStyleChoice(
  input: AiSendInput, base: Pick<AiAttachment, 'source'> | null, project: { loaded: boolean; preferredStyleId: string | null },
): boolean {
  return isImageRequest(input) && !input.styleId && base?.source !== 'AI' && project.loaded && !project.preferredStyleId;
}

/** Editing an AI image in its own style with no words: the server redraws it instead of a targeted edit. */
export function showRefineHint(base: Pick<AiAttachment, 'source' | 'styleId'> | null, styleId: string | null, content: string): boolean {
  return base?.source === 'AI' && (styleId === null || styleId === base.styleId) && !content.trim();
}

/** `**bold**` runs of an answer (the image caption names the style in bold); the rest stays plain text. */
export function splitBold(text: string): { text: string; bold: boolean }[] {
  const parts: { text: string; bold: boolean }[] = [];
  const re = /\*\*([^*\n]+?)\*\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), bold: false });
    parts.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), bold: false });
  return parts;
}
