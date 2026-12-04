import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, Columns2, ImageOff, Loader2, Package, PencilLine, RotateCw, Sparkles, UserRound, X } from 'lucide-react';
import { Z } from '@/components/ui';
import { formatDateTime, formatMoney, t } from '@/i18n';
import type { AiAttachment, AiMessage } from './aiApi';
import type { AiImageCache } from './aiImageCache';
import { splitBold } from './aiLogic';
import type { ThreadImage } from './aiLogic';

type LoadState =
  | { id: string; attempt: number; src: string }
  | { id: string; attempt: number; failed: true; notFound: boolean };

/**
 * An image of the AI conversation, downloaded with the token through the page's cache. Loading: a pulsing box
 * (`frameClassName` sizes it); 404 AI_ATTACHMENT_NOT_FOUND: "Couldn't load the image"; other failures add Try again.
 */
export function AiImage({ cache, image, alt, className = '', frameClassName = '', compact = false }: {
  cache: AiImageCache;
  image: ThreadImage;
  alt: string;
  className?: string;
  frameClassName?: string;
  /** Thumbnails: an icon only, no text. */
  compact?: boolean;
}) {
  const { messageId, attachment } = image;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState | null>(null);

  useEffect(() => {
    let alive = true;
    const id = attachment.id;
    cache.load(messageId, attachment).then(
      (src) => { if (alive) setState({ id, attempt, src }); },
      (e: unknown) => { if (alive) setState({ id, attempt, failed: true, notFound: (e as { status?: unknown })?.status === 404 }); },
    );
    return () => { alive = false; };
    // the attachment is identified by its id and path; a new object for the same image is not a new download
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cache, messageId, attachment.id, attachment.url, attempt]);

  const current = state && state.id === attachment.id && state.attempt === attempt ? state : null;
  if (!current) return <div aria-hidden className={`animate-pulse bg-slate-200/70 ${frameClassName}`} />;
  if ('failed' in current) {
    return (
      <div className={`flex flex-col items-center justify-center gap-1.5 bg-slate-100 p-2 text-center text-xs text-slate-500 ${frameClassName}`}
        title={t('ai.image.loadFailed')}>
        <ImageOff aria-hidden className="h-5 w-5" />
        {compact ? <span className="sr-only">{t('ai.image.loadFailed')}</span> : <span>{t('ai.image.loadFailed')}</span>}
        {!compact && !current.notFound && (
          <button type="button" onClick={(e) => { e.stopPropagation(); setAttempt((n) => n + 1); }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-surface px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-sand-50">
            <RotateCw aria-hidden className="h-3 w-3" />{t('common.retry')}
          </button>
        )}
      </div>
    );
  }
  return <img src={current.src} alt={alt} className={className} onError={() => setState({ ...current, failed: true, notFound: false })} />;
}

/** Answer text: plain text with `**bold**` (the image caption names the style in bold). */
function RichText({ text }: { text: string }) {
  return <>{splitBold(text).map((part, i) => (part.bold ? <strong key={i} className="font-semibold">{part.text}</strong> : <span key={i}>{part.text}</span>))}</>;
}

/** "AI image · Scandinavian", or "AI image" when the style isn't known. */
function aiImageLabel(attachment: AiAttachment, styleName: (id: string | null) => string | null): string {
  const style = styleName(attachment.styleId);
  return style ? t('ai.image.aiBadgeStyle', { style }) : t('ai.image.aiBadge');
}

/** Full-screen view of one image, or of the image next to the one it was drawn from. Esc and the backdrop close it. */
export function AiImageLightbox({ cache, image, before, title, compareFirst, onEdit, onClose }: {
  cache: AiImageCache;
  image: ThreadImage;
  before: ThreadImage | null;
  title: string;
  compareFirst: boolean;
  onEdit?: () => void;
  onClose: () => void;
}) {
  const [compare, setCompare] = useState(compareFirst && !!before);
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, []);

  const pane = (item: ThreadImage, label: string | null) => (
    <figure className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2">
      {label && <figcaption className="rounded-full bg-surface/15 px-3 py-1 text-xs font-semibold text-[#FBF8EF]">{label}</figcaption>}
      <AiImage cache={cache} image={item} alt={label ?? title} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
        frameClassName="aspect-[4/3] w-full max-w-3xl rounded-lg" />
    </figure>
  );
  const tool = 'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-surface/10 px-3 text-xs font-semibold text-[#FBF8EF] transition hover:bg-surface/20';

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} onClick={onClose}
      className={`fixed inset-0 ${Z.modal} flex flex-col bg-dark/90 p-4 backdrop-blur-xs sm:p-6`}>
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 pb-3 text-[#FBF8EF]" onClick={(e) => e.stopPropagation()}>
        <p className="min-w-0 truncate text-sm font-semibold">{title}</p>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {before && (
            <button type="button" className={tool} aria-pressed={compare} onClick={() => setCompare((v) => !v)}>
              <Columns2 aria-hidden className="h-4 w-4" />{t('ai.image.compare')}
            </button>
          )}
          {onEdit && (
            <button type="button" className={tool} onClick={() => { onEdit(); onClose(); }}>
              <PencilLine aria-hidden className="h-4 w-4" />{t('ai.image.editThis')}
            </button>
          )}
          <button ref={closeButton} type="button" onClick={onClose} aria-label={t('common.close')}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg bg-surface/10 text-[#FBF8EF] transition hover:bg-surface/20">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-4 sm:flex-row" onClick={(e) => e.stopPropagation()}>
        {compare && before ? <>{pane(before, t('ai.image.before'))}{pane(image, t('ai.image.after'))}</> : pane(image, null)}
      </div>
    </div>,
    document.body,
  );
}

/** Placeholder of the answer while the AI draws: image-shaped box, spinner, and how long it can take. */
function GeneratingImage() {
  return (
    <div role="status" className="mb-2 w-72 max-w-full sm:w-80">
      <div className="relative grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-xl bg-slate-100">
        <div aria-hidden className="absolute inset-0 animate-pulse bg-slate-200/70" />
        <Loader2 aria-hidden className="relative h-7 w-7 animate-spin text-violet-700" />
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-600">{t('ai.image.generating')}</p>
    </div>
  );
}

interface BubbleImageProps {
  cache: AiImageCache;
  styleName: (id: string | null) => string | null;
  /** Missing: no "Edit further" (not a customer, project cancelled, image tools refused). */
  onEdit?: (image: ThreadImage) => void;
  editDisabled: boolean;
}

/** A photo or AI image shown in full in a message: badge, lightbox, "Edit further", "Compare before / after". */
function ImageCard({ image, before, onUser, cache, styleName, onEdit, editDisabled }: BubbleImageProps & {
  image: ThreadImage;
  before: ThreadImage | null;
  onUser: boolean;
}) {
  const [open, setOpen] = useState<'single' | 'compare' | null>(null);
  const ai = image.attachment.source === 'AI';
  const label = ai ? aiImageLabel(image.attachment, styleName) : t('ai.image.yourPhoto');
  const small = `inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
    onUser ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-surface text-ink ring-1 ring-line hover:bg-sand-100'}`;
  return (
    <figure className="mb-2 w-72 max-w-full sm:w-80">
      <div className="relative overflow-hidden rounded-xl bg-slate-100">
        <button type="button" onClick={() => setOpen('single')} aria-label={t('ai.image.open', { label })}
          className="block w-full cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
          <AiImage cache={cache} image={image} alt={label} className="block h-auto w-full" frameClassName="aspect-[4/3] w-full" />
        </button>
        {ai && (
          <span className="pointer-events-none absolute left-2 top-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 truncate rounded-full bg-dark/75 px-2 py-0.5 text-[11px] font-semibold text-white">
            <Sparkles aria-hidden className="h-3 w-3 shrink-0" /><span className="truncate">{label}</span>
          </span>
        )}
      </div>
      {(onEdit || (ai && before)) && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {onEdit && (
            <button type="button" className={small} disabled={editDisabled} onClick={() => onEdit(image)} aria-label={t('ai.image.editThisLabel')}>
              <PencilLine aria-hidden className="h-3.5 w-3.5" />{t('ai.image.editThis')}
            </button>
          )}
          {ai && before && (
            <button type="button" className={small} onClick={() => setOpen('compare')}>
              <Columns2 aria-hidden className="h-3.5 w-3.5" />{t('ai.image.compare')}
            </button>
          )}
        </div>
      )}
      {ai && <figcaption className="mt-1.5 text-[11px] leading-4 text-slate-500">{t('ai.image.illustration')}</figcaption>}
      {open && (
        <AiImageLightbox cache={cache} image={image} before={ai ? before : null} title={label} compareFirst={open === 'compare'}
          onEdit={onEdit && !editDisabled ? () => onEdit(image) : undefined} onClose={() => setOpen(null)} />
      )}
    </figure>
  );
}

/** A question that edits an image shown earlier: a small thumbnail of it, "Editing this image". */
function EditReference({ image, cache, styleName }: { image: ThreadImage } & Pick<BubbleImageProps, 'cache' | 'styleName'>) {
  const [open, setOpen] = useState(false);
  const label = image.attachment.source === 'AI' ? aiImageLabel(image.attachment, styleName) : t('ai.image.yourPhoto');
  return (
    <div className="mb-2 flex items-center gap-2 text-xs font-medium">
      <button type="button" onClick={() => setOpen(true)} aria-label={t('ai.image.open', { label })}
        className="shrink-0 cursor-zoom-in overflow-hidden rounded-lg ring-1 ring-white/40 focus-visible:outline-2 focus-visible:outline-brand">
        <AiImage cache={cache} image={image} alt={label} compact className="block h-12 w-12 object-cover" frameClassName="h-12 w-12" />
      </button>
      <span className="inline-flex items-center gap-1"><PencilLine aria-hidden className="h-3.5 w-3.5" />{t('ai.image.editingThis')}</span>
      {open && <AiImageLightbox cache={cache} image={image} before={null} title={label} compareFirst={false} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** One message of the thread: its images (customers' photos and AI images), text, suggested products. */
export function AiMessageBubble({ message, images, generating, ...imageProps }: BubbleImageProps & {
  message: AiMessage;
  images: { byId: Map<string, ThreadImage>; references: Set<string> };
  /** This is the answer being drawn: show the placeholder until the image arrives. */
  generating: boolean;
}) {
  const user = message.role === 'USER';
  return (
    <article className={`flex gap-2.5 ${user ? 'flex-row-reverse' : ''}`}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${user ? 'bg-info text-white' : 'bg-violet-100 text-violet-700'}`}>
        {user ? <UserRound className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </span>
      <div className={`max-w-[min(88%,720px)] rounded-2xl px-4 py-3 ${user ? 'bg-info text-white' : 'bg-sand-50 text-ink'}`}>
        {message.attachments.map((attachment) => {
          const image = { messageId: message.id, attachment };
          if (images.references.has(`${message.id}:${attachment.id}`)) {
            return <EditReference key={attachment.id} image={image} cache={imageProps.cache} styleName={imageProps.styleName} />;
          }
          const before = attachment.baseAttachmentId ? images.byId.get(attachment.baseAttachmentId) ?? null : null;
          return <ImageCard key={attachment.id} image={image} before={before} onUser={user} {...imageProps} />;
        })}
        {generating && <GeneratingImage />}
        {message.content && <p className="whitespace-pre-wrap text-sm leading-6"><RichText text={message.content} /></p>}
        {message.products.length > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{message.products.map((product) => (
          <div key={product.id} className="rounded-xl border border-line bg-surface p-3 text-ink">
            <div className="flex gap-2"><Package className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" /><div className="min-w-0"><p className="truncate text-sm font-semibold">{product.name}</p>
              <p className="mt-1 text-xs text-slate-600">{product.categoryName || t('ai.product')}{product.supplierName ? ` · ${product.supplierName}` : ''}</p>
              <p className="mt-1 text-xs font-semibold">{t('ai.price', { price: formatMoney(product.price), unit: product.unit })}</p>
            </div></div>
          </div>
        ))}</div>}
        <time className={`mt-2 block text-[10px] ${user ? 'text-blue-100' : 'text-subtext'}`} dateTime={message.createdAt}>{formatDateTime(message.createdAt)}</time>
      </div>
    </article>
  );
}
