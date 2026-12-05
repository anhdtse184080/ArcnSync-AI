import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, ChevronRight, ChevronUp, Download, History, Trash2, Upload } from 'lucide-react';
import { Avatar, Button, StatusChip, Z, toast } from '@/components/ui';
import { t } from '@/i18n';
import { Thumb } from './ItemPanel';
import { OpTag } from './MemberDxfUpload';
import { changeCount, changeLines, draftChangeCount, draftPatches, layoutCount, layoutLines, signedVnd, draftsSummaryText, summarizeDrafts, totalDelta } from './roomDrafts';
import { ribbonBtn } from './wsClasses';
import type { ChangeLine, MemberDraftRow } from './roomDrafts';
import type { DesignElement, Product, RoomDraft } from './types';

/**
 * Popover with its own toggle: upward from the status bar (a chevron), or downward from the top bar with another icon.
 * The panel scrolls inside. Esc (focus inside) or a click outside closes it.
 */
export function UpPopover({ open, onOpenChange, label, maxH = 'max-h-48', width = 'w-[min(22rem,calc(100vw-1.5rem))]', down = false, icon, children }: {
  open: boolean; onOpenChange: (v: boolean) => void; label: string; maxH?: string; width?: string;
  /** Opens below the toggle (top bar). */
  down?: boolean;
  /** Toggle icon in place of the chevron. */
  icon?: ReactNode;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) onOpenChange(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, onOpenChange]);
  return (
    <div ref={box} className="relative shrink-0" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); onOpenChange(false); btn.current?.focus(); } }}>
      <button ref={btn} type="button" aria-expanded={open} aria-label={label} title={label} onClick={() => onOpenChange(!open)} className={ribbonBtn(open)}>
        {icon ?? <ChevronUp aria-hidden className={`h-4 w-4 transition-transform motion-reduce:transition-none ${open ? '' : 'rotate-180'}`} />}
      </button>
      <div hidden={!open} className={`ws-pop absolute ${down ? 'top-full mt-2' : 'bottom-full mb-2'} right-0 ${Z.menu} ${width} ${maxH} overflow-y-auto rounded-xl border border-line bg-surface shadow-float`}>
        {children}
      </div>
    </div>
  );
}

/**
 * Member's drafts in the status bar. One room: one line with its actions. Two or more: one summary line with Save all
 * and Mark all ready, and a chevron that opens the rooms one per line (upward, scrolling inside).
 */
export function MemberDraftBar({ rows, busy, onSave, onReady, onDiscard, canDiscard, onUploadDxf, onShowLastUpload, swaps = true }: {
  rows: MemberDraftRow[]; busy: boolean;
  /** Resolve true when saved; failures are reported by the page. */
  onSave: (r: MemberDraftRow) => Promise<boolean>;
  onReady: (r: MemberDraftRow) => Promise<boolean>;
  /** Shown on rooms with a saved draft, when can('discardRoomDraft'). */
  onDiscard?: (r: MemberDraftRow) => void;
  canDiscard?: (r: MemberDraftRow) => boolean;
  /** Left out when the top bar already offers the upload. */
  onUploadDxf?: () => void;
  /** Reopens the result of the last DXF upload, when there was one. */
  onShowLastUpload?: () => void;
  /** false at Layout: no product swaps on the web, so no Save draft; changes come only from the uploaded DXF. */
  swaps?: boolean;
}) {
  const sum = summarizeDrafts(rows);
  const [open, setOpen] = useState(false);
  // opens by itself when one room is left to send
  const [seenNotReady, setSeenNotReady] = useState(sum.notReady);
  if (seenNotReady !== sum.notReady) {
    setSeenNotReady(sum.notReady);
    if (sum.notReady === 1 && rows.length > 1) setOpen(true);
  }
  const [running, setRunning] = useState(false);
  const off = busy || running;
  const extras = <>
    {onShowLastUpload && (
      <button type="button" onClick={onShowLastUpload} aria-label={t('drafts.lastUpload')} title={t('drafts.lastUpload')} className={ribbonBtn()}><History aria-hidden className="h-4 w-4" /></button>
    )}
    {onUploadDxf && <Button size="sm" disabled={off} onClick={onUploadDxf}><Upload aria-hidden className="h-3.5 w-3.5" />{t('drafts.uploadDxf')}</Button>}
  </>;
  // no draft yet: only the tools (what to do next is the canvas' step hint, never a line of text here)
  if (!rows.length) return <div className="flex min-w-0 items-center gap-2">{extras}</div>;
  // one main action per screen: only the first line that still needs the Member gets the filled button
  const first = rows.find((r) => r.count > 0 && (r.dirty || !r.ready));
  const line = (r: MemberDraftRow, inList: boolean) => {
    const waiting = r.ready && !r.dirty;
    const discard = onDiscard && r.saved && (canDiscard?.(r) ?? true) && (
      <button type="button" disabled={off} aria-label={`${t('drafts.discardDraft')} · ${r.roomName}`} title={t('drafts.discardDraft')} onClick={() => onDiscard(r)} className={ribbonBtn()}>
        <Trash2 aria-hidden className="h-4 w-4" />
      </button>
    );
    return (
      <div className={`flex min-w-0 items-center gap-2 ${inList ? 'px-3 py-2' : ''}`}>
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink" title={r.roomName}>
          {r.count ? t('drafts.forRoom', { room: r.roomName, n: r.count }) : t('drafts.commentsOnly', { room: r.roomName })}
        </span>
        {waiting ? <>
          <StatusChip kind="roomDraft" value="READY" size="sm" />
          <span className="hidden shrink-0 text-xs text-subtext sm:inline">{t('drafts.waitingLead')}</span>
          {discard}
        </> : <>
          {discard}
          {swaps && <Button size="sm" disabled={!r.dirty || off} onClick={() => { void onSave(r); }}>{t('drafts.saveDraft')}</Button>}
          {r.count > 0 && <Button size="sm" variant={!inList && r === first ? 'primary' : 'secondary'} disabled={off} onClick={() => { void onReady(r); }}>{t('drafts.markReady')}</Button>}
        </>}
      </div>
    );
  };
  if (rows.length === 1) return <div className="flex min-w-0 items-center gap-2">{line(rows[0], false)}{extras}</div>;
  /** One room after another; stops at the first failure (the page says why), one toast when all went through. */
  const each = async (list: MemberDraftRow[], fn: (r: MemberDraftRow) => Promise<boolean>, done: string) => {
    setRunning(true);
    let ok = 0;
    try { for (const r of list) { if (!(await fn(r))) break; ok++; } } finally { setRunning(false); }
    if (ok && ok === list.length) toast.success(t(done, { n: ok }));
  };
  const toSave = rows.filter((r) => r.dirty);
  const toReady = rows.filter((r) => !r.ready && r.count > 0);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 truncate text-[13px] font-medium text-ink">{draftsSummaryText(sum.rooms, sum.changes)}</span>
      {swaps && <Button size="sm" disabled={!sum.dirty || off} onClick={() => each(toSave, onSave, 'drafts.savedAll')}>{t('drafts.saveAll')}</Button>}
      <Button size="sm" variant="primary" disabled={!toReady.length || off} onClick={() => each(toReady, onReady, 'drafts.markedAllReady')}>{t('drafts.markAllReady')}</Button>
      {extras}
      <UpPopover open={open} onOpenChange={setOpen} label={t('drafts.showRooms')}>
        <ul className="divide-y divide-line">{rows.map((r) => <li key={r.roomId}>{line(r, true)}</li>)}</ul>
      </UpPopover>
    </div>
  );
}

function ProductMini({ product }: { product: Product | null }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <Thumb path={product?.thumbnail_url ?? null} className="h-7 w-7" />
      <span className="min-w-0">
        <span className="line-clamp-2 text-xs leading-4 text-ink-2">{product?.name ?? t('drafts.notChosen')}</span>
        {product?.unavailable && <span className="block text-[11px] font-medium leading-4 text-rose-700">{t('drafts.noLongerAvailable')}</span>}
      </span>
    </span>
  );
}

/** Old product → new product and the price difference. Also shown in the Selected item tab during Compare. */
export function ChangeSummary({ line }: { line: ChangeLine }) {
  return (
    <>
      <span className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-[13px] font-medium text-ink">{line.name}</span>
        {line.layout && <OpTag op={line.layout.op} />}
        {line.swap && <span className="shrink-0 text-xs font-semibold tabular-nums text-ink">{signedVnd(line.delta)}</span>}
      </span>
      {line.swap && (
        <span className="mt-1 flex items-center gap-1.5">
          <ProductMini product={line.swap.from} />
          <ArrowRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-subtext-2" />
          <ProductMini product={line.swap.to} />
        </span>
      )}
      {line.overridesChanged && <span className="mt-0.5 block text-xs text-subtext">{t('drafts.overrideChanged')}</span>}
    </>
  );
}

/** Lead's list of the Members' drafts, above the Save bar. */
export function RoomDraftsBlock({ drafts, avatars, elements, previewId, onPreview, onPickLine, commentText, comparing, canCompare, onCompare, onShowIgnored, onDownloadFile, onDiscard }: {
  drafts: RoomDraft[];
  /** Avatar letters by designer id (avatarLabels). */
  avatars: Record<string, string>;
  /** The version's own items, without any draft on them. */
  elements: readonly DesignElement[];
  previewId: string | null;
  onPreview: (d: RoomDraft) => void;
  onPickLine: (l: ChangeLine) => void;
  commentText: (id: string) => string | undefined;
  comparing: boolean;
  canCompare: boolean;
  onCompare: () => void;
  /** The Member tried to change items outside their rooms in the last upload. */
  onShowIgnored: (d: RoomDraft) => void;
  /** The DXF the Member uploaded. */
  onDownloadFile: (d: RoomDraft) => void;
  /** Lead throws the draft away, e.g. when its moved items can't be merged without a Major round. */
  onDiscard?: (d: RoomDraft) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = drafts.filter((d) => draftChangeCount(d) > 0);
  if (!shown.length) return null;
  return (
    <section aria-label={t('drafts.blockTitle')}>
      <div className="flex items-center justify-between gap-2 px-4 pt-2.5">
        <h3 className="text-[13px] font-semibold text-ink">{t('drafts.blockTitle')}</h3>
        {(canCompare || comparing) && (
          <Button size="sm" variant="ghost" aria-pressed={comparing} className={comparing ? 'bg-brand-soft text-brand' : ''} onClick={onCompare}>{t('drafts.compareBeforeMerge')}</Button>
        )}
      </div>
      <ul className="px-4 pb-2">
        {shown.map((d) => {
          const open = openId === d.id;
          const lines = open ? [...layoutLines(elements, [d]), ...changeLines(elements, draftPatches([d]))] : [];
          const ignored = d.last_upload?.ignored.length ?? 0;
          const handled = open ? d.addressed_comment_ids.flatMap((id) => commentText(id) ?? []) : [];
          return (
            <li key={d.id} className="py-1.5">
              <div className="flex items-center gap-2">
                <button type="button" aria-expanded={open} aria-label={t('drafts.showChanges', { room: d.room_name })} onClick={() => setOpenId(open ? null : d.id)}
                  className="flex min-w-0 flex-1 items-center gap-1 rounded text-left text-[13px] focus-visible:outline-2 focus-visible:outline-brand">
                  <ChevronRight aria-hidden className={`h-3.5 w-3.5 shrink-0 text-subtext transition-transform ${open ? 'rotate-90' : ''}`} />
                  <Avatar id={d.designer_id} name={d.designer_name} label={avatars[d.designer_id]} />
                  <span className="ml-1 min-w-0">
                    <span className="block truncate font-medium text-ink" title={d.room_name}>{d.room_name}</span>
                    <span className="flex gap-1 text-xs text-subtext"><span className="min-w-0 truncate" title={d.designer_name}>{d.designer_name}</span><span aria-hidden>·</span><span className="shrink-0 tabular-nums">{t('drafts.changes', { n: draftChangeCount(d) })}</span></span>
                  </span>
                </button>
                <StatusChip kind="roomDraft" value={d.status} size="sm" />
                <Button size="sm" variant="ghost" aria-pressed={previewId === d.id} aria-label={t('drafts.previewOf', { room: d.room_name })}
                  className={previewId === d.id ? 'bg-brand-soft text-brand' : ''} onClick={() => onPreview(d)}>{t('drafts.preview')}</Button>
              </div>
              <div className="ml-[18px] mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-ink-2">
                <span>{t('drafts.layoutCount', { n: layoutCount(d) })}</span>
                <span aria-hidden className="text-subtext-2">·</span>
                <span>{t('drafts.productCount', { n: changeCount(d) })}</span>
                {ignored > 0 && (
                  <button type="button" onClick={() => onShowIgnored(d)} aria-label={t('drafts.ignored', { n: ignored })}
                    className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-accent-text hover:bg-accent/30 focus-visible:outline-2 focus-visible:outline-brand">
                    {t('drafts.ignoredChip', { n: ignored })}
                  </button>
                )}
              </div>
              {d.status !== 'READY' && <p className="ml-[18px] mt-0.5 text-xs text-subtext">{t('drafts.notReady')}</p>}
              {open && (
                <div className="ml-[18px] mt-1.5 rounded-lg border border-line">
                  <ul className="divide-y divide-line">
                    {lines.map((l) => (
                      <li key={`${l.layout?.op ?? 'p'}-${l.elementId}`}>
                        <button type="button" onClick={() => onPickLine(l)} className="block w-full px-2.5 py-2 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                          <ChangeSummary line={l} />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="flex justify-between gap-2 border-t border-line px-2.5 py-1.5 text-xs">
                    <span className="text-ink-2">{t('drafts.roomTotal')}</span>
                    <span className="font-semibold tabular-nums text-ink">{signedVnd(totalDelta(lines))}</span>
                  </p>
                  {(d.has_source_file || onDiscard) && (
                    <div className="flex flex-wrap justify-between gap-2 border-t border-line px-2.5 py-1.5">
                      {d.has_source_file ? <Button size="sm" variant="ghost" onClick={() => onDownloadFile(d)}><Download aria-hidden className="h-3.5 w-3.5" />{t('drafts.memberFile')}</Button> : <span />}
                      {onDiscard && <Button size="sm" variant="ghost" onClick={() => onDiscard(d)}><Trash2 aria-hidden className="h-3.5 w-3.5" />{t('drafts.discardDraft')}</Button>}
                    </div>
                  )}
                  {!!handled.length && (
                    <div className="border-t border-line px-2.5 py-1.5">
                      <p className="text-xs font-medium text-ink-2">{t('drafts.handledComments')}</p>
                      <ul className="mt-0.5 space-y-0.5">{handled.map((c, i) => <li key={i} className="line-clamp-2 text-xs text-ink-2">{c}</li>)}</ul>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
