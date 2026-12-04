import { apiFetch, apiRequest, buildApiError, fetchApiBlob } from '@/services/authService';
import { buildAiMessageBody, normalizeAiMessage } from './aiLogic';

export interface AiQuota { limit: number; used: number }
export interface AiConversation {
  id: string;
  projectId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface AiConversationPage {
  items: AiConversation[];
  page: number;
  limit: number;
  total: number;
  quota: AiQuota;
}
export interface AiConversationDetail extends AiConversation { quota: AiQuota }
export interface AiSuggestedProduct {
  id: string;
  name: string;
  price: string;
  unit: string;
  categoryName: string | null;
  supplierName: string | null;
  styleNames: string[];
  thumbnailUrl: string | null;
}
/**
 * A room photo the customer sent (UPLOAD) or the AI's redrawn image (AI). `url` is an API path behind the Bearer token
 * (`/ai-messages/:messageId/attachments/:attachmentId`): never put it in <img src>.
 */
export interface AiAttachment {
  id: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  source: 'UPLOAD' | 'AI';
  /** AI images: the style they were drawn in. */
  styleId: string | null;
  /** AI images: the image they were drawn from. */
  baseAttachmentId: string | null;
}
export interface AiMessage {
  id: string;
  conversationId: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  products: AiSuggestedProduct[];
  /** Empty for questions and answers, and for every message sent before images existed. */
  attachments: AiAttachment[];
  createdAt: string;
}
export interface AiMessagePage { items: AiMessage[]; hasMore: boolean }
export type AiStatusKind = 'SEARCHING_STYLES' | 'SEARCHING_PRODUCTS' | 'GENERATING_IMAGE';
/**
 * One send: a question `{ content }`, a new room photo (`file`), or an image of this conversation to edit further
 * (`baseImageId`). `styleId` only goes with an image; without it the server keeps the edited AI image's style, or
 * uses the project's preferred style.
 */
export interface AiSendInput {
  content: string;
  file?: File | null;
  baseImageId?: string | null;
  styleId?: string | null;
}
export interface AiStreamDone {
  message: AiMessage;
  generationId: string;
  usage: { inputTokens: number; outputTokens: number };
  quota: AiQuota;
}
export type AiStreamEvent =
  | { event: 'message'; data: AiMessage }
  | { event: 'status'; data: { kind: AiStatusKind } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'products'; data: { items: AiSuggestedProduct[] } }
  | { event: 'done'; data: AiStreamDone }
  | { event: 'error'; data: { code: string; message: string } };

export type KnowledgeSourceType = 'COMPLETED_PROJECT' | 'PRODUCT' | 'STYLE_GUIDE';
export interface KnowledgeIndexStatus {
  sourceType: KnowledgeSourceType;
  chunks: number;
  lastIndexedAt: string | null;
}

const enc = encodeURIComponent;

async function* readSse(response: Response): AsyncGenerator<AiStreamEvent> {
  if (!response.body) throw new Error('The AI response stream was empty.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName = 'message';
  let dataLines: string[] = [];

  const parseFrame = (frame: string): AiStreamEvent | null => {
    eventName = 'message';
    dataLines = [];
    for (const line of frame.split(/\r?\n/)) {
      if (!line || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') eventName = value;
      if (field === 'data') dataLines.push(value);
    }
    if (!dataLines.length) return null;
    return { event: eventName, data: JSON.parse(dataLines.join('\n')) } as AiStreamEvent;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let boundary = buffer.search(/\r?\n\r?\n/);
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        const separator = buffer.slice(boundary).match(/^\r?\n\r?\n/)?.[0] ?? '\n\n';
        buffer = buffer.slice(boundary + separator.length);
        const parsed = parseFrame(frame);
        if (parsed) yield parsed;
        boundary = buffer.search(/\r?\n\r?\n/);
      }
      if (done) break;
    }
    if (buffer.trim()) {
      const parsed = parseFrame(buffer);
      if (parsed) yield parsed;
    }
  } finally {
    reader.releaseLock();
  }
}

/** Messages from before images existed may come without `attachments`. */
function normalizeEvent(event: AiStreamEvent): AiStreamEvent {
  if (event.event === 'message') return { ...event, data: normalizeAiMessage(event.data) };
  if (event.event === 'done') return { ...event, data: { ...event.data, message: normalizeAiMessage(event.data.message) } };
  return event;
}

/**
 * Sends a question, a room photo (multipart, the browser sets the boundary) or an edit of an image of the conversation
 * (JSON), and reads the SSE answer. No client timeout: an image takes 30–90 s. Errors before the stream are JSON
 * (ApiError with `code`); an SSE `error` throws an Error with its `code` and no status.
 */
export async function sendAiMessage(
  conversationId: string,
  input: AiSendInput,
  { signal, onEvent }: { signal?: AbortSignal; onEvent: (event: AiStreamEvent) => void },
) {
  const response = await apiFetch(`/ai-conversations/${enc(conversationId)}/messages`, {
    method: 'POST',
    headers: { Accept: 'text/event-stream' },
    body: buildAiMessageBody(input),
    signal,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw buildApiError(response.status, body, `AI request failed (${response.status}).`);
  }
  for await (const event of readSse(response)) {
    if (event.event === 'error') {
      const e = new Error(event.data.message) as Error & { code?: string };
      e.code = event.data.code;
      throw e;
    }
    onEvent(normalizeEvent(event));
  }
}

export const aiApi = {
  listConversations: (projectId: string, page = 1, limit = 100) =>
    apiRequest<AiConversationPage>(`/projects/${enc(projectId)}/ai-conversations?page=${page}&limit=${limit}`),
  createConversation: (projectId: string, title?: string) =>
    apiRequest<AiConversation>(`/projects/${enc(projectId)}/ai-conversations`, {
      method: 'POST', body: JSON.stringify(title?.trim() ? { title: title.trim() } : {}),
    }),
  getConversation: (id: string) => apiRequest<AiConversationDetail>(`/ai-conversations/${enc(id)}`),
  getMessages: async (id: string, before?: string, limit = 30) => {
    const query = new URLSearchParams({ limit: String(limit) });
    if (before) query.set('before', before);
    const page = await apiRequest<AiMessagePage>(`/ai-conversations/${enc(id)}/messages?${query}`);
    return { ...page, items: page.items.map(normalizeAiMessage) };
  },
  sendMessage: sendAiMessage,
  /** An image of a message (GET /ai-messages/:id/attachments/:attachmentId). 404 AI_ATTACHMENT_NOT_FOUND. */
  fetchAttachment: (path: string, signal?: AbortSignal) => fetchApiBlob(path, signal),
  getKnowledgeIndex: (sourceType?: KnowledgeSourceType) => {
    const query = sourceType ? `?sourceType=${encodeURIComponent(sourceType)}` : '';
    return apiRequest<KnowledgeIndexStatus[]>(`/admin/knowledge-chunks${query}`);
  },
};
