import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, RefObject } from 'react';
import { Camera, Check, ChevronDown, ImagePlus, Info, Palette, Send, Square, X } from 'lucide-react';
import { Button, Z } from '@/components/ui';
import { t, tList } from '@/i18n';
import type { DesignStyle } from '@/services/designStyleService';
import type { AiQuota } from './aiApi';
import type { AiImageCache } from './aiImageCache';
import { AI_IMAGE_ACCEPT, showRefineHint } from './aiLogic';
import type { ThreadImage } from './aiLogic';
import { AiImage } from './AiImageViews';

export interface ComposerNote { tone: 'error' | 'info'; text: string }

/** The chosen photo, before it is sent (from this device, through the page's image cache). */
function PhotoPreview({ photo, cache, onRemove, disabled }: { photo: ThreadImage; cache: AiImageCache; onRemove: () => void; disabled: boolean }) {
  return (
    <span className="relative inline-block shrink-0">
      <span className="block overflow-hidden rounded-lg ring-1 ring-line">
        <AiImage cache={cache} image={photo} alt={t('ai.image.previewAlt')} compact className="block h-14 w-14 object-cover" frameClassName="h-14 w-14" />
      </span>
      <button type="button" onClick={onRemove} disabled={disabled} aria-label={t('ai.image.remove')} title={t('ai.image.remove')}
        className="absolute -right-1.5 -top-1.5 grid h-5 w-5 cursor-pointer place-items-center rounded-full bg-dark text-white shadow disabled:opacity-50">
        <X aria-hidden className="h-3 w-3" />
      </button>
    </span>
  );
}

function StyleThumb({ style }: { style: Pick<DesignStyle, 'imageUrl'> | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = style?.imageUrl?.trim();
  if (!src || failed === src) {
    return <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-sand-100 text-subtext"><Palette className="h-3.5 w-3.5" /></span>;
  }
  return <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} className="h-7 w-7 shrink-0 rounded-md bg-sand-100 object-cover" />;
}

/**
 * Style for the AI: the project's active styles with name and picture. `keepLabel` adds "Keep current style" first
 * (value null, no `styleId` sent) when an AI image is being edited. Opened from outside on AI_STYLE_REQUIRED.
 */
function StylePicker({ styles, value, onChange, keepLabel, fallbackName, open, onOpenChange, disabled }: {
  styles: DesignStyle[];
  value: string | null;
  onChange: (id: string | null) => void;
  keepLabel: string | null;
  /** Name of a chosen style that isn't in the list (the project's preferred style, now hidden). */
  fallbackName: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const toggle = useRef(onOpenChange);
  useEffect(() => { toggle.current = onOpenChange; });
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) toggle.current(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      toggle.current(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const selected = value ? styles.find((s) => s.id === value) ?? null : null;
  const current = value === null
    ? keepLabel ?? t('ai.image.styleChoose')
    : selected?.name ?? fallbackName ?? t('ai.image.styleChoose');
  const pick = (id: string | null) => { onChange(id); onOpenChange(false); trigger.current?.focus(); };
  const option = (id: string | null, name: string, style: DesignStyle | null) => {
    const active = value === id;
    return (
      <li key={id ?? 'keep'}>
        <button type="button" aria-pressed={active} onClick={() => pick(id)}
          className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition ${active ? 'bg-violet-50 text-violet-900' : 'text-ink hover:bg-sand-50'}`}>
          <StyleThumb style={style} />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          {active && <Check aria-hidden className="h-4 w-4 shrink-0 text-violet-700" />}
        </button>
      </li>
    );
  };

  return (
    <div ref={box} className="relative min-w-0">
      <button ref={trigger} type="button" disabled={disabled} aria-expanded={open} aria-haspopup="true" onClick={() => onOpenChange(!open)}
        className="inline-flex h-9 max-w-full cursor-pointer items-center gap-2 rounded-lg border border-control bg-surface pl-1 pr-2 text-sm text-ink transition hover:bg-sand-50 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50">
        <StyleThumb style={selected} />
        <span className="min-w-0 truncate"><span className="text-slate-500">{t('ai.image.style')}: </span>{current}</span>
        <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-slate-500" />
      </button>
      {open && (
        <div className={`absolute bottom-full left-0 mb-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-1.5 shadow-float ${Z.menu}`}>
          <p className="px-2 pb-1.5 pt-1 text-xs font-semibold text-slate-500">{t('ai.image.styleTitle')}</p>
          {styles.length === 0 && keepLabel === null
            ? <p className="px-2 pb-2 text-sm text-slate-500">{t('ai.image.styleNone')}</p>
            : (
              <ul role="group" aria-label={t('ai.image.styleTitle')} className="max-h-72 space-y-0.5 overflow-y-auto">
                {keepLabel !== null && option(null, keepLabel, null)}
                {styles.map((style) => option(style.id, style.name, style))}
              </ul>
            )}
        </div>
      )}
    </div>
  );
}

/**
 * The question box. With image tools (customers): attach, drop or paste a room photo, or edit an image of the thread
 * ("Editing:" chip), pick the style, see the cost; while the AI draws, Send becomes Stop.
 */
export function AiComposer(props: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  onDraft: (value: string) => void;
  maxLength: number;
  onSubmit: () => void;
  onStop: () => void;
  sending: boolean;
  /** An image is being drawn: Stop instead of Send. */
  canStop: boolean;
  /** Thread loading or project cancelled. */
  locked: boolean;
  closed: boolean;
  quota: AiQuota | null;
  quotaFull: boolean;
  imageTools: boolean;
  /** The chosen photo (local id in the image cache) until it is sent. */
  photo: ThreadImage | null;
  onPickFile: (file: File) => void;
  onRemoveFile: () => void;
  base: ThreadImage | null;
  onClearBase: () => void;
  cache: AiImageCache;
  /** Active styles only. */
  styles: DesignStyle[];
  styleChoice: string | null;
  onStyleChoice: (id: string | null) => void;
  styleName: (id: string | null) => string | null;
  pickerOpen: boolean;
  onPickerOpen: (open: boolean) => void;
  note: ComposerNote | null;
}) {
  const { inputRef, draft, onDraft, maxLength, sending, locked, imageTools, photo, base, styleChoice } = props;
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const image = imageTools && (!!photo || !!base);
  const editingAi = base?.attachment.source === 'AI';
  const keepName = editingAi ? props.styleName(base.attachment.styleId) : null;
  const keepLabel = editingAi ? (keepName ? t('ai.image.styleKeepNamed', { style: keepName }) : t('ai.image.styleKeep')) : null;
  const left = props.quota ? Math.max(0, props.quota.limit - props.quota.used) : null;

  const onChosen = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (picked) props.onPickFile(picked);
  };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!imageTools) return;
    const pasted = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (!pasted) return;
    e.preventDefault();
    props.onPickFile(pasted);
  };
  const suggest = (text: string) => {
    const next = draft.trim() ? `${draft.trimEnd()}, ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
    if (next.length <= maxLength) onDraft(next);
    inputRef.current?.focus();
  };
  const iconButton = 'h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-600 transition hover:bg-sand-100 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50';
  const imageLocked = sending || locked || props.quotaFull;

  return (
    <form onSubmit={(event) => { event.preventDefault(); props.onSubmit(); }} className="border-t border-line p-3 sm:p-4">
      {image && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {photo && <PhotoPreview photo={photo} cache={props.cache} onRemove={props.onRemoveFile} disabled={sending} />}
          {base && !photo && (
            <span className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 py-1 pl-2.5 pr-1 text-xs font-semibold text-violet-900">
              {t('ai.image.editing')}
              <span className="overflow-hidden rounded-md">
                <AiImage cache={props.cache} image={base} alt={t('ai.image.editingAlt')} compact className="block h-9 w-9 object-cover" frameClassName="h-9 w-9" />
              </span>
              <button type="button" onClick={props.onClearBase} disabled={sending} aria-label={t('ai.image.cancelEdit')} title={t('ai.image.cancelEdit')}
                className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-violet-700 hover:bg-violet-100 disabled:opacity-50">
                <X aria-hidden className="h-3.5 w-3.5" />
              </button>
            </span>
          )}
          <StylePicker styles={props.styles} value={styleChoice} onChange={props.onStyleChoice} keepLabel={keepLabel}
            fallbackName={props.styleName(styleChoice)} open={props.pickerOpen} onOpenChange={props.onPickerOpen} disabled={sending} />
        </div>
      )}
      {image && base && !photo && (
        <div className="mb-2 flex flex-wrap gap-1.5" aria-label={t('ai.image.suggestionsLabel')} role="group">
          {tList('ai.image.suggestions').map((text) => (
            <button key={text} type="button" disabled={sending} onClick={() => suggest(text)}
              className="h-7 cursor-pointer rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 disabled:opacity-50">
              {text}
            </button>
          ))}
        </div>
      )}
      {props.note && (
        <p role={props.note.tone === 'error' ? 'alert' : undefined}
          className={`mb-2 rounded-lg px-3 py-1.5 text-xs ${props.note.tone === 'error' ? 'border border-rose-200 bg-rose-50 text-rose-800' : 'bg-sand-50 text-slate-600'}`}>
          {props.note.text}
        </p>
      )}
      {image && !props.note && showRefineHint(base?.attachment ?? null, styleChoice, draft) && (
        <p className="mb-2 flex items-start gap-1.5 px-1 text-xs text-slate-600"><Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('ai.image.refineHint')}</p>
      )}
      <label htmlFor="ai-question" className="sr-only">{t('ai.inputLabel')}</label>
      <div className="flex items-end gap-2 rounded-2xl border border-line bg-sand-50 p-2 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100">
        {imageTools && (
          <>
            <button type="button" className={`${iconButton} grid`} disabled={imageLocked} onClick={() => fileInput.current?.click()}
              aria-label={t('ai.image.attach')} title={t('ai.image.attach')}>
              <ImagePlus aria-hidden className="h-5 w-5" />
            </button>
            {/* phones and tablets: open the camera directly */}
            <button type="button" className={`${iconButton} hidden pointer-coarse:grid`} disabled={imageLocked} onClick={() => cameraInput.current?.click()}
              aria-label={t('ai.image.takePhoto')} title={t('ai.image.takePhoto')}>
              <Camera aria-hidden className="h-5 w-5" />
            </button>
            <input ref={fileInput} type="file" accept={AI_IMAGE_ACCEPT} className="hidden" tabIndex={-1} onChange={onChosen} />
            <input ref={cameraInput} type="file" accept={AI_IMAGE_ACCEPT} capture="environment" className="hidden" tabIndex={-1} onChange={onChosen} />
          </>
        )}
        <textarea ref={inputRef} id="ai-question" value={draft} maxLength={maxLength} rows={2} disabled={sending || locked}
          onChange={(event) => onDraft(event.target.value)} onPaste={onPaste}
          placeholder={props.closed ? t('ai.closedNote') : image ? t('ai.image.placeholder') : t('ai.placeholder')}
          className="max-h-36 min-h-12 flex-1 resize-y bg-transparent px-2 py-2 text-sm text-ink outline-none placeholder:text-subtext disabled:opacity-60" />
        {props.canStop
          ? (
            <Button variant="danger" onClick={props.onStop} aria-label={t('ai.image.stop')}>
              <Square aria-hidden className="h-3.5 w-3.5 fill-current" />{t('ai.image.stop')}
            </Button>
          )
          : (
            <Button type="submit" variant="primary" disabled={(!draft.trim() && !image) || sending || locked || props.quotaFull} aria-label={t('ai.send')}>
              <Send className="h-4 w-4" />
            </Button>
          )}
      </div>
      <p className="mt-1.5 flex justify-between gap-3 px-1 text-[11px] text-slate-500">
        <span>{photo && imageTools ? t('ai.image.gpsNote') : t('ai.disclaimer')}</span>
        <span className="shrink-0 text-right">
          {image && left !== null && <span className="font-semibold text-violet-800">{t('ai.image.cost', { left })} · </span>}
          {t('ai.counter', { n: draft.length, max: maxLength })}
        </span>
      </p>
    </form>
  );
}
