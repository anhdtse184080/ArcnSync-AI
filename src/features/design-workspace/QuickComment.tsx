import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Button, Z } from '@/components/ui';
import { t } from '@/i18n';

const WIDTH = 300;
const HEIGHT = 176;
/** Room taken by `extra` (the suggested product chip). */
const EXTRA_HEIGHT = 60;
/** Height of the one-line note under the text box ("Goes to Khoa"). */
const NOTE_HEIGHT = 26;
const GAP = 12;

interface Props {
  title: string;
  placeholder: string;
  /** Click position relative to the canvas container. */
  x: number;
  y: number;
  /** Canvas size, to keep the popover inside it. */
  bounds: { width: number; height: number };
  /** Resolves true when the comment was created; the popover then closes. */
  onSend: (text: string) => Promise<boolean>;
  onCancel: () => void;
  /** Tells the page whether there is unsent text. */
  onTextChange?: (hasText: boolean) => void;
  /** Bump to put the cursor back in the box (a click elsewhere was ignored to protect the text). */
  nudge?: number;
  /** Shown under the title, e.g. the product the homeowner suggests with this comment. */
  extra?: ReactNode;
  /** One line under the text box, e.g. who the comment goes to. Display only. */
  note?: ReactNode;
}

/**
 * Small hint shown where the user clicked an empty spot in 3D while in comment mode (3D has no spot pins).
 * The caller hides it after a few seconds or on Esc.
 */
export function CommentHint({ x, y, bounds, onSwitch2D }: { x: number; y: number; bounds: { width: number; height: number }; onSwitch2D: () => void }) {
  const width = 280, height = 92;
  const left = Math.max(GAP, Math.min(x + GAP + width > bounds.width ? x - GAP - width : x + GAP, bounds.width - width - GAP));
  const top = Math.max(GAP, Math.min(y + GAP + height > bounds.height ? y - GAP - height : y + GAP, bounds.height - height - GAP));
  return (
    <div role="status" aria-live="polite" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
      className={`absolute ${Z.canvasOverlay} rounded-xl border border-line bg-surface px-3 py-2.5 shadow-float`} style={{ left, top, width }}>
      <p className="text-[13px] leading-5 text-ink-2">{t('ws.hint3dSpot')}</p>
      <Button size="sm" className="mt-2" onClick={onSwitch2D}>{t('ws.switchTo2d')}</Button>
    </div>
  );
}

/** Comment box opened right where the user clicked in comment mode. Enter sends, Shift+Enter adds a line, Esc cancels. */
export function QuickComment({ title, placeholder, x, y, bounds, onSend, onCancel, onTextChange, nudge = 0, extra, note }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { area.current?.focus(); }, [nudge]);

  // open to the lower right of the click, flipping when it would leave the canvas
  const left = Math.max(GAP, Math.min(x + GAP + WIDTH > bounds.width ? x - GAP - WIDTH : x + GAP, bounds.width - WIDTH - GAP));
  const height = HEIGHT + (extra ? EXTRA_HEIGHT : 0) + (note ? NOTE_HEIGHT : 0);
  const top = Math.max(GAP, Math.min(y + GAP + height > bounds.height ? y - GAP - height : y + GAP, bounds.height - height - GAP));

  const send = async () => {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    const ok = await onSend(value);
    if (!ok) setBusy(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };

  return (
    <div role="dialog" aria-label={title} onKeyDown={onKey} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
      className={`absolute ${Z.canvasOverlay} rounded-xl border border-line bg-surface p-3 shadow-float`} style={{ left, top, width: WIDTH }}>
      <p className="mb-2 truncate text-[13px] font-semibold text-ink">{title}</p>
      {extra && <div className="mb-2">{extra}</div>}
      <textarea ref={area} rows={3} value={text} disabled={busy} onChange={(e) => { setText(e.target.value); onTextChange?.(!!e.target.value.trim()); }}
        aria-label={title} placeholder={placeholder}
        className="block w-full resize-none rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none transition placeholder:text-subtext focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-canvas" />
      {note && <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-ink-2">{note}</div>}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-xs text-subtext">{t('ws.quickHint')}</span>
        <div className="flex gap-1.5">
          <Button size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
          <Button size="sm" variant="primary" loading={busy} disabled={!text.trim()} onClick={send}>{t('comments.send')}</Button>
        </div>
      </div>
    </div>
  );
}
