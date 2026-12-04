import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { useBlocker, useParams } from 'react-router-dom';
import { Bot, ImagePlus, MessageSquarePlus, RotateCcw, Sparkles } from 'lucide-react';
import { AppShell, Banner, Button, ErrorState, Modal, PageHeader, Skeleton, toast } from '@/components/ui';
import { formatDateTime, t } from '@/i18n';
import { getCurrentUser } from '@/services/authService';
import { designStyleService } from '@/services/designStyleService';
import type { DesignStyle } from '@/services/designStyleService';
import type { UserRole } from '@/types/role';
import { projectApi } from '@/features/projects/projectApi';
import type { ProjectStatus } from '@/features/projects/projectApi';
import { aiApi } from './aiApi';
import type { AiAttachment, AiConversation, AiConversationDetail, AiMessage, AiQuota, AiSendInput, AiStatusKind } from './aiApi';
import { AiImageCache } from './aiImageCache';
import {
  advanceTurn, applyStreamEvent, checkAiImage, classifyAiError, defaultStyleChoice, failTurn, isImageRequest,
  needsStyleChoice, startTurn, threadImages,
} from './aiLogic';
import type { AiError, ThreadImage } from './aiLogic';
import { AiComposer } from './AiComposer';
import type { ComposerNote } from './AiComposer';
import { AiMessageBubble } from './AiImageViews';

const PAGE_SIZE = 30;
const MAX_LENGTH = 2000;
/** Within this many px of the bottom, a new message or streamed text keeps the thread scrolled down. */
const STICK_PX = 80;

const backPath = (role: UserRole, id: string) => role === 'homeowner'
  ? `/homeowner/projects/${encodeURIComponent(id)}`
  : role === 'designer' ? `/designer/projects/${encodeURIComponent(id)}` : `/staff/projects/${encodeURIComponent(id)}`;

/** Classifies by backend `code`; an unmapped code is logged, the user gets the generic sentence. */
function classify(e: unknown, image = false): AiError {
  const c = classifyAiError(e, { image });
  if (!c.known) console.warn('[ai] unmapped error', c.code || e);
  return c;
}

const hasFiles = (e: DragEvent) => [...e.dataTransfer.types].includes('Files');

/**
 * The answer to this request failed after the server saved the request: the error and "Try again" (the same body
 * again) sit under it. `stopped`: the customer pressed Stop while the image was drawn.
 */
interface FailedTurn { messageId: string; request: AiSendInput; text: string; retryable: boolean; stopped?: boolean }

/** A photo from this device, shown through the image cache under a local id (the composer, then the question). */
interface LocalPhoto { file: File; image: ThreadImage }

export function ProjectAiAssistant() {
  const { projectId = '' } = useParams();
  const role = getCurrentUser()?.role ?? 'homeowner';
  /** Only customers restyle room photos (others get 403 AI_IMAGE_EDIT_FORBIDDEN): the tools are hidden for them. */
  const isCustomer = role === 'homeowner';
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<AiConversationDetail | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [quota, setQuota] = useState<AiQuota | null>(null);
  const [draft, setDraft] = useState('');
  const [listLoading, setListLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<AiStatusKind | null>(null);
  const [error, setError] = useState('');
  const [threadError, setThreadError] = useState('');
  const [failed, setFailed] = useState<FailedTurn | null>(null);
  const [projectStatus, setProjectStatus] = useState<ProjectStatus | null>(null);
  /** The server answered PROJECT_CLOSED (the project may have been cancelled after this page loaded). */
  const [closedByServer, setClosedByServer] = useState(false);
  /** Switching or starting a conversation while an answer streams waits for the user to confirm. */
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  // --- room photos (customers) ---
  /** The server refused the image tools (403 AI_IMAGE_EDIT_FORBIDDEN): hide them. */
  const [imageForbidden, setImageForbidden] = useState(false);
  /** Every style, hidden ones included: AI images drawn in a style that was hidden since still show its name. */
  const [styles, setStyles] = useState<DesignStyle[]>([]);
  /** `loaded` false: the project (or its preferred style) is unknown, the server decides the style. */
  const [project, setProject] = useState<{ loaded: boolean; preferredStyleId: string | null; preferredStyleName: string | null }>(
    { loaded: false, preferredStyleId: null, preferredStyleName: null },
  );
  /** The room photo chosen on this device, until it is sent. */
  const [photo, setPhoto] = useState<LocalPhoto | null>(null);
  /** The image of this conversation being edited further ("Editing:" chip). Never together with `photo`. */
  const [base, setBase] = useState<ThreadImage | null>(null);
  /** Style for the next image: an id, or null = send no `styleId` (keep the edited AI image's style / the project's). */
  const [styleChoice, setStyleChoice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [note, setNote] = useState<ComposerNote | null>(null);
  /** The request being answered carries an image: Stop, "redrawing" texts, confirm before closing the tab. */
  const [imageSending, setImageSending] = useState(false);
  const [stopAsk, setStopAsk] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [imageCache] = useState(() => new AiImageCache());
  const listRequest = useRef(0);
  const threadRequest = useRef(0);
  const sendLock = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);
  /** Distance from the bottom to restore after older messages are prepended. */
  const keepFromBottom = useRef<number | null>(null);
  /** The answer being streamed. */
  const streamCtl = useRef<AbortController | null>(null);
  /** The stream the customer stopped with Stop (not by leaving): its thread is still on screen. */
  const stoppedCtl = useRef<AbortController | null>(null);
  // Unmount (closing the tab, a hard navigation): stop the model without asking, free the images.
  useEffect(() => () => { streamCtl.current?.abort(); }, []);
  useEffect(() => () => imageCache.dispose(), [imageCache]);

  const closed = projectStatus === 'CANCELLED' || closedByServer;
  const quotaFull = !!quota && quota.used >= quota.limit;
  const imageTools = isCustomer && !imageForbidden && !closed;
  const images = useMemo(() => threadImages(messages), [messages]);
  const activeStyles = useMemo(() => styles.filter((s) => s.isActive), [styles]);
  const styleName = (id: string | null) => !id ? null
    : styles.find((s) => s.id === id)?.name ?? (id === project.preferredStyleId ? project.preferredStyleName : null);

  useEffect(() => {
    let live = true;
    // to lock a cancelled project and to default the style picker; if this fails the server still answers
    // PROJECT_CLOSED and picks the project's style itself
    projectApi.get(projectId).then((p) => {
      if (!live) return;
      setProjectStatus(p.status);
      setProject({ loaded: p.preferredStyle !== undefined, preferredStyleId: p.preferredStyle?.id ?? null, preferredStyleName: p.preferredStyle?.name ?? null });
    }).catch(() => {});
    return () => { live = false; };
  }, [projectId]);

  const loadStyles = useCallback(() => {
    if (!isCustomer) return;
    // only for the picker and the "AI image · style" badge: without it the badge says "AI image"
    designStyleService.getAll().then(setStyles).catch(() => {});
  }, [isCustomer]);
  useEffect(() => { loadStyles(); }, [loadStyles]);

  // Closing the tab or reloading while an image is drawn: the browser asks first (it still counts as a request).
  useEffect(() => {
    if (!imageSending) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [imageSending]);

  const loadConversations = useCallback(async () => {
    const request = ++listRequest.current;
    setListLoading(true);
    setError('');
    try {
      const result = await aiApi.listConversations(projectId);
      if (request !== listRequest.current) return result.items;
      setConversations(result.items);
      setQuota(result.quota);
      return result.items;
    } catch (e) {
      if (request === listRequest.current) setError(t(classify(e).messageKey));
      return [];
    } finally {
      if (request === listRequest.current) setListLoading(false);
    }
  }, [projectId]);

  /** Quota only, without the list skeleton. */
  const refreshQuota = useCallback(() => {
    aiApi.listConversations(projectId, 1, 1).then((r) => setQuota(r.quota)).catch(() => {});
  }, [projectId]);

  const clearThread = useCallback(() => {
    threadRequest.current++;
    setSelectedId('');
    setDetail(null);
    setMessages([]);
    setHasMore(false);
    setFailed(null);
    setThreadError('');
    // the image being edited belongs to the conversation that is gone
    setBase(null);
  }, []);

  /** Side effects of an error code. Returns true when the conversation was dropped (nothing more to show in it). */
  const applyAction = useCallback((c: AiError) => {
    if (c.action === 'deselect') {
      clearThread();
      void loadConversations();
      toast.error(t(c.messageKey));
      return true;
    }
    if (c.action === 'closed') setClosedByServer(true);
    if (c.action === 'quota') setQuota((q) => (q ? { ...q, used: q.limit } : q));
    if (c.action === 'forbidden') setImageForbidden(true);
    if (c.action === 'style') {
      setPickerOpen(true);
      loadStyles();
    }
    if (c.action === 'clientBug') console.error('[ai] the server refused the request', c.code);
    return false;
  }, [clearThread, loadConversations, loadStyles]);

  const loadThread = useCallback(async (id: string) => {
    const request = ++threadRequest.current;
    setSelectedId(id);
    setThreadLoading(true);
    setThreadError('');
    setFailed(null);
    setMessages([]);
    setDetail(null);
    setBase(null);
    nearBottom.current = true;
    try {
      const [conversation, page] = await Promise.all([
        aiApi.getConversation(id), aiApi.getMessages(id, undefined, PAGE_SIZE),
      ]);
      if (request !== threadRequest.current) return;
      setDetail(conversation);
      setQuota(conversation.quota);
      setMessages([...page.items].reverse());
      setHasMore(page.hasMore);
    } catch (e) {
      if (request !== threadRequest.current) return;
      const c = classify(e);
      if (!applyAction(c)) setThreadError(t(c.messageKey));
    } finally {
      if (request === threadRequest.current) setThreadLoading(false);
    }
  }, [applyAction]);

  useEffect(() => {
    void loadConversations().then((items) => {
      if (!selectedId && items.length) void loadThread(items[0].id);
    });
  // Only load when the project changes. Selection is intentionally kept stable during refreshes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadConversations]);

  // Follow the thread down while the reader is at the bottom; never pull them down from older messages.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    } else if (nearBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, failed, threadError, threadLoading]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
  };

  /** Runs `action` now, or after the user confirms leaving an answer that is still streaming. */
  const guard = (action: () => void) => {
    if (sendLock.current) setPendingLeave(() => action);
    else action();
  };

  /** Stops the stream. The server still counts the request (CLIENT_ABORTED): fetch the quota again. */
  const abortStream = () => {
    streamCtl.current?.abort();
    streamCtl.current = null;
    refreshQuota();
    // the server records the abort once it notices the closed connection
    window.setTimeout(refreshQuota, 2000);
  };

  // in-app navigation away from this page while an answer streams
  const blocker = useBlocker(useCallback(
    ({ currentLocation, nextLocation }) => sendLock.current && currentLocation.pathname !== nextLocation.pathname,
    [],
  ));

  const createConversation = async () => {
    if (creating || closed) return;
    setCreating(true);
    setError('');
    try {
      const created = await aiApi.createConversation(projectId);
      setConversations((items) => [created, ...items.filter((item) => item.id !== created.id)]);
      await loadThread(created.id);
      setDraft('');
    } catch (e) {
      const c = classify(e);
      applyAction(c);
      if (c.action !== 'deselect') toast.error(t(c.messageKey));
    } finally {
      setCreating(false);
    }
  };

  const loadOlder = async () => {
    if (!selectedId || !messages.length || loadingOlder || !hasMore) return;
    setLoadingOlder(true);
    setThreadError('');
    try {
      const page = await aiApi.getMessages(selectedId, messages[0].id, PAGE_SIZE);
      const el = listRef.current;
      if (el) keepFromBottom.current = el.scrollHeight - el.scrollTop;
      setMessages((current) => {
        const known = new Set(current.map((item) => item.id));
        return [...page.items].reverse().filter((item) => !known.has(item.id)).concat(current);
      });
      setHasMore(page.hasMore);
    } catch (e) {
      const c = classify(e);
      if (!applyAction(c)) setThreadError(t(c.messageKey));
    } finally {
      setLoadingOlder(false);
    }
  };

  const localPhoto = (file: File, id: string): LocalPhoto => {
    imageCache.adopt(id, file);
    return {
      file,
      image: { messageId: '', attachment: { id, url: '', mimeType: file.type, sizeBytes: file.size, source: 'UPLOAD', styleId: null, baseAttachmentId: null } },
    };
  };
  /** Removes the photo that was not sent, and frees it. */
  const dropPhoto = () => {
    if (photo) imageCache.drop(photo.image.attachment.id);
    setPhoto(null);
  };

  /** A photo chosen, dropped or pasted: checked here (type, size) before any request. Replaces an "Editing:" image. */
  const pickFile = (picked: File) => {
    if (!imageTools || sendLock.current) return;
    if (checkAiImage(picked)) { setNote({ tone: 'error', text: t('ai.errors.INVALID_AI_IMAGE') }); return; }
    if (photo) imageCache.drop(photo.image.attachment.id);
    setPhoto(localPhoto(picked, `local-photo-${Date.now()}`));
    setBase(null);
    setStyleChoice(defaultStyleChoice(null, project.preferredStyleId));
    setNote(null);
    setPickerOpen(false);
    inputRef.current?.focus();
  };

  /** "Edit further" on an image of the thread. Replaces a chosen photo. */
  const editImage = (image: ThreadImage) => {
    if (!imageTools || sendLock.current) return;
    setBase(image);
    dropPhoto();
    setStyleChoice(defaultStyleChoice(image.attachment, project.preferredStyleId));
    setNote(null);
    setPickerOpen(false);
    inputRef.current?.focus();
  };

  /** Sends the composer, or `retry` (the body of a failed request) again. */
  const send = async (retry?: AiSendInput) => {
    const editing = retry ? null : base;
    const input: AiSendInput = retry ?? (imageTools && (photo || editing)
      ? { content: draft.trim(), file: photo?.file ?? null, baseImageId: photo ? null : editing?.attachment.id ?? null, styleId: styleChoice }
      : { content: draft.trim() });
    const image = isImageRequest(input);
    const content = input.content.trim();
    if (!selectedId || (!content && !image) || sending || sendLock.current || closed) return;
    if (content.length > MAX_LENGTH) { setThreadError(t('ai.tooLong', { max: MAX_LENGTH.toLocaleString('en-US') })); return; }
    if (quotaFull) { setThreadError(t('ai.errors.AI_QUOTA_EXCEEDED')); return; }
    if (input.file && checkAiImage(input.file)) { setNote({ tone: 'error', text: t('ai.errors.INVALID_AI_IMAGE') }); return; }
    if (!retry && needsStyleChoice(input, editing?.attachment ?? null, { loaded: project.loaded, preferredStyleId: project.preferredStyleId })) {
      setPickerOpen(true);
      setNote({ tone: 'error', text: t('ai.errors.AI_STYLE_REQUIRED') });
      return;
    }
    const chosenStyle = styleChoice;
    const now = Date.now();
    // the question shows its image at once: the photo already on screen (a retry adopts the file again)
    const sentPhoto = retry === undefined ? (input.file ? photo : null)
      : input.file ? localPhoto(input.file, `pending-upload-${now}`) : null;
    sendLock.current = true;
    setSending(true);
    setImageSending(image);
    setStatus(null);
    setThreadError('');
    setFailed(null);
    setNote(null);
    setPickerOpen(false);
    if (retry === undefined) {
      setDraft('');
      // not dropped: the question shows it now
      setPhoto(null);
      setBase(null);
    }
    /** Nothing reached the conversation: give the composer back as it was (without a photo the server refused). */
    const restore = (keepFile: boolean, keepStyle: boolean) => {
      if (retry !== undefined) return;
      setDraft((d) => d || content);
      if (keepFile && sentPhoto) setPhoto(sentPhoto);
      if (editing) setBase(editing);
      setStyleChoice(keepStyle ? chosenStyle : null);
    };
    const conversationId = selectedId;
    const pendingUpload: AiAttachment | null = sentPhoto?.image.attachment ?? null;
    const edited = input.baseImageId ? images.byId.get(input.baseImageId)?.attachment ?? null : null;
    const started = startTurn(conversationId, content, now, pendingUpload ? [pendingUpload] : edited ? [edited] : []);
    let turn = started.turn;
    const controller = new AbortController();
    streamCtl.current = controller;
    nearBottom.current = true;
    setMessages((current) => [...current, started.message]);
    try {
      await aiApi.sendMessage(conversationId, input, {
        signal: controller.signal,
        onEvent: (event) => {
          if (controller.signal.aborted) return;
          if (event.event === 'status') setStatus(event.data.kind);
          // the saved photo is the one already on screen: no download
          if (event.event === 'message' && pendingUpload && event.data.attachments[0]) imageCache.alias(event.data.attachments[0].id, pendingUpload.id);
          const before = turn;
          turn = advanceTurn(before, event);
          setMessages((current) => applyStreamEvent(current, before, event));
          if (event.event === 'done') {
            setQuota(event.data.quota);
            setDetail((current) => (current ? { ...current, quota: event.data.quota } : current));
            setStatus(null);
          }
        },
      });
      // the stream closed without `done`: treat it as a failed answer
      if (!turn.done && !controller.signal.aborted) throw new Error('The AI stream ended before the answer was complete.');
      await loadConversations();
    } catch (e) {
      if (controller.signal.aborted) {
        // Left the page or switched conversation: the thread on screen is another one, leave it alone.
        if (stoppedCtl.current !== controller) return;
        // Stop: the placeholder goes; an image finished before the stop is saved and shows on reload.
        const stoppedTurn = turn;
        setMessages((current) => failTurn(current, stoppedTurn));
        if (stoppedTurn.userSaved) setFailed({ messageId: stoppedTurn.userId, request: input, text: t('ai.image.stopped'), retryable: false, stopped: true });
        else restore(true, true);
        void loadConversations();
        return;
      }
      const c = classify(e, image);
      const failedTurn = turn;
      setMessages((current) => failTurn(current, failedTurn));
      if (applyAction(c)) return;
      if (failedTurn.userSaved) {
        // the request is saved: keep it, put the error and "Try again" under it
        setFailed({ messageId: failedTurn.userId, request: input, text: t(c.messageKey), retryable: c.action === 'none' });
        // the server's count, not ours (AI_PROVIDER_ERROR is not counted)
        refreshQuota();
      } else {
        restore(c.action !== 'invalidImage', c.action !== 'style' || c.code === 'AI_STYLE_REQUIRED');
        if (c.action === 'style' || c.action === 'invalidImage') setNote({ tone: 'error', text: t(c.messageKey) });
        else if (c.action === 'clientBug') toast.error(t(c.messageKey));
        else setThreadError(t(c.messageKey));
      }
    } finally {
      if (streamCtl.current === controller) streamCtl.current = null;
      if (stoppedCtl.current === controller) stoppedCtl.current = null;
      sendLock.current = false;
      setSending(false);
      setImageSending(false);
      setStopAsk(false);
      setStatus(null);
    }
  };

  const confirmStop = () => {
    setStopAsk(false);
    stoppedCtl.current = streamCtl.current;
    abortStream();
  };

  // drop a room photo anywhere on the conversation
  const dropProps = imageTools && selectedId ? {
    onDragEnter: (e: DragEvent<HTMLElement>) => { if (hasFiles(e)) { e.preventDefault(); setDragging(true); } },
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = sending ? 'none' : 'copy';
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      const dropped = e.dataTransfer.files[0];
      if (dropped) pickFile(dropped);
    },
  } : {};

  const remaining = quota
    ? t('ai.quota', { left: Math.max(0, quota.limit - quota.used), limit: quota.limit })
    : t('ai.quotaUnavailable');
  const back = backPath(role, projectId);
  const leaveOpen = blocker.state === 'blocked' || pendingLeave !== null;
  const stay = () => {
    if (blocker.state === 'blocked') blocker.reset();
    setPendingLeave(null);
  };
  const leave = () => {
    abortStream();
    if (blocker.state === 'blocked') blocker.proceed();
    const action = pendingLeave;
    setPendingLeave(null);
    action?.();
  };
  const statusLine = status === 'SEARCHING_STYLES' ? t('ai.statusStyles')
    : status === 'SEARCHING_PRODUCTS' ? t('ai.statusProducts')
      : status === 'GENERATING_IMAGE' ? t('ai.statusImage')
        : sending ? t(imageSending ? 'ai.statusImageSending' : 'ai.statusWriting') : t('ai.statusIdle');

  return (
    <AppShell wide>
      <PageHeader
        back={{ to: back, label: t('ai.back') }}
        title={t('ai.title')}
        description={t('ai.description')}
        secondary={<span className="rounded-full bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800">{remaining}</span>}
      />

      {closed && <div className="mb-4"><Banner tone="amber">{t('ai.closedNote')}</Banner></div>}
      {error && <div className="mb-4"><ErrorState message={error} onRetry={() => void loadConversations()} /></div>}

      <div className="grid min-h-[min(72vh,760px)] gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="flex min-h-[220px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-sm lg:min-h-0">
          <div className="flex items-center justify-between gap-2 border-b border-line p-3">
            <h2 className="text-sm font-semibold text-ink">{t('ai.conversations')}</h2>
            {!closed && (
              <Button size="sm" variant="primary" loading={creating} onClick={() => guard(() => void createConversation())}>
                <MessageSquarePlus className="mr-1.5 h-4 w-4" /> {t('ai.newChat')}
              </Button>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {listLoading ? <div className="space-y-2 p-1">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
              : conversations.length === 0 ? <p className="p-3 text-sm text-slate-500">{t(closed ? 'ai.noConversationsClosed' : 'ai.noConversations')}</p>
                : <ul className="space-y-1">{conversations.map((conversation) => (
                  <li key={conversation.id}>
                    <button type="button" onClick={() => { if (conversation.id !== selectedId) guard(() => void loadThread(conversation.id)); }}
                      className={`w-full rounded-xl px-3 py-2.5 text-left transition ${selectedId === conversation.id ? 'bg-sand-100 text-dark' : 'text-slate-700 hover:bg-sand-50'}`}>
                      <span className="block truncate text-sm font-medium">{conversation.title || t('ai.untitled')}</span>
                      <span className="mt-1 block text-[11px] text-slate-500">{formatDateTime(conversation.updatedAt)}</span>
                    </button>
                  </li>
                ))}</ul>}
          </div>
        </aside>

        <section {...dropProps} className="relative flex min-h-[420px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-sm lg:min-h-0" aria-label={t('ai.threadLabel')}>
          {dragging && (
            <div aria-hidden className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-violet-400 bg-violet-50/90">
              <span className="flex items-center gap-2 text-sm font-semibold text-violet-800"><ImagePlus className="h-5 w-5" />{t('ai.image.dropHere')}</span>
            </div>
          )}
          {!selectedId ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-violet-50 text-violet-700"><Sparkles className="h-6 w-6" /></span>
              <h2 className="text-lg font-semibold text-ink">{t('ai.emptyTitle')}</h2>
              <p className="mt-2 max-w-md text-sm leading-6 text-slate-600">{t(isCustomer ? 'ai.emptyBodyImage' : 'ai.emptyBody')}</p>
              {!closed && <Button variant="primary" className="mt-5" loading={creating} onClick={() => void createConversation()}>{t('ai.start')}</Button>}
            </div>
          ) : (
            <>
              <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700"><Bot className="h-5 w-5" /></span>
                  <div className="min-w-0"><h2 className="truncate text-sm font-semibold text-ink">{detail?.title || conversations.find((c) => c.id === selectedId)?.title || t('ai.assistantName')}</h2>
                    <p className="text-xs text-slate-500" aria-live="polite">{statusLine}</p>
                  </div>
                </div>
                {hasMore && <Button size="sm" loading={loadingOlder} onClick={() => void loadOlder()}>{t('ai.loadEarlier')}</Button>}
              </header>
              <div ref={listRef} onScroll={onScroll} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6" aria-busy={threadLoading || sending}>
                {threadLoading ? <div className="space-y-4"><Skeleton className="h-20 w-3/4 rounded-2xl" /><Skeleton className="ml-auto h-16 w-2/3 rounded-2xl" /></div>
                  : threadError && messages.length === 0 ? <ErrorState message={threadError} onRetry={() => void loadThread(selectedId)} />
                    : messages.length === 0 ? <p className="py-12 text-center text-sm text-slate-500">{t(imageTools ? 'ai.firstQuestionImage' : 'ai.firstQuestion')}</p>
                      : messages.map((message) => (
                        <div key={message.id}>
                          <AiMessageBubble
                            message={message}
                            images={images}
                            generating={status === 'GENERATING_IMAGE' && message.id.startsWith('pending-assistant-')}
                            cache={imageCache}
                            styleName={styleName}
                            onEdit={imageTools ? editImage : undefined}
                            editDisabled={sending || quotaFull}
                          />
                          {failed?.messageId === message.id && (failed.stopped ? (
                            <div role="status" className="mt-2 flex flex-wrap items-center justify-end gap-2 text-sm text-slate-600">
                              <span>{failed.text}</span>
                              <Button size="sm" disabled={sending} onClick={() => void loadThread(selectedId)}>
                                <RotateCcw aria-hidden className="mr-1.5 h-3.5 w-3.5" />{t('ai.image.reload')}
                              </Button>
                            </div>
                          ) : (
                            <div role="alert" className="mt-2 flex flex-wrap items-center justify-end gap-2 text-sm text-rose-800">
                              <span>{failed.text}</span>
                              {failed.retryable && !closed && !quotaFull && (
                                <Button size="sm" disabled={sending} onClick={() => void send(failed.request)}>
                                  <RotateCcw aria-hidden className="mr-1.5 h-3.5 w-3.5" />{t('ai.retry')}
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      ))}
                {threadError && messages.length > 0 && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{threadError}</p>}
              </div>
              <AiComposer
                inputRef={inputRef}
                draft={draft}
                onDraft={setDraft}
                maxLength={MAX_LENGTH}
                onSubmit={() => void send()}
                onStop={() => setStopAsk(true)}
                sending={sending}
                canStop={sending && imageSending}
                locked={threadLoading || closed}
                closed={closed}
                quota={quota}
                quotaFull={quotaFull}
                imageTools={imageTools}
                photo={photo?.image ?? null}
                onPickFile={pickFile}
                onRemoveFile={() => { dropPhoto(); setNote(null); setPickerOpen(false); }}
                base={base}
                onClearBase={() => { setBase(null); setNote(null); setPickerOpen(false); }}
                cache={imageCache}
                styles={activeStyles}
                styleChoice={styleChoice}
                onStyleChoice={(id) => { setStyleChoice(id); setNote(null); }}
                styleName={styleName}
                pickerOpen={pickerOpen}
                onPickerOpen={setPickerOpen}
                note={note}
              />
            </>
          )}
        </section>
      </div>

      {leaveOpen && (
        <Modal title={t(imageSending ? 'ai.image.leaveTitle' : 'ai.leaveTitle')} onClose={stay} footer={<>
          <Button onClick={stay}>{t('ai.leaveStay')}</Button>
          <Button variant="danger" onClick={leave}>{t('ai.leaveConfirm')}</Button>
        </>}>
          <p className="text-sm leading-6 text-slate-600">{t(imageSending ? 'ai.image.leaveBody' : 'ai.leaveBody')}</p>
        </Modal>
      )}

      {stopAsk && sending && (
        <Modal title={t('ai.image.stopTitle')} onClose={() => setStopAsk(false)} footer={<>
          <Button onClick={() => setStopAsk(false)}>{t('ai.image.keepDrawing')}</Button>
          <Button variant="danger" onClick={confirmStop}>{t('ai.image.stopConfirm')}</Button>
        </>}>
          <p className="text-sm leading-6 text-slate-600">{t('ai.image.stopBody')}</p>
        </Modal>
      )}
    </AppShell>
  );
}

export default ProjectAiAssistant;
