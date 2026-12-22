import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent, Ref } from 'react';
import { t } from '@/i18n';
import type { DesignElement, Pt, VersionFloor } from './types';
import { DIFF_COLORS, MOVE_COLOR, isUnknownItem, isSlider } from './logic';
import { floorSlabs, polyBox, railingSegments, stairSteps, stairTreadLines, structurePoints } from './structure';
import type { DiffKind } from './logic';
import { spreadBadges } from './compareMarks';
import { clusterPins, fitInsideInsets, frame, MAX_ZOOM, STAGE_BG, wheelFactor, zoomLevel, zoomViewAt } from './view';
import type { Insets, PinGroup, ViewBox } from './view';
import { CHIP, chipWidth } from './roomDesigners';

export type { ViewBox };
/** Zoom buttons and shortcuts. k < 1 zooms in. */
export interface Plan2DHandle { zoomBy(k: number): void }
/** shiftKey: 3D only, adds the item to the AI combo picks instead of selecting it. */
export interface ClickPoint { clientX: number; clientY: number; shiftKey?: boolean }

export interface Layers { interior: boolean; furniture: boolean; wallItems: boolean; lights: boolean }
/** num = null: ghim tạm của comment đang viết */
export interface Pin { id: string; num: number | null; x: number; y: number; resolved: boolean; active: boolean }

interface Props {
  floor: VersionFloor;
  elements: DesignElement[];
  layers: Layers;
  selectedId?: string | null;
  /** What an item is called for this viewer ("Armchair", or the product): shown on hover and as a tag over the selected item. */
  nameOf?: (e: DesignElement) => string;
  /** at = pointer position in the viewport, for anchoring a popover where the user clicked. */
  onSelect?: (e: DesignElement | null, at?: ClickPoint) => void;
  pins?: Pin[];
  onPinClick?: (id: string) => void;
  onEmptyClick?: (p: { x: number; y: number }, at: ClickPoint) => void;
  /** màu Compare theo id món */
  highlight?: Record<string, DiffKind>;
  /** Toạ độ (mét, DXF) cần đưa vào giữa khung; key đổi thì khung cuộn tới. */
  focus?: { key: string; x: number; y: number; width?: number; ax?: number } | null;
  /** Outline of the selected room (DXF metres), tinted on the plan. */
  room?: Pt[] | null;
  /** Outlines of rooms the viewer cannot edit, faded over their items. */
  dimmed?: Pt[][];
  /** Old places of moved (or removed) items: dashed, faded, not clickable. color: the outline, moved orange by default. */
  ghosts?: { id: string; element: DesignElement; color?: string; cross?: boolean }[];
  /** Compare: numbered badges, arrows from the old place, arcs for turns. */
  marks?: PlanMark[];
  /** Controlled view: pass both to drive zoom/pan from outside (reset, room zoom, synced compare). */
  view?: ViewBox | null;
  onViewChange?: (v: ViewBox | null) => void;
  /**
   * Screen space the workspace's floating tools take (px). Fit then places the plan inside what is left, so no wall
   * ends up under the toolbar, a banner or the zoom cluster. Left out: the old fit with a margin around the plan.
   */
  fitInsets?: Insets;
  /** false = static picture (thumbnails): no zoom, pan, clicks or pins. */
  interactive?: boolean;
  /** "Show designers": a chip under each room's name (avatar letters + given name), only for rooms it fits in. */
  roomChips?: RoomChip[];
  /** Rooms of the designer picked in the legend, tinted in that designer's colour. */
  highlightRooms?: { key: string; boundary: Pt[]; fill: string }[];
  ref?: Ref<Plan2DHandle>;
}

/**
 * A numbered change drawn over the plan (Compare). Positions in DXF metres. from: the old place, drawn as an arrow to at.
 * turn: an arc around the item from its old facing to the new one (degrees, r in metres). label: short text by the badge.
 */
export interface PlanMark { n: number; color: string; at: { x: number; y: number }; from?: { x: number; y: number } | null; turn?: { from: number; to: number; r: number } | null; label?: string; active?: boolean; /** Another change is picked: its badge steps back. */ dim?: boolean }

/** One room's designer chip; label = the room's label point (DXF metres), fill = avatarFill of the designer. */
export interface RoomChip { key: string; label: Pt; initials: string; short: string; fill: string; name: string }

/** Screen pixels of one Compare mark unit: a badge is 1.25 of it in radius. */
const MARK_PX = 7;

const PAPER = '#ffffff';
const INK = '#2b3445';
/** Screen pixels per pin unit: a pin's radius is 1.6 units, about 12 px. */
const PIN_PX = 7.5;
/** Slabs outside the walls (balconies): a light floor tone, so they read as floor and not as the stage. */
const SLAB_FILL = '#efe9dd';
/** Sunken floor (a step inside the front door): darker than the paper, with how far down it is in mm. */
const SUNKEN_FILL = '#e3ddd0';
const STAIR_LINE = '#6b7280';
/** Half the gap between a railing's two thin lines, metres. */
const RAIL_HALF = 0.025;

/** A railing piece as two thin parallel lines, RAIL_HALF either side of it. */
const railLines = ([a, b]: [Pt, Pt]): [Pt, Pt][] => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const nx = (-(b[1] - a[1]) / len) * RAIL_HALF, ny = ((b[0] - a[0]) / len) * RAIL_HALF;
  return [[[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny]], [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny]]];
};
/** Selection and pins: --pri of globals.css. */
const PRI = '#5B6B3A';

const LAYER_OF: Record<DesignElement['element_type'], keyof Layers> = {
  FURNITURE: 'furniture', APPLIANCE: 'furniture', FINISH_MATERIAL: 'furniture', OTHER: 'furniture', DECOR: 'wallItems', LIGHTING: 'lights',
};
const ring = (l: Pt[]) => `M${l.map(([x, y]) => `${x},${-y}`).join('L')}Z`;
const deg = (r: number) => (-r * 180) / Math.PI;

/** Arrowhead with its tip at (tx, ty) pointing along (ux, uy), a unit vector in the SVG frame. */
const head = (tx: number, ty: number, ux: number, uy: number, size: number) =>
  `M${tx},${ty}L${tx - ux * size - uy * size * 0.55},${ty - uy * size + ux * size * 0.55}L${tx - ux * size + uy * size * 0.55},${ty - uy * size - ux * size * 0.55}Z`;
/** The front of an item turned by deg (front = -Y of the block), r from (x, y), in the SVG frame (y down). */
const facing = (x: number, y: number, deg: number, r: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [x + Math.sin(a) * r, y + Math.cos(a) * r];
};

/** Compare mark, under the badges: an arrow from the old place, or the arc of a turn. */
function markArrow(m: PlanMark, unit: number) {
  const x = m.at.x, y = -m.at.y, sw = m.active ? 3 : 2.25;
  const parts = [];
  if (m.from) {
    const fx = m.from.x, fy = -m.from.y, len = Math.hypot(x - fx, y - fy);
    if (len > unit * 2) {
      // a long one is bowed to one side of its own direction, so two items that swapped places get two arrows and not one line
      const ux = (x - fx) / len, uy = (y - fy) / len, bow = Math.min(0.45, Math.max(0, len - 1) * 0.16);
      const cx = (fx + x) / 2 + uy * bow * 2, cy = (fy + y) / 2 - ux * bow * 2;
      const el = Math.hypot(x - cx, y - cy), ex = (x - cx) / el, ey = (y - cy) / el, gap = Math.min(unit * 1.5, len * 0.3), size = Math.min(unit * 1.5, len * 0.4);
      const tx = x - ex * gap, ty = y - ey * gap;
      const d = `M${fx},${fy}Q${cx},${cy} ${tx - ex * size * 0.8},${ty - ey * size * 0.8}`;
      parts.push(
        // a white edge keeps it readable over furniture and walls
        <path key="w" d={d} fill="none" stroke="#fff" strokeWidth={sw + 3} vectorEffect="non-scaling-stroke" />,
        <path key="l" d={d} fill="none" stroke={MOVE_COLOR} strokeWidth={sw} vectorEffect="non-scaling-stroke" />,
        <circle key="o" cx={fx} cy={fy} r={unit * 0.45} fill={MOVE_COLOR} stroke="#fff" strokeWidth={unit * 0.15} />,
        <path key="h" d={head(tx, ty, ex, ey, size)} fill={MOVE_COLOR} stroke="#fff" strokeWidth={unit * 0.15} />,
      );
    }
  }
  if (m.turn) {
    const d = ((m.turn.to - m.turn.from) % 360 + 540) % 360 - 180;
    if (Math.abs(d) >= 0.5) {
      const r = m.turn.r + unit * 1.2;
      const [sx, sy] = facing(x, y, m.turn.from, r), [ex, ey] = facing(x, y, m.turn.from + d, r);
      const [px, py] = facing(x, y, m.turn.from + d - Math.sign(d) * Math.min(10, Math.abs(d) / 2), r), len = Math.hypot(ex - px, ey - py) || 1;
      // counter-clockwise on the plan looks counter-clockwise on screen too: SVG's sweep 0
      parts.push(
        <path key="a" d={`M${sx},${sy}A${r},${r} 0 0 ${d > 0 ? 0 : 1} ${ex},${ey}`} fill="none" stroke={MOVE_COLOR} strokeWidth={sw} vectorEffect="non-scaling-stroke" />,
        <circle key="s" cx={sx} cy={sy} r={unit * 0.35} fill={MOVE_COLOR} />,
        <path key="e" d={head(ex, ey, (ex - px) / len, (ey - py) / len, unit * 1.2)} fill={MOVE_COLOR} />,
      );
    }
  }
  return parts.length ? <g key={`a${m.n}-${m.at.x},${m.at.y}`} opacity={m.dim ? 0.2 : 1}>{parts}</g> : null;
}

/** Compare mark: the numbered badge on the item and its short label. */
function markBadge(m: PlanMark, unit: number, at: { x: number; y: number }, i: number) {
  const x = at.x, y = -at.y, r = unit * (m.active ? 1.6 : 1.25);
  return (
    <g key={`b${m.n}-${i}`} data-change-mark={m.n} opacity={m.dim ? 0.35 : 1}>
      {m.active && <circle cx={x} cy={y} r={r * 1.7} fill="none" stroke={m.color} strokeWidth={2} opacity={0.45} vectorEffect="non-scaling-stroke" />}
      <circle cx={x} cy={y} r={r} fill={m.color} stroke="#fff" strokeWidth={unit * 0.25} />
      <text x={x} y={y} fontSize={r * 1.15} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700}>{m.n}</text>
      {m.label && (
        <text x={x + r * 1.4} y={y - r * 0.9} fontSize={unit * 1.7} fill={m.color} fontWeight={700} stroke="#fff" strokeWidth={unit * 0.45} paintOrder="stroke">{m.label}</text>
      )}
    </g>
  );
}

/** Seats and beds: the side the back (headboard) is on, drawn heavier, so the plan shows which way they face. */
const HAS_BACK = /CHAIR|SOFA|BED|BENCH/;

export function Plan2D({ floor, elements, layers, selectedId, nameOf, onSelect, pins = [], onPinClick, onEmptyClick, highlight, focus, room, dimmed, ghosts, marks, view: viewProp, onViewChange, interactive = true, fitInsets, roomChips, highlightRooms, ref }: Props) {
  const s = floor.scene_json;
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  /**
   * What Fit frames: the building (walls, slabs, stairs). Items count only when there is no building, so one block left
   * far from the walls (at the DXF origin, say) can no longer shrink the whole plan.
   */
  const content = useMemo(() => {
    const building = [...s.walls.flatMap((w) => w.outer), ...s.wall_segments.flat(), ...structurePoints(s)];
    const pts = building.length ? building : elements.map((e) => [e.position.x, e.position.y] as Pt);
    return frame(pts, fitInsets ? 0 : 0.6);
  }, [s, elements, fitInsets]);
  /** The drawing's size on screen, for fitting inside the insets and for the size of Compare marks. */
  const needsSize = !!fitInsets || !!marks;
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !needsSize) return;
    const ro = new ResizeObserver(([e]) => {
      const { width: w, height: h } = e.contentRect;
      setSize((o) => (o && Math.abs(o.w - w) < 1 && Math.abs(o.h - h) < 1 ? o : { w, h }));
    });
    ro.observe(svg);
    return () => ro.disconnect();
  }, [needsSize]);
  // a new fit follows the insets by itself while the view is "fit" (null); a view the user panned or zoomed stays put
  const fit = useMemo(() => (fitInsets && size ? fitInsideInsets(content, size, fitInsets) : content), [content, size, fitInsets]);
  const slabs = useMemo(() => floorSlabs(s), [s]);
  const rails = useMemo(() => (s.railings ?? []).flatMap((r) => railingSegments(r).flatMap(railLines)), [s]);
  const stairs = useMemo(() => (s.stairs ?? []).map((poly) => ({ poly, treads: stairTreadLines(stairSteps(poly)) })), [s]);
  const [inner, setInner] = useState<ViewBox | null>(null);
  const controlled = onViewChange !== undefined;
  const view = controlled ? viewProp ?? null : inner;
  const vb = view ?? fit;
  const setView = (v: ViewBox | null) => (controlled ? onViewChange!(v) : setInner(v));
  const vbRef = useRef(vb);
  const fitRef = useRef(fit);
  const setViewRef = useRef(setView);
  useEffect(() => { vbRef.current = vb; fitRef.current = fit; setViewRef.current = setView; });

  useImperativeHandle(ref, () => ({
    zoomBy(k) {
      const v = vbRef.current;
      const next = zoomViewAt(v, fitRef.current, k, { x: v.x + v.w / 2, y: v.y + v.h / 2 });
      vbRef.current = next;
      setViewRef.current(next);
    },
  }), []);

  // Native listener: React's onWheel is passive, so it could not stop a touchpad pinch from zooming the whole page.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !interactive) return;
    let frameId = 0, factor = 1, cx = 0, cy = 0;
    const flush = () => {
      frameId = 0;
      // viewBox default is xMidYMid meet: the drawing may be letterboxed inside the element
      const v = vbRef.current, r = svg.getBoundingClientRect();
      const sc = Math.min(r.width / v.w, r.height / v.h);
      const anchor = { x: v.x + (cx - r.left - (r.width - v.w * sc) / 2) / sc, y: v.y + (cy - r.top - (r.height - v.h * sc) / 2) / sc };
      const next = zoomViewAt(v, fitRef.current, factor, anchor);
      factor = 1;
      vbRef.current = next;
      setViewRef.current(next);
    };
    const onWheel = (e: globalThis.WheelEvent) => {
      e.preventDefault();
      factor *= wheelFactor(e);
      cx = e.clientX; cy = e.clientY;
      if (!frameId) frameId = requestAnimationFrame(flush);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => { svg.removeEventListener('wheel', onWheel); cancelAnimationFrame(frameId); };
  }, [interactive]);

  // Bấm thẻ comment: đưa ghim vào giữa khung (giữ mức zoom hiện tại)
  const focusKey = focus?.key ?? null;
  useEffect(() => {
    if (!focus) return;
    const cur = vbRef.current;
    // width: zoom so the view spans that many metres (never zooming out); ax: where across the view the point lands
    const w = focus.width ? Math.min(cur.w, focus.width) : cur.w, h = (cur.h * w) / cur.w;
    setView({ x: focus.x - w * (focus.ax ?? 0.5), y: -focus.y - h / 2, w, h });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  const toPlan = (cx: number, cy: number) => {
    const p = new DOMPoint(cx, cy).matrixTransform(svgRef.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const onDown = (e: PointerEvent) => { drag.current = { x: e.clientX, y: e.clientY, moved: false }; };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !(e.buttons & 1)) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const v = vbRef.current;
    const r = svgRef.current!.getBoundingClientRect();
    const scale = 1 / Math.min(r.width / v.w, r.height / v.h);
    const next = { ...v, x: v.x - dx * scale, y: v.y - dy * scale };
    vbRef.current = next;
    setView(next);
    d.x = e.clientX; d.y = e.clientY;
  };
  const wasDrag = () => drag.current?.moved;
  const onBgClick = (e: MouseEvent) => {
    if (wasDrag()) return;
    const p = toPlan(e.clientX, e.clientY);
    if (onEmptyClick) onEmptyClick({ x: p.x, y: -p.y }, { clientX: e.clientX, clientY: e.clientY });
    else onSelect?.(null);
  };

  const shown = elements.filter((e) => layers[LAYER_OF[e.element_type]]);
  const unit = vb.w / 100;
  /** Compare marks keep one size on screen (a number is about 18 px across), so they do not cover the furniture; zoomed in they grow a little. */
  const markUnit = Math.max(size ? MARK_PX / Math.min(size.w / vb.w, size.h / vb.h) : unit * 0.6, 0.05);
  /** Comment pins and the item tag: one size on screen for every viewer and zoom (a pin is about 24 px across), not a share of the view. */
  const pinUnit = size ? PIN_PX / Math.min(size.w / vb.w, size.h / vb.h) : unit;
  const badgeAt = marks ? spreadBadges(marks.map((m) => m.at), markUnit * 2.7) : [];
  const maskFill = s.walls.length ? PAPER : STAGE_BG;

  /** Grouped pins: zoom in until they separate; pins on the exact same spot open the first one. */
  const openCluster = (g: PinGroup<Pin>) => {
    const spread = g.pins.some((p) => Math.hypot(p.x - g.x, p.y - g.y) > 1e-3);
    if (!spread || zoomLevel(vb, fit) >= MAX_ZOOM) { onPinClick?.(g.pins[0].id); return; }
    const next = zoomViewAt(vb, fit, 0.5, { x: g.x, y: -g.y });
    setView({ ...next, x: g.x - next.w / 2, y: -g.y - next.h / 2 });
  };

  const pin = (p: Pin) => (
    p.num === null ? (
      <g key={p.id} transform={`translate(${p.x} ${-p.y})`} className="pointer-events-none">
        <circle r={pinUnit * 1.6} fill={PRI} fillOpacity={0.15} stroke={PRI} strokeWidth={pinUnit * 0.25} strokeDasharray={`${pinUnit * 0.6} ${pinUnit * 0.4}`} />
        <circle r={pinUnit * 0.45} fill={PRI} />
      </g>
    ) : (
      <g key={p.id} transform={`translate(${p.x} ${-p.y})`} className="cursor-pointer"
        onClick={(ev) => { ev.stopPropagation(); onPinClick?.(p.id); }}>
        {p.active && <circle r={pinUnit * 2.6} fill="none" stroke={PRI} strokeWidth={pinUnit * 0.35} opacity={0.5} />}
        <circle r={pinUnit * (p.active ? 2 : 1.6)} fill={p.resolved ? '#16a34a' : p.active ? PRI : '#e11d48'} stroke="#fff" strokeWidth={pinUnit * 0.3} />
        <text fontSize={pinUnit * (p.active ? 2.2 : 1.8)} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700}>{p.num}</text>
      </g>
    )
  );

  const item = (e: DesignElement) => {
    const w = e.width_mm / 1000, d = e.depth_mm / 1000;
    const hl = highlight?.[e.id];
    const sel = e.id === selectedId;
    const off = e.overrides?.on === false || hl === 'removed';
    const unknown = isUnknownItem(e);
    const stroke = sel ? PRI : hl ? DIFF_COLORS[hl] : unknown ? '#94a3b8' : '#6b7280';
    const fill = sel ? `${PRI}22` : hl ? `${DIFF_COLORS[hl]}33` : unknown ? '#e2e8f0' : e.element_type === 'FURNITURE' ? '#efe7d8' : '#ffffff';
    const common = { stroke, fill, vectorEffect: 'non-scaling-stroke' as const, strokeWidth: sel ? 2.5 : hl ? 2 : 1 };
    return (
      <g key={e.id} transform={`translate(${e.position.x} ${-e.position.y}) rotate(${-e.position.rotation_deg})`}
        className="cursor-pointer" opacity={off ? 0.45 : 1}
        onClick={(ev) => { ev.stopPropagation(); if (!wasDrag()) onSelect?.(e, { clientX: ev.clientX, clientY: ev.clientY }); }}>
        {nameOf && <title>{nameOf(e)}</title>}
        {e.element_type === 'LIGHTING' ? (
          <>
            <circle r={Math.max(w, 0.18) / 2} {...common} />
            <path d={`M${-w / 2.8},${-w / 2.8}L${w / 2.8},${w / 2.8}M${-w / 2.8},${w / 2.8}L${w / 2.8},${-w / 2.8}`} {...common} />
          </>
        ) : (
          <rect x={-w / 2} y={-d / 2} width={w} height={Math.max(d, 0.04)} rx={Math.min(w, d) * 0.06} {...common} />
        )}
        {e.element_type !== 'LIGHTING' && HAS_BACK.test(e.category?.code ?? e.block_name) && d > 0.2 && (
          // the block's back is its +Y side (SVG -y): what the 3D model's back is turned to
          <line x1={-w / 2 + w * 0.08} y1={-d / 2 + Math.min(d * 0.12, 0.08)} x2={w / 2 - w * 0.08} y2={-d / 2 + Math.min(d * 0.12, 0.08)}
            stroke={stroke} strokeWidth={3} strokeLinecap="round" vectorEffect="non-scaling-stroke" className="pointer-events-none" />
        )}
        {hl === 'removed' && <path d={`M${-w / 2},${-d / 2}L${w / 2},${d / 2}M${-w / 2},${d / 2}L${w / 2},${-d / 2}`} stroke={stroke} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      </g>
    );
  };

  return (
    <div className={`relative h-full w-full select-none overflow-hidden ${interactive ? '' : 'pointer-events-none'}`} style={{ background: STAGE_BG }}>
      <svg ref={svgRef} className="h-full w-full touch-none overscroll-contain" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        {...(interactive ? { onPointerDown: onDown, onPointerMove: onMove, onClick: onBgClick } : { 'aria-hidden': true })}>
        {/* slabs (balconies) under everything; then paper under the floor so the drawing stands out from the warm grey stage */}
        {slabs.map((p, i) => <path key={`slab${i}`} fill={SLAB_FILL} d={ring(p)} className="pointer-events-none" />)}
        {s.walls.map((w, i) => <path key={`p${i}`} fill={PAPER} d={ring(w.outer)} />)}
        {(s.sunken ?? []).map((p, i) => {
          const b = polyBox(p.outline);
          return (
            <g key={`sunken${i}`} className="pointer-events-none">
              <path d={ring(p.outline)} fill={SUNKEN_FILL} stroke={STAIR_LINE} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
              <text x={(b.minX + b.maxX) / 2} y={-b.minY - 0.12} textAnchor="middle" fontSize={0.14} fill="#64748b">−{Math.round(p.depth * 1000)}</text>
            </g>
          );
        })}
        {room && <path d={ring(room)} fill={PRI} fillOpacity={0.08} stroke={PRI} strokeWidth={2} vectorEffect="non-scaling-stroke" className="pointer-events-none" />}
        {highlightRooms?.map((h) => (
          <path key={`hl-${h.key}`} d={ring(h.boundary)} style={{ fill: h.fill, stroke: h.fill }} fillOpacity={0.1} strokeWidth={2} strokeDasharray="6 3" vectorEffect="non-scaling-stroke" className="pointer-events-none" />
        ))}
        {s.walls.map((w, i) => (
          <path key={i} fillRule="evenodd" fill={INK} d={ring(w.outer) + w.holes.map(ring).join('')} />
        ))}
        {s.wall_segments.map(([[x1, y1], [x2, y2]], i) => (
          <line key={i} x1={x1} y1={-y1} x2={x2} y2={-y2} stroke={INK} strokeWidth={s.wall_thickness} />
        ))}
        {s.openings.map((o) => (
          <g key={`${o.handle ?? o.code}-${o.x}-${o.y}`} transform={`translate(${o.x} ${-o.y}) rotate(${deg(o.rotation)})`}>
            <rect y={-s.wall_thickness / 2 - 0.01} width={o.width} height={s.wall_thickness + 0.02} fill={maskFill} />
            {isSlider(o)
              // two glass panels, each on its own track, overlapping in the middle
              ? <path d={[[0, -1], [o.width * 0.48, 1]].map(([x, side]) => `M${x},${side * 0.01}h${o.width * 0.52}v${side * 0.04}h${-o.width * 0.52}Z`).join('')} fill="none" stroke="#0ea5e9" vectorEffect="non-scaling-stroke" />
              : o.type === 'door'
              ? <path d={`M0,0L0,${-o.width}A${o.width},${o.width} 0 0 1 ${o.width},0`} fill="none" stroke="#94a3b8" vectorEffect="non-scaling-stroke" />
              : <path d={`M0,${-s.wall_thickness / 4}H${o.width}M0,${s.wall_thickness / 4}H${o.width}`} stroke="#0ea5e9" vectorEffect="non-scaling-stroke" />}
          </g>
        ))}
        {stairs.map(({ poly, treads }, i) => (
          <g key={`stair${i}`} className="pointer-events-none" stroke={STAIR_LINE} fill="none">
            <path d={ring(poly)} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
            {treads.map(([[x1, y1], [x2, y2]], j) => <line key={j} x1={x1} y1={-y1} x2={x2} y2={-y2} strokeWidth={0.75} vectorEffect="non-scaling-stroke" />)}
          </g>
        ))}
        {rails.length > 0 && (
          <g className="pointer-events-none" stroke={INK}>
            {rails.map(([[x1, y1], [x2, y2]], i) => <line key={i} x1={x1} y1={-y1} x2={x2} y2={-y2} strokeWidth={0.75} vectorEffect="non-scaling-stroke" />)}
          </g>
        )}
        {ghosts?.filter((g) => g.element.floor_id === floor.id).map(({ id, element: e, color = DIFF_COLORS.moved, cross }) => {
          const w = e.width_mm / 1000, d = Math.max(e.depth_mm / 1000, 0.04);
          return (
            <g key={id} transform={`translate(${e.position.x} ${-e.position.y}) rotate(${-e.position.rotation_deg})`} className="pointer-events-none" opacity={0.6}>
              <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={color} fillOpacity={0.06} stroke={color} strokeDasharray="4 3" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              {cross && <path d={`M${-w / 2},${-d / 2}L${w / 2},${d / 2}M${-w / 2},${d / 2}L${w / 2},${-d / 2}`} stroke={color} strokeDasharray="4 3" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />}
            </g>
          );
        })}
        {/* draw order: items, then the selected or highlighted one, then lights on top (a pendant over a table stays visible and clickable) */}
        {shown.map((e, i) => ({ e, i, rank: (e.element_type === 'LIGHTING' ? 2 : 0) + (e.id === selectedId || highlight?.[e.id] ? 1 : 0) })).sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ e }) => item(e))}
        {marks && <g className="pointer-events-none">{marks.map((m) => markArrow(m, markUnit))}{marks.map((m, i) => markBadge(m, markUnit, badgeAt[i], i))}</g>}
        {dimmed?.map((b, i) => <path key={`dim${i}`} d={ring(b)} fill={STAGE_BG} fillOpacity={0.62} className="pointer-events-none" />)}
        {interactive && s.rooms.map((r) => (
          <text key={`${r.name}-${r.label[0]}-${r.label[1]}`} x={r.label[0]} y={-r.label[1]} textAnchor="middle" className="pointer-events-none"
            fontSize={0.2} fill="#64748b" fontWeight={600} stroke={PAPER} strokeWidth={0.05} paintOrder="stroke">
            {r.name}
          </text>
        ))}
        {interactive && roomChips?.map((c) => {
          const w = chipWidth(c.short), h = CHIP.height, cy = h / 2;
          return (
            // just under the room's name; decorative here, the tree and the legend name the designer for screen readers
            <g key={`chip-${c.key}`} transform={`translate(${c.label[0] - w / 2} ${-c.label[1] + 0.08})`} className="pointer-events-none" aria-hidden data-room-chip={c.name}>
              <rect width={w} height={h} rx={h / 2} fill={PAPER} stroke="#cbd5e1" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              <circle cx={CHIP.pad + CHIP.circle / 2} cy={cy} r={CHIP.circle / 2} style={{ fill: c.fill }} />
              <text x={CHIP.pad + CHIP.circle / 2} y={cy} fontSize={CHIP.circle * 0.42} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700}>{c.initials}</text>
              <text x={CHIP.pad + CHIP.circle + CHIP.gap} y={cy} fontSize={CHIP.font} dominantBaseline="central" fill={INK} fontWeight={600}>{c.short}</text>
            </g>
          );
        })}
        {interactive && clusterPins(pins, pinUnit * 3).map((g) => (g.pins.length === 1 ? pin(g.pins[0]) : (
          // dark dot, so a count is not read as a pin number
          <g key={g.pins[0].id} transform={`translate(${g.x} ${-g.y})`} className="cursor-pointer" data-pin-cluster={g.pins.length}
            onClick={(ev) => { ev.stopPropagation(); openCluster(g); }}>
            <title>{t('ws.pinCluster', { n: g.pins.length })}</title>
            <circle r={pinUnit * 1.9} fill={INK} stroke="#fff" strokeWidth={pinUnit * 0.3} />
            <text fontSize={pinUnit * 1.9} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700}>{g.pins.length}</text>
          </g>
        )))}
        {interactive && nameOf && (() => {
          const e = shown.find((x) => x.id === selectedId);
          if (!e) return null;
          // above the item whatever its rotation: half its diagonal, then a small gap; same size on screen at any zoom
          const full = nameOf(e), label = full.length > 42 ? `${full.slice(0, 41)}…` : full;
          const font = pinUnit * 1.45, h = font * 1.7, w = label.length * font * 0.56 + font * 1.4;
          const reach = Math.hypot(e.width_mm, e.depth_mm) / 2000;
          // kept inside the drawing: an item at the edge gets its tag shifted in, under it when there is no room above
          const cx = Math.min(Math.max(e.position.x, vb.x + w / 2), vb.x + vb.w - w / 2);
          let cy = -e.position.y - reach - pinUnit * 0.8 - h / 2;
          if (cy - h / 2 < vb.y) cy = -e.position.y + reach + pinUnit * 0.8 + h / 2;
          return (
            <g transform={`translate(${cx} ${cy})`} className="pointer-events-none" data-item-tag>
              <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} fill={INK} fillOpacity={0.88} />
              <text fontSize={font} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={600}>{label}</text>
            </g>
          );
        })()}
      </svg>
    </div>
  );
}
