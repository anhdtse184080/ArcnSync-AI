import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { ErrorState, Skeleton } from '@/components/ui';
import { errorText, t } from '@/i18n';
import { changeMarks, changesCsv, shiftText, turnText } from './compareMarks';
import type { Change3D, ChangeMark } from './compareMarks';
import { designApi } from './designApi';
import type { DiffKind } from './logic';
import { DIFF_COLORS, versionLabel } from './logic';
import { Plan2D } from './Plan2D';
import type { Layers, Plan2DHandle, PlanMark, ViewBox } from './Plan2D';
import { mergeComparison } from './roomDrafts';
import type { ChangeLine } from './roomDrafts';
import type { DesignElement, DesignVersion, VersionComparison } from './types';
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
  /**
   * Draws the version on the right in 3D with the changes over it (the workspace passes its lazy 3D view). Given: the
   * change list has a 2D / 3D switch, and picking a row flies the camera to the item.
   */
  /** The view Compare opens on, when it has a 3D view. */
  initialMode?: '2d' | '3d';
  scene3d?: (p: { version: DesignVersion; floorId: string; changes: Change3D[]; sceneRef: RefObject<CompareScene | null> }) => ReactNode;
}

/** What Compare needs of the 3D view. */
export interface CompareScene { focusAt(x: number, y: number): void }

/** Label over an item in 3D: short enough to read from across the room. */
const clip = (s: string, n = 34) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const kindName = (k: DiffKind) => t(`compare.kind.${k}`);
/** What a mark says in the list, after the item's name. */
const markDetail = (m: ChangeMark) => {
  const bits: string[] = [];
  if (m.kind === 'added') bits.push(t('compare.kind.added'));
  if (m.kind === 'removed') bits.push(t('compare.kind.removed'));
  const shift = shiftText(m);
  if (shift) bits.push(shift);
  if (m.turn) bits.push(t('compare.turned', { deg: turnText(m) }));
  if (m.size) bits.push(t('compare.resized', { from: m.size.from.join(' × '), to: m.size.to.join(' × ') }));
  if (m.product) bits.push(t('compare.replaced', { from: m.product.from ?? '—', to: m.product.to ?? '—' }));
  if (!bits.length) bits.push(t('compare.kind.changed'));
  return bits.join(' · ');
};

/** 2D side-by-side compare; every change is numbered on both halves, with arrows for moves and arcs for turns, and listed. */
export function ComparePanel({ merge, role, names, fromId, toId, floorId, layers, view, onViewChange, planRef, topInset = 12, scene3d, initialMode = '2d' }: Props) {
  const [mode, setMode] = useState<'2d' | '3d'>(scene3d ? initialMode : '2d');
  const sceneRef = useRef<CompareScene | null>(null);
  const [fetchedPair, setPair] = useState<[DesignVersion, DesignVersion] | null>(null);
  const [fetchedDiff, setDiff] = useState<VersionComparison | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState<{ n: number; seq: number } | null>(null);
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
  // another pair of versions: the old numbers mean nothing
  useEffect(() => setActive(null), [fromId, toId, floorId]);

  const hl = useMemo(() => {
    const a: Record<string, DiffKind> = {}, b: Record<string, DiffKind> = {};
    if (!diff) return { a, b };
    // the left side is the same version, so the same item is tinted on both
    if (merging) for (const r of diff.overrides_changed) a[r.from.id] = 'changed';
    for (const e of diff.added) b[e.id] = 'added';
    for (const e of diff.removed) a[e.id] = 'removed';
    for (const m of diff.moved) { a[m.from.id] = 'moved'; b[m.to.id] = 'moved'; }
    for (const r of diff.replaced) { a[r.from.id] = 'replaced'; b[r.to.id] = 'replaced'; }
    for (const r of diff.overrides_changed) b[r.to.id] = 'changed';
    return { a, b };
  }, [diff, merging]);

  const floorOf = (v: DesignVersion) => v.floors.find((f) => f.id === floorId) ?? v.floors[0];
  const marks = useMemo(() => {
    if (!diff || !pair) return [];
    const f = floorOf(pair[1]) ?? floorOf(pair[0]);
    if (!f) return [];
    const on = (v: DesignVersion) => v.elements.filter((e) => e.floor_id === f.id);
    return changeMarks(diff, on(pair[0]), on(pair[1]), f.scene_json);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diff, pair?.[0], pair?.[1], floorId]);

  if (error) return <div className="p-6"><ErrorState message={error} onRetry={() => { setError(''); setAttempt((n) => n + 1); }} /></div>;
  if (!pair) return <Skeleton className="h-full w-full rounded-none" />;

  const activeMark = active ? marks.find((m) => m.n === active.n) ?? null : null;
  const color = (m: ChangeMark) => DIFF_COLORS[m.kind];
  // right: where things are now, arrows from where they were; left: badges where they were
  const right: PlanMark[] = marks.map((m) => ({
    n: m.n, color: color(m), at: m.at, from: m.from, active: m.n === active?.n,
    turn: m.turn ? { from: m.rotFrom, to: m.rotTo, r: m.radius } : null,
    // the shift always shows by its badge; the angle only on the picked change (the arc already shows the turn)
    label: [shiftText(m), m.n === active?.n ? turnText(m) : ''].filter(Boolean).join(' · ') || undefined,
  }));
  const left: PlanMark[] = marks.filter((m) => m.fromId).map((m) => ({ n: m.n, color: color(m), at: m.from ?? m.at, active: m.n === active?.n }));
  const byId = new Map(pair[0].elements.map((e) => [e.id, e]));
  const ghosts = marks.flatMap((m) => {
    const old = m.fromId ? byId.get(m.fromId) : undefined;
    if (!old) return [];
    if (m.kind === 'removed') return [{ id: `g${m.n}`, element: old, color: DIFF_COLORS.removed, cross: true }];
    return m.kind === 'moved' && (m.from || m.turn) ? [{ id: `g${m.n}`, element: old }] : [];
  });
  // zoom in to about 7 m around the item
  const elsB = new Map(pair[1].elements.map((e) => [e.id, e]));
  const heightOf = (e: DesignElement | undefined) => (e ? (e.product?.height_mm ?? e.height_mm) / 1000 : 0.8);
  const changes3d: Change3D[] = marks.map((m) => {
    const old = m.fromId ? byId.get(m.fromId) : undefined, now = m.toId ? elsB.get(m.toId) : undefined;
    const ghostOf = old && (m.kind === 'removed' || (m.kind === 'moved' && m.from))
      ? { x: old.position.x, y: old.position.y, rot: old.position.rotation_deg, w: old.width_mm / 1000, d: Math.max(old.depth_mm / 1000, 0.04), h: heightOf(old) }
      : null;
    const product = m.product ? `${clip(m.product.from ?? '—', 22)} → ${clip(m.product.to ?? '—', 22)}` : '';
    return {
      n: m.n, color: color(m), toId: m.toId, at: m.at, from: m.from, ghost: ghostOf, h: heightOf(now ?? old), active: m.n === active?.n,
      turn: m.turn ? { from: m.rotFrom, to: m.rotTo, r: m.radius } : null,
      label: [m.kind === 'removed' ? kindName('removed') : m.kind === 'added' ? kindName('added') : '', shiftText(m), turnText(m), product].filter(Boolean).join(' · '),
    };
  });
  const pick = (n: number) => {
    setActive((a) => ({ n, seq: (a?.seq ?? 0) + 1 }));
    const m = marks.find((k) => k.n === n);
    if (mode === '3d' && m) sceneRef.current?.focusAt(m.at.x, m.at.y);
  };
  const focus = activeMark && active ? { key: `${active.n}-${active.seq}`, x: activeMark.at.x, y: activeMark.at.y, width: 7 } : null;

  const dot = (kind: DiffKind) => <span key={kind} aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: DIFF_COLORS[kind] }} />;
  const legend = diff && (
    <div style={{ top: topInset + 28 }} className="absolute left-3 z-10 flex items-center gap-3 rounded-md bg-surface px-2 py-1 text-[11px] font-medium tabular-nums text-ink-2 shadow-card">
      <span className="inline-flex items-center gap-1">{dot('added')}{t('compare.kind.added')} {diff.added.length}</span>
      <span className="inline-flex items-center gap-1">{dot('removed')}{t('compare.kind.removed')} {diff.removed.length}</span>
      <span className="inline-flex items-center gap-1">{dot('moved')}{dot('replaced')}{dot('changed')}{t('compare.legendChanged')} {diff.moved.length + diff.replaced.length + diff.overrides_changed.length}</span>
    </div>
  );
  const half = (v: DesignVersion, h: Record<string, DiffKind>, planMarks: PlanMark[], isRight: boolean) => {
    const f = floorOf(v);
    const sel = merge?.selectedId ?? (activeMark ? (isRight ? activeMark.toId : activeMark.fromId) : null);
    return (
      <div className="relative min-h-0 min-w-0">
        <span style={{ top: topInset }} className="absolute left-3 z-10 rounded-md bg-surface px-2 py-0.5 text-xs font-semibold text-ink shadow-card">{names?.[v.id] ?? versionLabel(v.label, role)}</span>
        {isRight && legend}
        {f && <Plan2D ref={isRight ? planRef : undefined} floor={f} elements={v.elements.filter((e) => e.floor_id === f.id)} layers={layers} highlight={h} view={view} onViewChange={onViewChange}
          marks={planMarks} ghosts={isRight ? ghosts : undefined} focus={isRight ? focus : undefined}
          selectedId={sel} onSelect={merge ? (e) => { if (e && h[e.id]) merge.onPick(e.id); } : undefined} />}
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
          {scene3d({ version: pair[1], floorId: (floorOf(pair[1]) ?? pair[1].floors[0])?.id ?? floorId, changes: changes3d, sceneRef })}
        </div>
      ) : (
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-px">
          {half(pair[0], hl.a, left, false)}
          {half(pair[1], hl.b, right, true)}
        </div>
      )}
      {diff && (
        <ChangeList marks={marks} diff={diff} active={active?.n ?? null} topInset={topInset}
          fileName={`${names?.[pair[0].id] ?? pair[0].label} - ${names?.[pair[1].id] ?? pair[1].label}`}
          onPick={pick} mode={scene3d ? { value: mode, set: setMode } : null} />
      )}
    </div>
  );
}

/**
 * The numbered list of changes, a column right of the two plans: filter by kind and room, click a row to bring the item to the
 * middle of both plans, export as CSV. Walls and doors that changed have no item: they get a line at the top.
 */
function ChangeList({ marks, diff, active, topInset, fileName, onPick, mode }: {
  marks: ChangeMark[]; diff: VersionComparison; active: number | null; topInset: number; fileName: string; onPick: (n: number) => void;
  mode: { value: '2d' | '3d'; set: (m: '2d' | '3d') => void } | null;
}) {
  const modeSwitch = mode && (
    <div role="group" aria-label={t('compare.viewIn')} className="flex gap-1 px-3 pb-2">
      {(['2d', '3d'] as const).map((m) => (
        <button key={m} type="button" aria-pressed={mode.value === m} onClick={() => mode.set(m)}
          className={`flex-1 rounded-md border px-2 py-1 font-semibold ${mode.value === m ? 'border-ink bg-ink text-surface' : 'border-line text-ink-2 hover:bg-line/40'}`}>
          {m === '2d' ? t('compare.plan2d') : t('compare.view3d')}
        </button>
      ))}
    </div>
  );
  const [open, setOpen] = useState(true);
  const [kind, setKind] = useState<DiffKind | 'all'>('all');
  const [room, setRoom] = useState<string>('');
  const kinds = (['added', 'removed', 'moved', 'replaced', 'changed'] as DiffKind[]).filter((k) => marks.some((m) => m.kind === k));
  const rooms = [...new Set(marks.map((m) => m.room).filter((r): r is string => !!r))].sort();
  const shown = marks.filter((m) => (kind === 'all' || m.kind === kind) && (!room || m.room === room));
  const structural = [diff.walls_changed && t('compare.wallsChanged'), diff.openings_changed && t('compare.doorsChanged')].filter(Boolean) as string[];
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([changesCsv(shown, kindName)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/[\\/:*?"<>|]+/g, '-')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  if (!marks.length && !structural.length) {
    return <div style={{ paddingTop: topInset }} className="w-64 shrink-0 bg-surface text-xs text-ink-2">{modeSwitch}<p className="px-3">{t('compare.same')}</p></div>;
  }
  return (
    <section style={{ paddingTop: topInset }} aria-label={t('compare.whatChanged')}
      className={`flex h-full shrink-0 flex-col overflow-hidden bg-surface text-xs ${open ? 'w-64' : 'w-auto'}`}>
      {open && modeSwitch}
      <header className="flex items-center gap-2 border-y border-line px-3 py-2">
        <button type="button" className="flex-1 text-left font-semibold text-ink" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {t('compare.changes', { n: marks.length })} <span aria-hidden className="text-ink-3">{open ? '▾' : '▸'}</span>
        </button>
        {open && marks.length > 0 && <button type="button" className="rounded border border-line px-2 py-0.5 font-medium text-ink-2 hover:bg-line/40" onClick={exportCsv}>{t('compare.exportCsv')}</button>}
      </header>
      {open && (
        <>
          {(kinds.length > 1 || rooms.length > 1) && (
            <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2">
              {kinds.length > 1 && (['all', ...kinds] as const).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${kind === k ? 'border-ink bg-ink text-surface' : 'border-line text-ink-2'}`}>
                  {k !== 'all' && <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: DIFF_COLORS[k] }} />}
                  {k === 'all' ? t('compare.all') : kindName(k)} {k === 'all' ? marks.length : marks.filter((m) => m.kind === k).length}
                </button>
              ))}
              {rooms.length > 1 && (
                <select aria-label={t('compare.room')} value={room} onChange={(e) => setRoom(e.target.value)} className="ml-auto rounded border border-line bg-surface px-1 py-0.5 text-ink-2">
                  <option value="">{t('compare.allRooms')}</option>
                  {rooms.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              )}
            </div>
          )}
          <ol className="min-h-0 overflow-y-auto pb-16 pt-1">
            {structural.map((s) => <li key={s} className="px-3 py-1.5 font-medium text-ink-2">{s}</li>)}
            {shown.map((m) => (
              <li key={m.n}>
                <button type="button" onClick={() => onPick(m.n)} aria-current={m.n === active || undefined}
                  className={`flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-line/40 ${m.n === active ? 'bg-line/60' : ''}`}>
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: DIFF_COLORS[m.kind] }}>{m.n}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink">{m.name}{m.room && <span className="font-normal text-ink-3"> · {m.room}</span>}</span>
                    <span className="block text-ink-2 tabular-nums">{markDetail(m)}</span>
                  </span>
                </button>
              </li>
            ))}
            {!shown.length && marks.length > 0 && <li className="px-3 py-2 text-ink-3">{t('compare.noneShown')}</li>}
          </ol>
        </>
      )}
    </section>
  );
}
