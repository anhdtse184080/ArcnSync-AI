import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowUp } from 'lucide-react';
import { Tabs } from '@/components/ui';
import { statusInfo } from '@/components/ui/status';
import { t } from '@/i18n';
import { commentKind, elementName, formatTime, formatVnd, proposalDelta, statusMatches, versionLabel, waitingForMe } from './logic';
import type { CommentThread, ReopenNote, StatusFilter } from './logic';
import { Thumb } from './ItemPanel';
import { signedVnd } from './roomDrafts';
import type { CommentStatus, Floor, Role } from './types';
import { base, sendBtn } from './wsClasses';

interface Props {
  threads: CommentThread[];
  /** Reopen reasons written on this version: pinned at the top under every filter, no actions, never counted. */
  notes?: ReopenNote[];
  /** Viewer role: decides which threads are waiting for my reply. */
  me: Role;
  floors: Floor[];
  floorId: string;
  labels: Record<string, string>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Selected room: list can be narrowed to its comments. */
  room: { name: string; has: (x: CommentThread) => boolean } | null;
  /** The composer at the bottom only writes general comments; items and spots are commented on in comment mode (C). */
  composerPlaceholder: string;
  /** Member: threads in their rooms. Adds a "My rooms" filter, on by default. */
  mine?: { has: (x: CommentThread) => boolean };
  /** Member: mark a thread as handled in their draft, a hint for the Lead. */
  draftTick?: { can: (x: CommentThread) => boolean; checked: (x: CommentThread) => boolean; onToggle: (x: CommentThread, on: boolean) => void };
  allow: { comment: boolean; reply: boolean; respond: boolean; address: boolean };
  /** The conversation is closed (an approved layout): this line takes the composer's place. */
  closedNote?: string;
  onAddress: (id: string) => Promise<void>;
  onCreate: (text: string) => Promise<boolean>;
  onReply: (id: string, text: string) => Promise<void>;
  onAccept: (id: string) => Promise<void>;
  onNotYet: (id: string, text: string) => Promise<void>;
  /** Designer: put the suggested product in the draft. can() decides per thread. */
  apply?: { can: (x: CommentThread) => boolean; onApply: (x: CommentThread) => Promise<void> };
}

/** Suggested product: small image, name, price and the difference with the item's current product. */
export function ProposalChip({ name, price, supplier, thumb, current, unavailable, action }: {
  name: string; price: string; supplier: string; thumb: string | null; current: string | null | undefined; unavailable?: boolean; action?: ReactNode;
}) {
  const delta = proposalDelta(price, current);
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-canvas p-1.5">
      <Thumb path={unavailable ? null : thumb} className="h-9 w-9" />
      <div className="min-w-0 flex-1 text-xs">
        <p className="truncate font-medium text-ink" title={name}>{name}</p>
        <p className="flex flex-wrap gap-x-1.5 tabular-nums text-ink-2">
          <span className="font-semibold text-ink">{formatVnd(price)}</span>
          {delta && <span>{t('comments.vsCurrent', { delta: signedVnd(delta) })}</span>}
          {supplier && <span className="truncate text-subtext">{supplier}</span>}
        </p>
        {unavailable && <span className="mt-0.5 inline-block rounded-full bg-rose-50 px-1.5 text-[11px] font-medium text-rose-700">{t('drafts.noLongerAvailable')}</span>}
      </div>
      {action}
    </div>
  );
}

/** Small text button inside a thread; one filled action at most. */
const actBtn = (primary = false) => `${base} h-7 px-2.5 ${primary ? 'bg-brand text-surface hover:bg-brand-hover' : 'border border-line-strong bg-surface text-ink hover:bg-canvas'}`;

/** Date without the year while it is this year; the tooltip keeps the whole of it. */
function shortTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getFullYear() !== new Date().getFullYear()) return formatTime(iso);
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
const Time = ({ iso }: { iso: string }) => <time dateTime={iso} title={formatTime(iso)} className="shrink-0 text-[11px] text-subtext">{shortTime(iso)}</time>;

const DOT: Record<CommentStatus, string> = { OPEN: 'bg-amber-500', ADDRESSED: 'bg-brand', RESOLVED: 'bg-line-strong' };
const Status = ({ value }: { value: CommentStatus }) => (
  <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] text-ink-2">
    <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${DOT[value]}`} />{statusInfo('comment', value).label}
  </span>
);

function Composer({ placeholder, onSend, onCancel, label, autoFocus, hint }: {
  placeholder: string; onSend: (t: string) => Promise<unknown>; onCancel?: () => void;
  /** Wording of the send button when it does more than send ("Send and reopen"); otherwise it is an icon. */
  label?: string; autoFocus?: boolean;
  /** Shown while the box is in use, so the comment list keeps the height. */
  hint?: string;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try { if ((await onSend(text.trim())) !== false) setText(''); } finally { setBusy(false); }
  };
  const worded = !!(label || onCancel);
  return (
    <div onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}>
      <div className="flex items-end gap-1 rounded-lg border border-line-strong bg-surface py-0.5 pl-2.5 pr-1 transition focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15">
        <textarea autoFocus={autoFocus} rows={1} value={text} aria-label={placeholder} onChange={(e) => setText(e.target.value)} placeholder={placeholder}
          className="max-h-28 min-h-7 min-w-0 flex-1 resize-none bg-transparent py-1 text-[13px] leading-5 text-ink outline-none [field-sizing:content] placeholder:text-subtext"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        {!worded && (
          <button type="button" onClick={send} disabled={!text.trim() || busy} aria-label={t('comments.send')} title={t('ws.quickHint')} className={sendBtn}><ArrowUp aria-hidden className="h-4 w-4" /></button>
        )}
      </div>
      {worded && (
        <div className="mt-1.5 flex justify-end gap-1.5">
          {onCancel && <button type="button" onClick={onCancel} className={actBtn()}>{t('common.cancel')}</button>}
          <button type="button" onClick={send} disabled={!text.trim() || busy} className={actBtn(true)}>{label ?? t('comments.send')}</button>
        </div>
      )}
      {hint && (focused || !!text) && <p className="mt-1.5 text-[11px] leading-4 text-subtext">{hint}</p>}
    </div>
  );
}

export function CommentPanel(p: Props) {
  const [mineOnly, setMineOnly] = useState(true);
  const inScope = (x: CommentThread) => !p.mine || !mineOnly || p.mine.has(x);
  const waiting = p.threads.filter((x) => inScope(x) && waitingForMe(x.root, p.me));
  // "Waiting for me" is the default whenever someone is waiting on a reply
  const [status, setStatus] = useState<StatusFilter | 'WAITING'>(() => (waiting.length ? 'WAITING' : 'UNRESOLVED'));
  const canWait = p.me === 'designer' || p.me === 'homeowner';
  const [allFloors, setAllFloors] = useState(false);
  const [roomOnly, setRoomOnly] = useState(true);
  const [notYet, setNotYet] = useState<string | null>(null);
  // a comment picked elsewhere (a pin on the plan) is scrolled into view when its row is in the list
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!p.selectedId) return;
    listRef.current?.querySelector<HTMLElement>(`[data-thread="${CSS.escape(p.selectedId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [p.selectedId]);
  const floorName = (id: string | null) => p.floors.find((f) => f.id === id)?.name;
  const multi = p.floors.length > 1;
  const list = p.threads.filter((x) => inScope(x) && (status === 'WAITING' ? waitingForMe(x.root, p.me) : statusMatches(x.root, status))
    && (!multi || allFloors || !x.root.floor_id || x.root.floor_id === p.floorId)
    && (!p.room || !roomOnly || p.room.has(x)));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2 pt-3">
        <Tabs size="sm" label={t('workspace.comments')} value={status} onChange={setStatus}
          items={[
            ...(canWait ? [{ id: 'WAITING' as const, label: t('comments.filterWaiting'), badge: waiting.length }] : []),
            { id: 'UNRESOLVED' as const, label: t('comments.filterOpen') }, { id: 'ALL' as const, label: t('comments.filterAll') },
          ]} />
        {p.mine && (
          <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly(!mineOnly)}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand ${mineOnly ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-2 hover:bg-canvas'}`}>
            {t('comments.myRooms')}
          </button>
        )}
        {p.room && (
          <button type="button" aria-pressed={roomOnly} onClick={() => setRoomOnly(!roomOnly)}
            className={`max-w-[160px] truncate rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand ${roomOnly ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-2 hover:bg-canvas'}`}>
            {t('ws.onlyRoom', { room: p.room.name })}
          </button>
        )}
        {multi && (
          <label className="ml-auto flex items-center gap-1.5 text-xs text-ink-2">
            <input type="checkbox" className="h-3.5 w-3.5 rounded border-line-strong accent-brand" checked={allFloors} onChange={(e) => setAllFloors(e.target.checked)} />
            {t('comments.allFloors')}
          </label>
        )}
      </div>

      <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto border-t border-line">
        {p.notes?.map((n) => (
          <li key={n.id} role="note" className="whitespace-pre-line break-words border-b border-line bg-canvas px-4 py-2 text-xs leading-5 text-ink-2">{n.text}</li>
        ))}
        {!list.length && <li className="px-4 py-8 text-center text-[13px] text-subtext">{t(status === 'WAITING' ? 'comments.emptyWaiting' : 'comments.empty')}</li>}
        {list.map((thread) => {
          const { root, replies, element, carried, num } = thread;
          const open = p.selectedId === root.id;
          const kind = commentKind(root);
          const floor = multi ? floorName(root.floor_id) : undefined;
          // one quiet line instead of a tag each: what it is about, then where it comes from
          const about = element ? elementName(element, p.me)
            : kind === 'element' ? t('comments.removedItem', { name: root.element?.name ?? t('comments.kind.element') })
            : kind === 'general' ? t('comments.kind.general') : t('comments.kind.point');
          const meta = [
            about, floor,
            carried && t('comments.fromVersion', { label: p.labels[root.design_version_id] ?? versionLabel(root.version_label, p.me) }),
            root.addressed_in_version_id && t('comments.addressedIn', { label: p.labels[root.addressed_in_version_id] ?? '—' }),
            !open && !!replies.length && t('comments.replies', { n: replies.length }),
          ].filter(Boolean).join(' · ');
          const product = root.proposed_product;
          return (
            <li key={root.id} data-thread={root.id}
              className={`relative border-b border-line transition-colors ${open ? 'bg-brand-soft/40 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-brand' : 'hover:bg-canvas'}`}>
              <button type="button" aria-expanded={open} className="flex w-full items-start gap-2 px-4 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" onClick={() => p.onSelect(open ? null : root.id)}>
                {/* the same numbered dot as on the plan; a comment without a pin gets an empty one */}
                {num != null
                  ? <span role="img" aria-label={t('ws.pin', { n: num })} title={t('ws.pin', { n: num })} className={`mt-px flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums text-white ${root.status === 'RESOLVED' ? 'bg-green-600' : open ? 'bg-brand' : 'bg-rose-600'}`}>{num}</span>
                  : <span aria-hidden className="mt-px h-[18px] w-[18px] shrink-0 rounded-full border border-dashed border-line-strong" />}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate text-xs font-semibold text-ink" title={root.author.name}>{root.author.name}</span>
                    <Time iso={root.created_at} />
                    <Status value={root.status} />
                  </span>
                  <span className={`mt-0.5 whitespace-pre-line text-[13px] leading-5 text-ink [overflow-wrap:anywhere] ${open ? 'block' : 'line-clamp-3'}`}>{root.content}</span>
                  {product && !open && (
                    <span className="mt-0.5 flex min-w-0 gap-1.5 text-xs text-ink-2">
                      <span className="min-w-0 truncate" title={product.name}>{t('comments.suggested')}: {product.name}</span>
                      <span className={`shrink-0 tabular-nums ${product.available ? 'font-medium text-ink' : 'text-rose-700'}`}>{product.available ? formatVnd(product.price) : t('drafts.noLongerAvailable')}</span>
                    </span>
                  )}
                  <span className="mt-0.5 block text-[11px] leading-4 text-subtext [overflow-wrap:anywhere]">{meta}</span>
                  {p.allow.respond && root.status === 'ADDRESSED' && !open && <span className="mt-0.5 block text-[11px] font-medium text-accent-text">{t('comments.yourTurn')}</span>}
                </span>
              </button>
              {open && (
                <div className="space-y-2 pb-3 pl-[42px] pr-4">
                  {product && (
                    <ProposalChip name={product.name} price={product.price} supplier={product.supplier_name}
                      thumb={product.thumbnail_url} current={element?.product?.unit_price} unavailable={!product.available} />
                  )}
                  {!!replies.length && (
                    <ul className="space-y-1.5 border-l-2 border-line pl-2.5">
                      {replies.map((r) => (
                        <li key={r.id} className="text-[13px] leading-5">
                          <p className="flex items-center gap-1.5"><span className="min-w-0 truncate text-xs font-semibold text-ink">{r.author.name}</span><Time iso={r.created_at} /></p>
                          <p className="whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{r.content}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {p.draftTick?.can(thread) && (
                    <label className="flex items-start gap-2 text-xs leading-4 text-ink-2">
                      <input type="checkbox" className="h-4 w-4 shrink-0 rounded border-line-strong accent-brand" checked={p.draftTick.checked(thread)} onChange={(e) => p.draftTick!.onToggle(thread, e.target.checked)} />
                      {t('comments.handledInDraft')}
                    </label>
                  )}
                  {notYet !== root.id && (
                    <div className="flex flex-wrap gap-1.5 empty:hidden">
                      {p.allow.respond && root.status === 'ADDRESSED' && <>
                        <button type="button" className={actBtn(true)} onClick={() => p.onAccept(root.id)}>{t('comments.accept')}</button>
                        <button type="button" className={actBtn()} onClick={() => setNotYet(root.id)}>{t('comments.notYet')}</button>
                      </>}
                      {p.apply?.can(thread) && <button type="button" className={actBtn(true)} title={t('comments.applyHint')} onClick={() => p.apply!.onApply(thread)}>{t('comments.apply')}</button>}
                      {p.allow.address && root.status === 'OPEN' && <button type="button" className={actBtn()} onClick={() => p.onAddress(root.id)}>{t('comments.markAddressed')}</button>}
                    </div>
                  )}
                  {p.apply?.can(thread) && <p className="text-[11px] leading-4 text-subtext">{t('comments.applyHint')}</p>}
                  {notYet === root.id ? (
                    <Composer key="notYet" autoFocus placeholder={t('comments.notYetPlaceholder')} label={t('comments.reopen')} onCancel={() => setNotYet(null)}
                      onSend={async (text) => { await p.onNotYet(root.id, text); setNotYet(null); }} />
                  ) : p.allow.reply && root.status !== 'RESOLVED' && (
                    <Composer key="reply" placeholder={t('comments.replyPlaceholder')} onSend={(text) => p.onReply(root.id, text)} />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {p.closedNote ? (
        <p role="status" className="shrink-0 border-t border-line bg-surface px-4 py-2.5 text-xs text-ink-2">{p.closedNote}</p>
      ) : p.allow.comment && (
        <div className="shrink-0 border-t border-line bg-surface px-3 py-2.5">
          <Composer hint={`${t('comments.forGeneral')}. ${t('comments.hint')}`} placeholder={p.composerPlaceholder} onSend={p.onCreate} />
        </div>
      )}
    </div>
  );
}
