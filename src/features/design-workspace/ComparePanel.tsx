import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { ErrorState, Skeleton } from '@/components/ui';
import { errorText, t } from '@/i18n';
import { changeMarks, changesCsv, groupMarks, movedSets, roomAt, shiftText, turnText, withoutUnchosen } from './compareMarks';
import type { Change3D, ItemBox, ChangeGroup, ChangeMark } from './compareMarks';
import { designApi } from './designApi';
import type { DiffKind } from './logic';
import { DIFF_COLORS, drawnSize, elementName, mountY, versionLabel } from './logic';
import { Plan2D } from './Plan2D';
import type { Insets } from './view';
import type { Layers, Plan2DHandle, PlanMark, ViewBox } from './Plan2D';
import { mergeComparison } from './roomDrafts';
import type { ChangeLine } from './roomDrafts';
import type { DesignElement, DesignVersion, Product, Pt, Role, VersionComparison } from './types';
import { Thumb } from './ItemPanel';
import { formatVnd } from './logic';
import type { Ref } from 'react';

/** Compare with a result that is not a version yet: the items after merging, on the right. */
export interface MergePreview {
  base: DesignVersion;
  elements: DesignElement[];
  lines: ChangeLine[];
  selectedId: string | null;
  onPick: (elementId: string) => void;
}

interface Props {
  merge?: MergePreview;
  /** Viewer role: homeowners read "Design 3", designers "v3" (when no display name is given). */
  role: string;
  /** Display names by version id ("Layout v4", "3D v4-a"). */
  names?: Record<string, string>;
  /** Older version on the left, the version being viewed on the right (same stage). */
  fromId: string;
  toId: string;
  floorId: string;
  layers: Layers;
  /** Shared 2D view: both halves pan and zoom together. */
  view: ViewBox | null;
  onViewChange: (v: ViewBox | null) => void;
  /** Zoom buttons: one handle is enough because both halves share the view. */
  planRef?: Ref<Plan2DHandle>;
  /** Height (px) of the floating toolbar over the canvas: the version labels and legend sit below it. */
  topInset?: number;
  /** Room the floating tools take over the single plan, for Fit. */
  fitInsets?: Insets;
  /** 2D plans side by side, or the version on the right in 3D (needs scene3d). The toolbar's 2D / 3D switch drives it. */
  mode?: '2d' | '3d';
  /** Draws the version on the right in 3D with the changes over it (the workspace passes its lazy 3D view). */
  scene3d?: (p: { version: DesignVersion; floorId: string; changes: Change3D[]; sceneRef: RefObject<CompareScene | null>; /** null: clicked beside the items. */ onPickId: (elementId: string | null) => void }) => ReactNode;
}

/** along: names of the items that moved with it. */
type ProductSide = Pick<Product, 'name' | 'unit_price' | 'thumbnail_url'> | null;
/** swap: a product swap's old and new product, shown as two pictures in the list (names alone said little). */
type ListedGroup = ChangeGroup & { along: string; swap?: { from: ProductSide; to: ProductSide } };

/** What Compare needs of the 3D view. */
export interface CompareScene { focusItem(boxes: ItemBox[], room?: Pt): void }

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Old places in the drawing: grey, so orange always means "now". */
const OLD_COLOR = '#64748b';
const SLIDE_MS = 900;

/** 0 = the older version, 1 = the newer one; goes there smoothly (at once when the viewer asked for less motion). */
function useSlide(after: boolean): number {
  const [at, setAt] = useState(after ? 1 : 0);
  const now = useRef(at);
  useEffect(() => {
    const from = now.current, to = after ? 1 : 0;
    if (from === to) return;
    const set = (v: number) => { now.current = v; setAt(v); };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { set(to); return; }
    const start = performance.now();
    let id = requestAnimationFrame(function step(time) {
      const p = Math.min(1, Math.max(0, (time - start) / SLIDE_MS));
      set(p === 1 ? to : from + (to - from) * p * p * (3 - 2 * p));
      if (p < 1) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [after]);
  return at;
}

const kindName = (k: DiffKind) => t(`compare.kind.${k}`);
/** What a change says under the item's name. Exact offsets, turns and sizes are for the team; the homeowner reads plain words. */
const markDetail = (m: ChangeMark, homeowner: boolean) => {
  const bits: string[] = [];
  if (m.kind === 'added') bits.push(t('compare.kind.added'));
  if (m.kind === 'removed') bits.push(t('compare.kind.removed'));
  if (m.dx || m.dy) bits.push(homeowner ? t('compare.movedBy', { cm: Math.max(1, Math.round(Math.hypot(m.dx, m.dy) / 10)) }) : shiftText(m));
  if (m.turn) bits.push(homeowner ? t('compare.rotated') : t('compare.turned', { deg: turnText(m) }));
  if (m.size && !(homeowner && m.product)) bits.push(t('compare.resized', { from: m.size.from.join(' × '), to: m.size.to.join(' × ') }));
  if (m.product) {
    const { from, to } = m.product;
    // the homeowner's name line already says the new product
    bits.push(!to ? t('compare.productRemoved', { name: from ?? '' })
      : !from ? (homeowner ? t('compare.newlyChosen') : t('compare.chosen', { name: to }))
      : homeowner ? t('compare.insteadOf', { name: from }) : t('compare.replaced', { from, to }));
  }
  if (!bits.length) bits.push(t('compare.kind.changed'));
  return bits.join(' · ');
};

/**
 * Compare two versions on one plan (Before / After slides the furniture across), or the newer one in 3D; a merge preview keeps
 * its two plans side by side. Changes that read the same, and items moved as a set, share one number and one arrow. The
 * drawing shows numbers only; the picked one gets its outline and its words, the rest is in the list.
 */
/** More product swaps than this: their numbers leave the drawing (the list keeps them). */
const MAX_SWAP_BADGES = 8;

export function ComparePanel({ merge, role, names, fromId, toId, floorId, layers, view, onViewChange, planRef, topInset = 12, fitInsets, scene3d, mode = '2d' }: Props) {
  const homeowner = role === 'homeowner';
  const sceneRef = useRef<CompareScene | null>(null);
  const [fetchedPair, setPair] = useState<[DesignVersion, DesignVersion] | null>(null);
  const [fetchedDiff, setDiff] = useState<VersionComparison | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  /** Picked line; at: which of its items the view is on (picking it again goes to the next one). */
  const [active, setActive] = useState<{ n: number; seq: number; at: number; zoomed: boolean } | null>(null);
  /** Which of the two versions the single plan shows; switching slides the furniture across. */
  const [after, setAfter] = useState(true);
  const slide = useSlide(after);
  const [kind, setKind] = useState<DiffKind | 'all'>('all');
  const [roomName, setRoom] = useState('');
  const merging = !!merge;
  const pair: [DesignVersion, DesignVersion] | null = merge ? [merge.base, { ...merge.base, elements: merge.elements, label: t('drafts.afterMerge') }] : fetchedPair;
  const diff = merge ? mergeComparison(merge.lines, floorId) : fetchedDiff;

  // The old pair and tint stay until the new ones arrive: picking another version must not blank the drawing or its zoom.
  useEffect(() => {
    if (merging) return;
    let alive = true;
    Promise.all([designApi.getVersion(fromId), designApi.getVersion(toId)])
      .then((p) => { if (alive) { setPair(p); setError(''); } })
      .catch((e) => alive && setError(errorText(e)));
    return () => { alive = false; };
  }, [merging, fromId, toId, attempt]);
  useEffect(() => {
    if (merging) return;
    let alive = true;
    designApi.compare(fromId, toId, floorId)
      .then((d) => alive && setDiff(d))
      .catch(() => alive && setDiff(null)); // tint is optional; the drawings still show
    return () => { alive = false; };
  }, [merging, fromId, toId, floorId]);
  // another pair of versions: the old numbers and filters mean nothing
  useEffect(() => { setActive(null); setKind('all'); setRoom(''); setAfter(true); }, [fromId, toId, floorId]);

  const clear = () => setActive(null);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) setActive(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  const hl = useMemo(() => {
    const a: Record<string, DiffKind> = {}, b: Record<string, DiffKind> = {};
    if (!diff) return { a, b };
    // the left side is the same version, so the same item is tinted on both
    if (merging) for (const r of diff.overrides_changed) a[r.from.id] = 'changed';
    for (const e of diff.added) b[e.id] = 'added';
    for (const e of diff.removed) a[e.id] = 'removed';
    // an item with several changes takes the colour of its number: moved, then product, then properties
    for (const r of diff.overrides_changed) b[r.to.id] = 'changed';
    for (const r of diff.replaced) { a[r.from.id] = 'replaced'; b[r.to.id] = 'replaced'; }
    for (const m of diff.moved) { a[m.from.id] = 'moved'; b[m.to.id] = 'moved'; }
    return { a, b };
  }, [diff, merging]);

  const floorOf = (v: DesignVersion) => v.floors.find((f) => f.id === floorId) ?? v.floors[0];
  const { groups, unchosen } = useMemo(() => {
    const none = { groups: [] as ListedGroup[], unchosen: 0 };
    if (!diff || !pair) return none;
    const f = floorOf(pair[1]) ?? floorOf(pair[0]);
    if (!f) return none;
    const on = (v: DesignVersion) => v.elements.filter((e) => e.floor_id === f.id);
    const a = on(pair[0]), b = on(pair[1]), byId = new Map([...a, ...b].map((e) => [e.id, e]));
    // only the designer works with block names
    const nameOf = (m: ChangeMark) => {
      const e = byId.get(m.toId ?? m.fromId ?? '');
      return role === 'designer' || !e ? m.name : elementName(e, role as Role);
    };
    const every = changeMarks(diff, a, b, f.scene_json);
    const { marks: all, unchosen: open } = merging ? { marks: every, unchosen: 0 } : withoutUnchosen(every);
    const list = groupMarks(all, nameOf, (m) => markDetail(m, homeowner), movedSets(all, a, b)).map((g) => {
      const names = g.members.map(nameOf);
      const m0 = g.marks[0];
      const from = m0?.fromId ? byId.get(m0.fromId)?.product ?? null : null, to = m0?.toId ? byId.get(m0.toId)?.product ?? null : null;
      const swap = g.kind === 'replaced' && (from || to) ? { from, to } : undefined;
      return { ...g, swap, along: [...new Set(names)].map((n) => { const k = names.filter((x) => x === n).length; return k > 1 ? `${k} × ${n}` : n; }).join(', ') };
    });
    // the added items have none either
    return { groups: list, unchosen: open && b.filter((e) => !e.product).length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diff, pair?.[0], pair?.[1], floorId, role]);

  if (error) return <div className="p-6"><ErrorState message={error} onRetry={() => { setError(''); setAttempt((n) => n + 1); }} /></div>;
  if (!pair) return <Skeleton className="h-full w-full rounded-none" />;

  // the drawing shows what the list shows
  const shown = groups.filter((g) => (kind === 'all' || g.kind === kind) && (!roomName || g.room === roomName));
  const activeGroup = active ? shown.find((g) => g.n === active.n) ?? null : null;
  const activeMark = activeGroup && active ? activeGroup.marks[active.at % activeGroup.marks.length] : null;
  // lamps that are switched off in the drawing keep their line but carry no number, unless picked
  const lampIds = layers.lights ? null : new Set(pair.flatMap((v) => v.elements.filter((e) => e.element_type === 'LIGHTING').map((e) => e.id)));
  // a product swap moves nothing: past a handful, a number on every item buried the plan (50 after the first pick).
  // They stay in the list and show one by one when picked there
  const swaps = shown.flatMap((g) => g.marks).filter((m) => m.kind === 'replaced' || m.kind === 'changed').length;
  const quietSwap = (m: ChangeMark) => swaps > MAX_SWAP_BADGES && (m.kind === 'replaced' || m.kind === 'changed');
  const marks = shown.flatMap((g) => g.marks).filter((m) => m.n === activeGroup?.n || (!lampIds?.has(m.toId ?? m.fromId ?? '') && !quietSwap(m)));
  const lampOff = (m: ChangeMark) => !!lampIds?.has(m.toId ?? m.fromId ?? '');
  // the items of a set carry no number and no arrow of their own; picked, their old places show too
  const activeMembers = (activeGroup?.members ?? []).filter((m) => !lampOff(m));
  const color = (m: ChangeMark) => DIFF_COLORS[m.kind];
  const isOn = (m: ChangeMark) => m.n === activeGroup?.n;
  // right: where things are now, one arrow per change from where it was; left: where they were
  const right: PlanMark[] = marks.map((m) => ({
    n: m.n, color: color(m), at: m.at, from: m.from, active: isOn(m), dim: !!activeGroup && !isOn(m),
    // moved as well: the dashed old outline already shows how it faced
    turn: m.turn && !m.from ? { from: m.rotFrom, to: m.rotTo, r: m.radius } : null,
    label: m === activeMark && !homeowner ? [shiftText(m), turnText(m)].filter(Boolean).join(' · ') || undefined : undefined,
  }));
  const left: PlanMark[] = marks.filter((m) => m.fromId).map((m) => ({ n: m.n, color: color(m), at: m.from ?? m.at, active: isOn(m), dim: !!activeGroup && !isOn(m) }));
  // the colour follows the list: filtered out, or another change picked, is plain furniture again
  const tint = (h: Record<string, DiffKind>) => {
    if (merging && !activeGroup && shown.length === groups.length) return h;
    const ids = new Set((activeGroup ? [activeGroup] : shown).flatMap((g) => [...g.marks, ...g.members]).flatMap((m) => [m.fromId, m.toId]));
    return Object.fromEntries(Object.entries(h).filter(([id]) => ids.has(id)));
  };
  const byId = new Map(pair[0].elements.map((e) => [e.id, e]));
  const ghosts = [...marks, ...activeMembers].flatMap((m, i) => {
    const old = m.fromId ? byId.get(m.fromId) : undefined;
    if (!old) return [];
    if (m.kind === 'removed') return [{ id: `g${m.n}-${i}`, element: old, color: DIFF_COLORS.removed, cross: true }];
    return m.kind === 'moved' && (m.from || m.turn) && (!activeGroup || isOn(m)) ? [{ id: `g${m.n}-${i}`, element: old, color: OLD_COLOR }] : [];
  });
  // zoom in to about 7 m around the item
  const elsB = new Map(pair[1].elements.map((e) => [e.id, e]));
  const heightOf = (e: DesignElement | undefined) => (e ? (e.product?.height_mm ?? e.height_mm) / 1000 : 0.8);
  const scene = (floorOf(pair[1]) ?? floorOf(pair[0]))?.scene_json;
  const wallH = scene?.wall_height ?? 2.8;
  const boxOf = (e: DesignElement): ItemBox => {
    const { w, d, turned } = drawnSize(e);
    return { x: e.position.x, y: e.position.y, z: mountY(e, wallH, heightOf(e)), rot: e.position.rotation_deg + (turned ? 90 : 0), w, d, h: heightOf(e) };
  };
  const changes3d: Change3D[] = [...marks, ...activeMembers].map((m) => {
    const old = m.fromId ? byId.get(m.fromId) : undefined, now = m.toId ? elsB.get(m.toId) : undefined;
    const on = m.n === activeGroup?.n, it = now ?? old;
    const ghostOf = old && on && (m.kind === 'removed' || m.from) ? boxOf(old) : null;
    return {
      n: m.n, color: color(m), toId: m.toId, at: m.at, from: m.from, ghost: ghostOf, top: it ? mountY(it, wallH, heightOf(it)) + heightOf(it) : 0.8, active: on, dim: !!activeGroup && !on,
      turn: m.turn ? { from: m.rotFrom, to: m.rotTo, r: m.radius } : null,
      // the name only: the list has the rest
      label: m === activeMark && activeGroup ? clip(activeGroup.name, 28) : '',
    };
  });
  /** Again on the picked line: its next item, then nothing picked. Again on the same item in the drawing: nothing picked. */
  const pick = (g: ChangeGroup, at?: number) => {
    const same = active?.n === g.n;
    if (same && (at === undefined ? active.at + 1 >= g.marks.length : at === active.at)) { clear(); return; }
    const next = at ?? (same ? active.at + 1 : 0);
    setActive((a) => ({ n: g.n, seq: (a?.seq ?? 0) + 1, at: next, zoomed: !!view }));
    const m = g.marks[next];
    // clicked in the drawing: it is already in view
    if (mode !== '3d' || at !== undefined) return;
    // a move: its old place too
    const old = m.fromId ? byId.get(m.fromId) : undefined, now = m.toId ? elsB.get(m.toId) : undefined;
    const boxes = [now, (m.from || !now) ? old : undefined].flatMap((e) => (e ? [boxOf(e)] : []));
    sceneRef.current?.focusItem(boxes, scene && roomAt(scene, m.at)?.label);
  };
  const pickId = (id: string | null) => {
    if (id) for (const g of shown) {
      const i = g.marks.findIndex((m) => m.toId === id || m.fromId === id);
      if (i >= 0) { pick(g, i); return; }
      if (g.members.some((m) => m.toId === id || m.fromId === id)) { pick(g, 0); return; }
    }
    clear(); // empty space, or an item that did not change
  };
  // both places of a move in view, about 7 m around them or more; the whole plan already in view stays as it is
  const was = activeMark?.from ?? activeMark?.at;
  const focus = activeMark && was && active && (merging || active.zoomed) ? {
    key: `${active.n}-${active.seq}`, x: (activeMark.at.x + was.x) / 2, y: (activeMark.at.y + was.y) / 2,
    width: Math.max(7, Math.hypot(activeMark.at.x - was.x, activeMark.at.y - was.y) + 4),
  } : null;

  const half = (v: DesignVersion, h: Record<string, DiffKind>, planMarks: PlanMark[], isRight: boolean) => {
    const f = floorOf(v);
    const sel = merge?.selectedId ?? (activeMark ? (isRight ? activeMark.toId : activeMark.fromId) : null);
    return (
      <div className="relative min-h-0 min-w-0">
        <span style={{ top: topInset }} className="absolute left-3 z-10 rounded-md bg-surface px-2 py-0.5 text-xs font-semibold text-ink shadow-card">{names?.[v.id] ?? versionLabel(v.label, role)}</span>
        {f && <Plan2D ref={isRight ? planRef : undefined} floor={f} elements={v.elements.filter((e) => e.floor_id === f.id)} layers={layers} highlight={tint(h)} view={view} onViewChange={onViewChange}
          marks={planMarks} ghosts={isRight ? ghosts : undefined} focus={isRight ? focus : undefined}
          selectedId={sel} onSelect={(e) => { if (!merge) pickId(e?.id ?? null); else if (e && h[e.id]) merge.onPick(e.id); }} />}
      </div>
    );
  };
  /** One plan for both versions. On the way between them the newer version's items stand part of the way. */
  const single = () => {
    const [was, now] = pair, atStart = slide === 0, atEnd = slide === 1;
    const v = atStart ? was : now, f = floorOf(v);
    if (!f) return null;
    const moving = new Map(atStart || atEnd ? [] : groups.flatMap((g) => [...g.marks, ...g.members]).filter((m) => m.kind === 'moved' && m.toId).map((m) => [m.toId!, m]));
    const els = v.elements.filter((e) => e.floor_id === f.id).map((e) => {
      const m = moving.get(e.id);
      if (!m) return e;
      const from = m.from ?? m.at;
      return { ...e, position: { ...e.position, x: from.x + (m.at.x - from.x) * slide, y: from.y + (m.at.y - from.y) * slide, rotation_deg: m.rotFrom + m.turn * slide } };
    });
    const side = (on: boolean, version: DesignVersion, word: string) => (
      <button type="button" aria-pressed={after === on} onClick={() => setAfter(on)}
        className={`rounded-md px-2.5 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand ${after === on ? 'bg-brand text-surface' : 'text-ink-2 hover:bg-muted'}`}>
        {word} · {names?.[version.id] ?? versionLabel(version.label, role)}
      </button>
    );
    return (
      <div className="relative min-w-0 flex-1">
        <div role="group" aria-label={t('compare.title')} style={{ top: topInset }} className="absolute left-3 z-10 flex gap-1 rounded-lg bg-surface p-1 shadow-card">
          {side(false, was, t('compare.before'))}
          {side(true, now, t('compare.after'))}
        </div>
        <Plan2D ref={planRef} floor={f} elements={els} layers={layers} highlight={tint(atStart ? hl.a : hl.b)} view={view} onViewChange={onViewChange}
          fitInsets={fitInsets && { ...fitInsets, top: fitInsets.top + 40 }} marks={atStart ? left : atEnd ? right : undefined} ghosts={atEnd ? ghosts : undefined} focus={focus}
          selectedId={activeMark ? (atStart ? activeMark.fromId : activeMark.toId) : null} onSelect={(e) => pickId(e?.id ?? null)} />
      </div>
    );
  };
  return (
    <div className="flex h-full gap-px bg-line">
      {mode === '3d' && scene3d ? (
        <div className="relative min-w-0 flex-1">
          <span style={{ top: topInset }} className="absolute left-3 z-10 rounded-md bg-surface px-2 py-0.5 text-xs font-semibold text-ink shadow-card">
            {t('compare.vs', { to: names?.[pair[1].id] ?? versionLabel(pair[1].label, role), from: names?.[pair[0].id] ?? versionLabel(pair[0].label, role) })}
          </span>
          {scene3d({ version: pair[1], floorId: (floorOf(pair[1]) ?? pair[1].floors[0])?.id ?? floorId, changes: changes3d, sceneRef, onPickId: pickId })}
        </div>
      ) : !merge ? single() : (
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-px">
          {half(pair[0], hl.a, left, false)}
          {half(pair[1], hl.b, right, true)}
        </div>
      )}
      {diff && (
        <ChangeList groups={groups} shown={shown} unchosen={unchosen} diff={diff} active={activeGroup?.n ?? null} topInset={topInset} wide={!merging} plan={mode === "2d"}
          kind={kind} onKind={setKind} room={roomName} onRoom={setRoom} onPick={pick} onClear={clear}
          // a sheet of coordinates is for the team
          csvName={homeowner ? null : `${names?.[pair[0].id] ?? pair[0].label} - ${names?.[pair[1].id] ?? pair[1].label}`} />
      )}
    </div>
  );
}

const exportCsv = (groups: ChangeGroup[], fileName: string) => {
  const marks = groups.flatMap((g) => [...g.marks, ...g.members].map((m) => ({ ...m, name: g.name })));
  const url = URL.createObjectURL(new Blob([changesCsv(marks, kindName)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName.replace(/[\\/:*?"<>|]+/g, '-')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

/**
 * The changes by room, a column right of the drawing: filter by kind and room, click a line to bring its item to the middle
 * (again: the next one it stands for, then none). Walls and doors that changed have no item: they get a line at the top.
 */
function ChangeList({ groups, shown, unchosen, diff, active, topInset, wide, plan, kind, onKind, room, onRoom, onPick, onClear, csvName }: {
  groups: ListedGroup[]; shown: ListedGroup[]; /** Items without a product yet, not listed as changes. */ unchosen: number; diff: VersionComparison; active: number | null; topInset: number;
  /** As wide as the workspace's right column, whose place it takes. */
  wide: boolean;
  /** Beside the 2D plan: says what its dashed outlines and arrows are. */
  plan: boolean;
  kind: DiffKind | 'all'; onKind: (k: DiffKind | 'all') => void; room: string; onRoom: (r: string) => void;
  onPick: (g: ChangeGroup) => void; onClear: () => void; csvName: string | null;
}) {
  const [open, setOpen] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  // picked in the drawing: its line comes into view
  useEffect(() => { if (active) listRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [active]);
  const count = (list: ChangeGroup[]) => list.reduce((n, g) => n + g.marks.length + g.members.length, 0);
  const kinds = (['added', 'removed', 'moved', 'replaced', 'changed'] as DiffKind[]).filter((k) => groups.some((g) => g.kind === k));
  const rooms = [...new Set(groups.map((g) => g.room).filter((r): r is string => !!r))];
  const structural = [diff.walls_changed && t('compare.wallsChanged'), diff.openings_changed && t('compare.doorsChanged')].filter(Boolean) as string[];
  const sameLayout = !structural.length && groups.every((g) => g.kind === 'replaced' && g.marks.every((m) => !m.size));
  const sections = [...new Set(shown.map((g) => g.room))].map((r) => ({ room: r, groups: shown.filter((g) => g.room === r) }));
  // below 1024px the toolbar floats over this column; from there on it ends at its left edge
  const top = { '--cmp-top': `${topInset}px` } as CSSProperties;
  const width = wide ? 'w-64 lg:w-[320px] xl:w-[340px]' : 'w-64';
  if (!groups.length && !structural.length) {
    return <div style={top} className={`${width} shrink-0 bg-surface pt-[var(--cmp-top)] text-[13px] text-ink-2 lg:pt-3`}><p className="px-4">{unchosen ? t('compare.unchosen', { n: unchosen }) : t('compare.same')}</p></div>;
  }
  return (
    <section style={top} aria-label={t('compare.whatChanged')}
      className={`flex h-full shrink-0 flex-col overflow-hidden bg-surface pt-[var(--cmp-top)] text-[13px] lg:pt-0 ${open ? width : 'w-auto'}`}>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-4">
        <h2 className="flex-1 whitespace-nowrap font-semibold text-ink">{t('compare.changes', { n: count(groups) })}</h2>
        {open && csvName && groups.length > 0 && <button type="button" className="rounded px-1.5 py-0.5 text-xs font-medium text-ink-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-brand" onClick={() => exportCsv(shown, csvName)}>{t('compare.exportCsv')}</button>}
        <button type="button" aria-expanded={open} aria-label={t('compare.whatChanged')} onClick={() => setOpen((o) => !o)}
          className="rounded p-1 text-ink-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-brand lg:hidden">
          <ChevronDown aria-hidden className={`h-4 w-4 ${open ? '' : '-rotate-90'}`} />
        </button>
      </header>
      {open && (
        <>
          {kinds.length > 0 && (
            // what the colours in the drawing mean; with products only, why both plans look the same
            <div className="shrink-0 border-b border-line px-4 py-2 text-xs text-ink-2">
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {kinds.map((k) => (
                  <span key={k} className="inline-flex items-center gap-1.5 tabular-nums">
                    <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: DIFF_COLORS[k] }} />{kindName(k)} {count(groups.filter((g) => g.kind === k))}
                  </span>
                ))}
              </div>
              {plan && kinds.includes('moved') && (
                <p className="mt-1 flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-3.5 shrink-0 border border-dashed" style={{ borderColor: OLD_COLOR }} />{t('compare.oldPlace')}</p>
              )}
              {unchosen > 0 && <p className="mt-1">{t('compare.unchosen', { n: unchosen })}</p>}
              {sameLayout && <p className="mt-1">{t('compare.sameLayout')}</p>}
            </div>
          )}
          {(kinds.length > 1 || rooms.length > 1) && (
            <div className="flex shrink-0 gap-2 border-b border-line px-4 py-2">
              {kinds.length > 1 && (
                <select aria-label={t('compare.kindFilter')} value={kind} onChange={(e) => onKind(e.target.value as DiffKind | 'all')} className={select}>
                  <option value="all">{t('compare.allKinds')}</option>
                  {kinds.map((k) => <option key={k} value={k}>{kindName(k)} ({count(groups.filter((g) => g.kind === k))})</option>)}
                </select>
              )}
              {rooms.length > 1 && (
                <select aria-label={t('compare.room')} value={room} onChange={(e) => onRoom(e.target.value)} className={select}>
                  <option value="">{t('compare.allRooms')}</option>
                  {rooms.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              )}
            </div>
          )}
          <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto pb-4">
            {structural.map((s) => <p key={s} className="px-4 pt-2.5 font-medium text-ink-2">{s}</p>)}
            {sections.map((s) => (
              <section key={s.room ?? ''}>
                <h3 className="sticky top-0 z-10 bg-surface px-4 pb-1 pt-3 text-xs font-semibold text-subtext">{s.room ?? t('compare.noRoom')}</h3>
                <ol>
                  {s.groups.map((g) => (
                    <li key={g.n} className="relative">
                      <button type="button" onClick={() => onPick(g)} aria-current={g.n === active || undefined}
                        className={`flex w-full items-start gap-2.5 py-2 pl-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${g.n === active ? 'bg-brand-soft pr-11' : 'pr-4 hover:bg-muted'}`}>
                        <span className="mt-px inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-bold tabular-nums text-white" style={{ background: DIFF_COLORS[g.kind] }}>{g.n}</span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 font-medium text-ink">{g.name}</span>
                          {g.swap ? <SwapLine swap={g.swap} /> : <span className="line-clamp-2 text-xs tabular-nums text-ink-2">{g.detail}</span>}
                          {g.along && <span className="line-clamp-2 text-xs text-ink-2">{t('compare.along', { items: g.along })}</span>}
                        </span>
                        {g.marks.length > 1 && <span className="shrink-0 text-xs font-medium tabular-nums text-subtext">×{g.marks.length}</span>}
                      </button>
                      {g.n === active && (
                        <button type="button" onClick={onClear} aria-label={t('compare.clearPick')} title={t('compare.clearPick')}
                          className="absolute right-3 top-1.5 rounded p-1 text-ink-2 hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand"><X aria-hidden className="h-4 w-4" /></button>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
            {!shown.length && groups.length > 0 && <p className="px-4 py-3 text-subtext">{t('compare.noneShown')}</p>}
          </div>
        </>
      )}
    </section>
  );
}

/** Old product → new product: picture, name and price of each, so the change reads at a glance. */
function SwapLine({ swap }: { swap: NonNullable<ListedGroup['swap']> }) {
  const side = (p: ProductSide, label: string) => (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-subtext">{label}</span>
      {p ? <Thumb path={p.thumbnail_url} className="h-14 w-14" /> : <span aria-hidden className="h-14 w-14 rounded-lg border border-dashed border-line" />}
      <span className="line-clamp-2 text-xs leading-snug text-ink-2">{p?.name ?? t('compare.noProduct')}</span>
      {p && <span className="text-xs font-medium tabular-nums text-ink">{formatVnd(p.unit_price)}</span>}
    </span>
  );
  return (
    <span className="mt-1.5 flex items-start gap-2">
      {side(swap.from, t('compare.before'))}
      <span aria-hidden className="mt-9 shrink-0 text-subtext">→</span>
      {side(swap.to, t('compare.after'))}
    </span>
  );
}

const select = 'h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-xs text-ink-2 focus-visible:outline-2 focus-visible:outline-brand';
