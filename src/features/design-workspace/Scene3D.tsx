import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Ref } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { door, entryFloor, floorOf, furnitureLeds, skirting, trimMaterial, wallMaterial, windowUnit } from './interiorFinish';
import type { StyleLook } from './styleLook';
import { getRoomBoundary, pointInLoop } from './rooms';
import { changeMarks3d, disposeMarks3d } from './compare3d';
import type { Change3D, ItemBox } from './compareMarks';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ApiError, fetchBlobUrl } from '@/services/authService';
import { t } from '@/i18n';
import { designApi } from './designApi';
import { drawnSize, isSlider, fitLightModel, isApiModelPath, mountOverride, mountY } from './logic';
import { floorSlabs, holesIn, pickLamps, polyBox, railingSegments, STAIR_STEPS, stairFlights, stairOpenings, stairSteps } from './structure';
import type { Box2D } from './structure';
import { cutPits, inPoly, sunkenPit } from './sunken';
import { ceilingHeight, MAX_ZOOM, MIN_ZOOM, STAGE_BG, wheelFactor } from './view';
import { insetPoly, LAMP_LAYER, createPost, LOOK, pixelRatioFor } from './renderQuality';
import type { Post, RenderQuality } from './renderQuality';
import type { ClickPoint } from './Plan2D';
import type { DesignElement, Opening, Pt, VersionFloor } from './types';

export type NavMode = 'orbit' | 'pan';

/** Commands for the floating canvas toolbar and the "⋯" menu. */
export interface Scene3DHandle {
  resetView(): void;
  /** Zoom buttons and shortcuts. k < 1 moves closer. */
  zoomBy(k: number): void;
  /** Moves the camera close to a point of the plan (DXF metres). */
  focusAt(x: number, y: number): void;
  /** Frames an item (and its old place) from the side that shows it best. room: the middle of its room, the side its front faces. */
  focusItem(boxes: ItemBox[], room?: Pt): void;
  /** Download .glb / save .png: only the project's designer (can('exportFiles')); the caller decides. */
  exportGlb(): void;
  savePng(): void;
}

interface Props {
  floors: VersionFloor[];
  elements: DesignElement[];
  /** One floor at a time. */
  floorId: string;
  selectedId: string | null;
  /** Items outlined in amber: an AI option's line under the pointer, items picked with Shift+click. */
  highlightIds?: readonly string[];
  /** Compare: numbered changes drawn on this floor (old places, arrows, arcs; an outline and a label on the picked one). */
  changes?: Change3D[];
  onPick: (e: DesignElement | null, at: ClickPoint) => void;
  fileName: string;
  navMode: NavMode;
  /** Evening view: dim daylight, every light fixture glows. */
  lights: boolean;
  /** Draw the ceiling and stand inside the home at eye level. */
  ceiling: boolean;
  /** High: ambient occlusion, bloom, night lamp shadows. Low: plain render at pixel ratio 1. */
  quality?: RenderQuality;
  /** The project's style: sets walls, doors and skirting as a backdrop only (they are not products). */
  look?: StyleLook;
  /** Overview of the whole floor: dark stage, angled view from above, soft shadow under the building. */
  overview?: boolean;
  /** Selected room: camera moves to it and its floor is tinted. key changes → move again. */
  room?: { key: string; center: Pt; boundary: Pt[] | null } | null;
  /** Outlines of rooms the viewer cannot edit: their floors are greyed out. */
  dimmed?: Pt[][];
  /** Whole house: every floor stacked by floor_height_mm. Room tint, dimmed rooms and ceiling stay on `floorId`. */
  allFloors?: boolean;
  /** Whole house only: floors above this level are not drawn, to look into the one below. null = all. */
  cutAbove?: number | null;
  onExportError?: () => void;
  ref?: Ref<Scene3DHandle>;
}

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  content: THREE.Group;
  /** Outside `content`: never picked, framed or exported. */
  ceiling: THREE.Group;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  post: Post;
  quality: RenderQuality;
  /** "Overview": dark stage, the whole floor seen from above at an angle, a soft shadow under it. */
  overview: boolean;
  /** The soft shadow under the building in the overview. Outside `content`. */
  blob: THREE.Mesh;
  helper: THREE.BoxHelper | null;
  marks: THREE.BoxHelper[];
  /** Compare outlines, one per changed item, in the change colour. */
  changeBoxes: THREE.BoxHelper[];
  /** Compare: the numbers, arrows and old places of changeMarks3d. */
  compareMarks: THREE.Object3D | null;
  roomMark: THREE.Mesh | null;
  models: Map<string, Promise<GLTF>>;
}

/** Palette of globals.css: --pri tints the selected room and boxes the picked item, --t2 greys out rooms the viewer can't edit. */
const ROOM_TINT = '#5B6B3A';
const DIM_TINT = '#655B47';
const PICK_BOX = 0x5b6b3a;
const MARK_BOX = 0xd97706;
const own = (m: THREE.Object3D) => { m.userData.own = true; return m; };
const box = (w: number, h: number, d: number, color: string | THREE.Color, opts: THREE.MeshStandardMaterialParameters = {}) =>
  own(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, ...opts })));

/** Top of a cut wall, darker like the poché of a section drawing: reads the wall thickness and the corners at a glance. */
const WALL_CAP = '#5a5d62';
/** Slab edge between storeys and under the ground floor. */
const SLAB_EDGE = '#a49d92';
/** Floor slab: the style's floor on top, plain edge on the sides (BoxGeometry face order: +x, -x, +y, -y, +z, -z). */
/** Top in the floor of the project's style, slab-edge sides. w, d: the metres the material's UVs 0..1 cover. */
function slabMaterials(w: number, d: number, look: StyleLook = 'default') {
  const f = floorOf(look), map = f.map.clone();
  map.repeat.set(w / f.size, d / f.size);
  map.needsUpdate = true;
  return { edge: new THREE.MeshStandardMaterial({ color: SLAB_EDGE, roughness: 0.9 }), wood: new THREE.MeshStandardMaterial({ map, color: f.color, roughness: f.roughness }) };
}
function slabBox(w: number, h: number, d: number, look: StyleLook = 'default') {
  const { edge, wood } = slabMaterials(w, d, look);
  const m = own(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [edge, edge, wood, edge, edge, edge])) as THREE.Mesh;
  m.receiveShadow = true;
  return m;
}
/** Outline (DXF metres) with holes, extruded `thickness` up from y = 0 (rotateX turns DXF y into -z, as everywhere here). */
function holedGeometry(poly: Pt[], holes: readonly Pt[][], thickness: number) {
  const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  // ExtrudeGeometry winds the holes against the outline itself
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  return geo;
}
const boxPoly = (b: Box2D): Pt[] => [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]];
/**
 * A slab of any outline (balcony, scene slab, a floor with a stairwell), top at y = top. ExtrudeGeometry's cap UVs are
 * the shape's metres. holes: stairwells, kept to the ones over this outline's box. pits: sunken floors, cut out of
 * it; the slab is then thick enough to hold them and gets one plain, flat underside.
 */
function slabShape(poly: Pt[], thickness: number, top: number, holes: readonly Pt[][] = [], look: StyleLook = 'default', pits: readonly Pt[][] = []) {
  const stairs = holesIn(holes, polyBox(poly)), cut = cutPits(poly, pits);
  const geo = holedGeometry(cut.outline, [...stairs, ...cut.holes], thickness);
  const { edge, wood } = slabMaterials(1, 1, look);
  // groups: 0 = the two caps (top and bottom after rotateX), 1 = the sides
  const m = own(new THREE.Mesh(geo, [wood, edge])) as THREE.Mesh;
  m.position.y = top - thickness;
  m.receiveShadow = true;
  if (pits.length) {
    const under = own(new THREE.Mesh(holedGeometry(poly, stairs, 0.002), edge.clone())) as THREE.Mesh;
    under.position.y = -0.002;
    m.add(under);
  }
  return m;
}
/** Width of the boards round a sunken floor, metres. */
const PIT_EDGE = 0.04;
const PIT_FLOOR = 0.05;
type SunkenPit = ReturnType<typeof sunkenPit> & { outline: Pt[]; depth: number };
/** A sunken floor: its tiles, the walls carried down to them and the step up to the room, in the look's trim. */
function pitFloor(p: SunkenPit, wall: THREE.Material, look: StyleLook) {
  const g = new THREE.Group();
  const f = entryFloor(), map = f.map.clone();
  map.repeat.set(1 / f.size, 1 / f.size);
  map.needsUpdate = true;
  const floor = own(new THREE.Mesh(holedGeometry(p.loop, [], PIT_FLOOR), [new THREE.MeshStandardMaterial({ map, color: f.color, roughness: f.roughness }), new THREE.MeshStandardMaterial({ color: SLAB_EDGE, roughness: 0.9 })])) as THREE.Mesh;
  floor.position.y = -p.depth - PIT_FLOOR;
  g.add(floor);
  p.edges.forEach((e, i) => {
    if (e.kind === 'sill') return;
    const n = p.edges.length, prev = p.edges[(i + n - 1) % n], next = p.edges[(i + 1) % n];
    const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), ux = (e.b[0] - e.a[0]) / len, uy = (e.b[1] - e.a[1]) / len;
    const left = (q: Pt, r: Pt) => ux * (r[1] - q[1]) - uy * (r[0] - q[0]) > 1e-6;
    // run on round an outer corner so two boards close it; never into a doorway
    const from = prev.kind !== 'sill' && left(prev.b, prev.a) ? -PIT_EDGE : 0, to = next.kind !== 'sill' && left(next.a, next.b) ? len + PIT_EDGE : len;
    // beside the doorway: the end of the slab, seen from outside
    const jamb = prev.kind === 'sill' || next.kind === 'sill';
    const step = e.kind === 'step', h = p.depth + (step ? 0.004 : 0), mid = (from + to) / 2;
    const m = own(new THREE.Mesh(new THREE.BoxGeometry(to - from, h, PIT_EDGE), step ? trimMaterial(look) : jamb ? new THREE.MeshStandardMaterial({ color: SLAB_EDGE, roughness: 0.9 }) : wall)) as THREE.Mesh;
    m.position.set(e.a[0] + ux * mid + (uy * PIT_EDGE) / 2, h / 2 - p.depth, -(e.a[1] + uy * mid - (ux * PIT_EDGE) / 2));
    m.rotation.y = Math.atan2(uy, ux);
    g.add(m);
  });
  g.traverse((o) => { o.receiveShadow = true; });
  return g;
}
const RAIL_GLASS = { color: '#cfe3ea', transparent: true, opacity: 0.35, depthWrite: false, roughness: 0.1 } as const;
const RAIL_METAL = '#3a3d42';
/** Raised a little over the usual floor, which may run under a balcony too: no flicker where they overlap. */
const SLAB_LIFT = 0.003;

/** A cached model's material with every texture it holds: GPU copy and decoded image. */
function disposeMaterial(m: THREE.Material) {
  for (const v of Object.values(m)) {
    if (!(v instanceof THREE.Texture)) continue;
    const img = v.image as { close?: () => void } | null;
    v.dispose();
    if (img && typeof img.close === 'function') img.close();
  }
  m.dispose();
}
function disposeOwn(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.userData.ownMaterial) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    if (!o.userData.own) return;
    o.geometry.dispose();
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}

// Cửa / cửa sổ khoét tường (port wallCuts.js của prototype). Outline CCW, hole CW: vật liệu tường luôn ở bên TRÁI mỗi cạnh.
type Loop = Pt[];
type Hit = { t: number; li: number; i: number; e: Pt; a: Pt };
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const along = (p: Pt, d: Pt, t: number): Pt => [p[0] + d[0] * t, p[1] + d[1] * t];
const signedArea = (l: Loop) => l.reduce((acc, a, i) => acc + cross(a, l[(i + 1) % l.length]), 0) / 2;
const inLoop = ([x, y]: Pt, loop: Loop) => {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const run = (loop: Loop, a: number, b: number) => {
  const n = loop.length, out: Loop = [];
  for (let k = 0, len = ((b - a) % n + n) % n; k <= len; k++) out.push(loop[(a + k) % n]);
  return out;
};
const frameOf = (o: Opening) => {
  const u: Pt = [Math.cos(o.rotation), Math.sin(o.rotation)];
  return { u, n: [-u[1], u[0]] as Pt, centre: along([o.x, o.y], u, o.width / 2) };
};

function cutWalls(walls: SceneWalls, openings: Opening[]) {
  const owner = new Map<Loop, number>();
  let loops: Loop[] = [];
  const add = (l: Loop, i: number) => { owner.set(l, i); loops.push(l); };
  walls.forEach((w, i) => {
    add(signedArea(w.outer) >= 0 ? w.outer : [...w.outer].reverse(), i);
    w.holes.forEach((h) => add(signedArea(h) <= 0 ? h : [...h].reverse(), i));
  });
  const cuts = new Map<Opening, { thickness: number; middle: Pt }>();
  for (const o of openings) {
    const { u, n, centre } = frameOf(o);
    const nearest = (dir: Pt) => {
      let best: Hit | null = null;
      loops.forEach((loop, li) => loop.forEach((a, i) => {
        if (owner.get(loop) !== o.wall_index) return;
        const e = sub(loop[(i + 1) % loop.length], a), denom = cross(dir, e);
        if (Math.abs(denom) < 1e-12) return;
        const ap = sub(a, centre), t = cross(ap, e) / denom, k = cross(ap, dir) / denom;
        if (t > 1e-6 && k >= -1e-9 && k <= 1 + 1e-9 && (!best || t < best.t)) best = { t, li, i, e, a };
      }));
      return best as Hit | null;
    };
    const back = nearest(n), fwd = nearest([-n[0], -n[1]]);
    const parallel = (h: Hit, sign: number) => Math.abs(cross(h.e, u)) / Math.hypot(...h.e) < 0.02 && Math.sign(dot(h.e, u)) === sign;
    if (!back || !fwd || !parallel(back, -1) || !parallel(fwd, 1) || back.t + fwd.t > 1.5) continue;
    const half = o.width / 2, pB = along(centre, n, back.t), pF = along(centre, n, -fwd.t);
    const A0 = along(pF, u, -half), A1 = along(pF, u, half), B0 = along(pB, u, -half), B1 = along(pB, u, half);
    const within = (h: Hit, p: Pt) => { const k = dot(sub(p, h.a), h.e) / dot(h.e, h.e); return k >= -1e-6 && k <= 1 + 1e-6; };
    if (![A0, A1].every((p) => within(fwd, p)) || ![B0, B1].every((p) => within(back, p))) continue;
    const Lf = loops[fwd.li], Lb = loops[back.li];
    const made = fwd.li === back.li
      ? [[A0, B0, ...run(Lf, back.i + 1, fwd.i)], [A1, ...run(Lf, fwd.i + 1, back.i), B1]]
      : [[A0, B0, ...run(Lb, back.i + 1, back.i), B1, A1, ...run(Lf, fwd.i + 1, fwd.i)]];
    const fresh = made
      .map((l) => l.filter((p, i) => Math.hypot(...sub(p, l[(i + 1) % l.length])) > 1e-7))
      .filter((l) => l.length >= 3 && Math.abs(signedArea(l)) > 1e-9);
    fresh.forEach((l) => owner.set(l, o.wall_index!));
    loops = [...loops.filter((l) => l !== Lf && l !== Lb), ...fresh];
    cuts.set(o, { thickness: back.t + fwd.t, middle: [(pB[0] + pF[0]) / 2, (pB[1] + pF[1]) / 2] });
  }
  const out = loops.filter((l) => signedArea(l) > 0).map((outer) => ({ outer, holes: [] as Loop[] }));
  for (const h of loops.filter((l) => signedArea(l) < 0)) {
    const host = out.filter((w) => inLoop(h[0], w.outer)).sort((a, b) => signedArea(a.outer) - signedArea(b.outer))[0];
    host?.holes.push(h);
  }
  return { walls: out, cuts };
}

function cutSegment([a, b]: [Pt, Pt], openings: Opening[]) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const spans = openings.map((o) => { const c = dot(sub(frameOf(o).centre, a), u); return [c - o.width / 2, c + o.width / 2]; }).sort((p, q) => p[0] - q[0]);
  const pieces: [Pt, Pt][] = [];
  let at = 0;
  for (const [st, en] of spans) {
    if (st - at > 1e-6) pieces.push([along(a, u, at), along(a, u, st)]);
    at = Math.max(at, en);
  }
  if (len - at > 1e-6) pieces.push([along(a, u, at), along(a, u, len)]);
  return pieces;
}
type SceneWalls = VersionFloor['scene_json']['walls'];

const EYE_HEIGHT = 1.6;

/** Height of one storey in metres: floor_height_mm, or the walls when it is missing. */
const storey = (f: VersionFloor) => (f.floor_height_mm > 0 ? f.floor_height_mm / 1000 : f.scene_json.wall_height);
const byLevel = (floors: VersionFloor[]) => [...floors].sort((a, b) => a.level - b.level);
/** y of each floor's base in the whole-house view: the storeys below it, added up. DXF X/Y are shared, so floors line up. */
function floorBases(floors: VersionFloor[]) {
  const out = new Map<string, number>();
  let y = 0;
  for (const f of byLevel(floors)) { out.set(f.id, y); y += storey(f); }
  return out;
}
const NIGHT_BG = '#15171c';
const OVERVIEW_BG = '#1d1f24';

let blobTex: THREE.CanvasTexture | null = null;
/** Soft dark blob: the shadow a building casts on the ground in the overview, also at night with no sun. */
function blobShadow() {
  if (!blobTex) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 20, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.85)'); grad.addColorStop(0.55, 'rgba(0,0,0,0.55)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    blobTex = new THREE.CanvasTexture(cv);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, color: '#000000' }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = -1;
  m.visible = false;
  return m;
}
/** Day keeps the few soft lights it always had. */
const DAY_LAMPS = 8;
/** Every fixture on a floor up to this; more would risk the shader limits of weaker GPUs. */
const NIGHT_LAMPS = 16;
/** Whole house: a few more, shared between the floors (pickLamps), so a floor out of view is not left dark. */
const HOUSE_DAY_LAMPS = 12;
const HOUSE_NIGHT_LAMPS = 24;
/** A point light's shadow renders the scene six times. */
const SHADOW_LAMPS = 3;

/** DXF extent of a floor's walls, for rooms drawn as separate wall strips too. */
function wallBounds(f: VersionFloor) {
  const pts = [...f.scene_json.walls.flatMap((w) => w.outer), ...f.scene_json.wall_segments.flat()];
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return { w: maxX - minX, d: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/** Reflections come from scene.environment (RoomEnvironment) for every material, metal included. */
const castsShadow = (o: THREE.Object3D) => {
  if (!(o instanceof THREE.Mesh) || o.userData.noShadow) return;
  o.castShadow = !(o.material as THREE.Material).transparent;
  o.receiveShadow = true;
};
type Lamp = THREE.SpotLight;

/**
 * Catalog models come from many tools: an unlit (Basic) material, a glowing furniture surface or pure white paint
 * burnt to a white blob under the lamps. Every model gets a lit material, no self-glow unless it is a light, and an
 * albedo capped below white; only glass-like surfaces (see-through and light) stay transparent.
 */
const MAX_ALBEDO = 0.82;
/** Pale glossy surfaces (polished stone, white lacquer) are capped lower: they sit right under pendants. */
const GLOSSY_ALBEDO = 0.55;
/** Darkest a non-metal surface may look: black lacquer, charcoal fabric or dark walnut still show their shape at night. */
const MIN_ALBEDO = 0.03;

const texMean = new WeakMap<object, number>();
/** Brightest channel of a colour texture's average, linear (0..1); 1 when the image cannot be read. Read once per image. */
function textureBrightness(map: THREE.Texture | null): number {
  const img = map?.image as CanvasImageSource | undefined;
  if (!img || typeof document === 'undefined') return 1;
  const known = texMean.get(img as object);
  if (known !== undefined) return known;
  let v = 1;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (g) {
      g.drawImage(img, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += Math.pow(d[i + k] / 255, 2.2);
      v = Math.max(...sum) / 64;
    }
  } catch {
    v = 1;
  }
  texMean.set(img as object, v);
  return v;
}
/**
 * Some exported models carry no normals, or zero-length ones. The ambient occlusion pass reads them, gets NaN and paints
 * the whole item black (high quality, camera low). Done once per geometry: it is shared by every item with that model.
 */
function ensureNormals(geo: THREE.BufferGeometry) {
  if (geo.userData.normalsChecked) return;
  geo.userData.normalsChecked = true;
  const n = geo.attributes.normal;
  if (!n) { geo.computeVertexNormals(); return; }
  const empty: number[] = [];
  for (let i = 0; i < n.count; i++) if (!(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 1e-4)) empty.push(i);
  if (!empty.length) return;
  // only the empty ones are filled in, from the triangles around them
  const calc = new THREE.BufferGeometry();
  calc.setAttribute('position', geo.attributes.position);
  calc.setIndex(geo.index);
  calc.computeVertexNormals();
  const c = calc.attributes.normal;
  for (const i of empty) n.setXYZ(i, c.getX(i), c.getY(i), c.getZ(i));
  n.needsUpdate = true;
}
/** Floor cabinets that make one worktop. */
const KITCHEN_RUN = new Set(['KITCHEN_BASE', 'KITCHEN_COUNTER', 'KITCHEN_ISLAND']);
function tameModel(root: THREE.Object3D, light: boolean) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    ensureNormals(o.geometry);
    let glow = false;
    const fix = (m: THREE.Material): THREE.Material => {
      let std: THREE.MeshStandardMaterial;
      if (m instanceof THREE.MeshStandardMaterial) std = m.clone();
      else {
        const b = m as THREE.MeshBasicMaterial;
        std = new THREE.MeshStandardMaterial({ color: b.color ?? '#ffffff', map: b.map ?? null, transparent: b.transparent, opacity: b.opacity, side: b.side, roughness: 0.7 });
      }
      const top = Math.max(std.color.r, std.color.g, std.color.b);
      if (top > MAX_ALBEDO) std.color.multiplyScalar(MAX_ALBEDO / top);
      // what the surface really reflects: its colour times its texture's average
      const seen = () => Math.max(std.color.r, std.color.g, std.color.b) * textureBrightness(std.map);
      // a glossy pale surface (marble, quartz, white lacquer, ceramic) right under a pendant turned into a white hot spot
      // that the night bloom blew up: honed and a shade darker it still reads as pale stone, and keeps its shape
      if (!light && std.metalness < 0.5 && std.roughness < 0.5 && seen() > 0.6) {
        std.roughness = 0.7;
        std.color.multiplyScalar(GLOSSY_ALBEDO / seen());
      }
      // ...and a near-black one turned into a flat black hole at night: lifted to a very dark grey it shows its shape
      if (!light && std.metalness < 0.5 && seen() < MIN_ALBEDO) {
        if (seen() <= 1e-4) std.color.setScalar(MIN_ALBEDO);
        else std.color.multiplyScalar(MIN_ALBEDO / seen());
      }
      if (!light) { std.emissive.set('#000000'); std.emissiveMap = null; std.emissiveIntensity = 0; }
      // a light's shade (paper, fabric, glass, a pale metal globe) glows warm at night, lit from the bulb inside;
      // its texture stays visible through the glow. Near-black parts (canopy, cord) stay dark.
      else if (top > 0.2) { std.emissive.set('#ffc98a'); std.emissiveMap = std.map; std.emissiveIntensity = shadesLit ? shadeGlow(std) : 0; glow = true; }
      if (std.transparent && std.opacity > 0.85 && !std.alphaMap) std.transparent = false;
      return std;
    };
    o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
    // the geometry stays the cached model's; only these per-instance materials are disposed with the scene
    o.userData.ownMaterial = true;
    // applyLamps turns the shade up at night
    if (glow) o.userData.shade = true;
    // a shade must not shadow the light inside it
    if (light) o.userData.noShadow = true;
    // ...nor darken the ceiling and wall behind it, as ambient occlusion did: it printed a black halo around a lit lamp
    if (light) {
      o.userData.noAo = o.userData.lampModel = true;
      o.layers.enable(LAMP_LAYER);
    }
  });
}

/**
 * Moves a fixture's glowing bulb and its light into the model once it is placed, from the model's real box (item frame):
 * a ceiling light low inside its shade, the light just under it; a wall light at the middle of its shade. Before, the
 * bulb sat 2 cm under the item's frame, which a pendant drawn shorter than its frame left floating below the shade.
 */
function placeBulb(item: THREE.Object3D, model: THREE.Object3D, ceiling: boolean) {
  model.updateMatrixWorld(true);
  const b = new THREE.Box3();
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) { o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox!.clone().applyMatrix4(o.matrixWorld)); }
  });
  if (b.isEmpty()) return;
  const c = b.getCenter(new THREE.Vector3()), tall = b.max.y - b.min.y;
  // just inside the shade's lower rim: seen from below and from the side through the opening
  const y = ceiling ? b.min.y + Math.min(0.03, tall * 0.1) : c.y;
  for (const o of item.children) {
    if (o.userData.bulb) o.position.set(c.x, y, c.z);
    if (o.userData.halo === true) o.position.copy(c);
    if (o.userData.lamp) {
      o.position.set(c.x, ceiling ? b.min.y - 0.01 : c.y, c.z);
      (o as THREE.SpotLight).target.position.set(c.x, -2, c.z);
    }
  }
}

/** Lengthens a pendant's cord by `gap` metres: its top part (ceiling plate, upper end of the cord) moves up, the shade stays. */
function stretchCord(model: THREE.Object3D, gap: number) {
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const ys: number[] = [];
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) ys.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).y);
  });
  ys.sort((a, b) => a - b);
  if (!ys.length) return;
  // cut in the longest plain stretch of the upper part, which is the cord: elsewhere a small dark joint would be drawn out
  const low = ys[0] + (ys[ys.length - 1] - ys[0]) * 0.4;
  let from = ys[ys.length - 1], long = 0;
  for (let i = 1; i < ys.length; i++) {
    const a = Math.max(ys[i - 1], low), d = ys[i] - a;
    if (d > long) { long = d; from = a + d / 2; }
  }
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src = o.geometry.attributes.position, inv = o.matrixWorld.clone().invert();
    const out = new Float32Array(src.count * 3); // a compressed model keeps small integers: no room to move them
    for (let i = 0; i < src.count; i++) {
      v.fromBufferAttribute(src, i).applyMatrix4(o.matrixWorld);
      if (v.y > from) v.y += gap;
      v.applyMatrix4(inv).toArray(out, i * 3);
    }
    // the loaded model is shared by every item of this product
    o.geometry = o.geometry.clone();
    o.geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
    o.geometry.computeBoundingBox();
    o.geometry.computeBoundingSphere();
  });
}

/** Night or day as last applied: a lamp model that loads later starts its shade glow from it. */
let shadesLit = false;
/** A plain white shade burns out where a paper or fabric one only glows. */
const shadeGlow = (m: THREE.MeshStandardMaterial) => (m.map ? 1.5 : 0.85);

function applyLamps(c: Ctx, night: boolean, firstFloor?: string) {
  shadesLit = night;
  // lamps of each floor group, in the order the floor was built
  const groups = [...c.content.children];
  const perFloor = groups.map((g) => {
    const lamps: Lamp[] = [];
    g.traverse((o) => { if (o.userData.lamp) lamps.push(o as Lamp); });
    // pendants and wall lights first: the cap switches off plain downlights, never the fixtures people look at
    const rank = (l: Lamp) => (l.userData.pendant || l.userData.wallLamp ? 0 : 1);
    return lamps.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map((x) => x.l);
  });
  // There is a cap on how many are on, shared out floor by floor so every floor of the whole house keeps some light;
  // the floor being looked at takes first in each round. Only the PointLight goes off: the fixture's glow stays.
  const house = groups.length > 1;
  const cap = night ? (house ? HOUSE_NIGHT_LAMPS : NIGHT_LAMPS) : (house ? HOUSE_DAY_LAMPS : DAY_LAMPS);
  const first = groups.findIndex((g) => g.userData.floorId === firstFloor);
  const on = pickLamps(perFloor.map((l) => l.length), cap, first);
  perFloor.forEach((lamps, fi) => lamps.forEach((l, i) => {
    l.visible = i < on[fi];
    if (l.userData.halo) (l.userData.halo as THREE.PointLight).visible = night && l.visible;
    l.color.set(night ? '#ffd6a8' : '#fff1d6'); // about 3000K at night: warm, not orange
    // wall lights stay softer than the ceiling ones: they sit right against a wall
    const wall = !!l.userData.wallLamp;
    // a pendant hangs low over a table or counter: at a downlight's strength it burns the surface under it white
    const pendant = !!l.userData.pendant;
    l.intensity = night ? (wall ? 1.2 : pendant ? 2.2 : 4) : (wall ? 0.3 : pendant ? 0.6 : 1);
    l.distance = night ? 6 : 4;
    // shadows only on the floor in view, its first few lamps, and only in high quality
    l.castShadow = c.quality === 'high' && night && fi === first && i < Math.min(SHADOW_LAMPS, on[fi]);
  }));
  // the fixtures' own glow: dim by day, bright enough at night for the bloom to catch
  c.content.traverse((o) => {
    if (o.userData.bulb) ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = night ? 3 : 0.6;
    // LED strips built into furniture: only switched on at night
    if (o.userData.accent) o.visible = night;
    if (o.userData.paper) ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = night ? 0.35 : 0;
    if (o.userData.shade) {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[];
      for (const x of Array.isArray(m) ? m : [m]) x.emissiveIntensity = night ? shadeGlow(x) : 0;
    }
  });
  const look = night ? LOOK.night : LOOK.day;
  c.hemi.intensity = look.hemi;
  c.sun.intensity = look.sun;
  c.scene.environmentIntensity = look.env;
  c.renderer.toneMappingExposure = look.exposure;
  c.post.bloom.strength = look.bloom;
  // by day the bright walls would bloom into a haze: the pass only runs at night
  c.post.bloom.enabled = look.bloom > 0;
  (c.scene.background as THREE.Color).set(c.overview ? OVERVIEW_BG : night ? NIGHT_BG : STAGE_BG);
}

/** Longest clear line at eye level, and the room behind it: the first view should look across the room, not at a wall. */
function clearestView(c: Ctx, eye: THREE.Vector3) {
  c.content.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  // no hit = the line leaves the building, which is not a view into the room
  const free = (dir: THREE.Vector3) => { ray.set(eye, dir); return ray.intersectObject(c.content, true)[0]?.distance ?? 0; };
  let dir = new THREE.Vector3(1, 0, 0), far = 0;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const dist = free(d);
    if (dist > far) { far = dist; dir = d; }
  }
  return { dir, back: free(dir.clone().negate()) };
}

/**
 * Where to look at an item from: near enough to fill a good part of the frame, from its front and a little to the side,
 * and where the fewest walls and other items stand in between. Other items count as their boxes, which keeps this quick.
 */
function bestItemView(c: Ctx, boxes: ItemBox[], base: number, room?: Pt): { eye: THREE.Vector3; target: THREE.Vector3 } {
  c.content.updateMatrixWorld(true);
  const bb = new THREE.Box3();
  for (const b of boxes) {
    const r = THREE.MathUtils.degToRad(b.rot), cos = Math.abs(Math.cos(r)), sin = Math.abs(Math.sin(r));
    const hx = (b.w * cos + b.d * sin) / 2, hz = (b.w * sin + b.d * cos) / 2;
    bb.expandByPoint(new THREE.Vector3(b.x - hx, base + b.z, -b.y - hz)).expandByPoint(new THREE.Vector3(b.x + hx, base + b.z + b.h, -b.y + hz));
  }
  const target = bb.getCenter(new THREE.Vector3()), size = bb.getSize(new THREE.Vector3());
  target.y += 0.12; // room for the label over the item
  const half = THREE.MathUtils.degToRad(c.camera.fov) / 2;
  const fit = Math.atan(Math.tan(half) * Math.min(1, c.camera.aspect));
  // a small item still shows some of its room
  const dist = Math.max(3, (size.length() / 2 / Math.sin(fit)) * 1.45);

  // front: the depth side that faces the middle of the room
  const b0 = boxes[0], r0 = THREE.MathUtils.degToRad(b0.rot);
  let front = Math.atan2(-Math.cos(r0), Math.sin(r0));
  if (room && Math.cos(front) * (room[0] - b0.x) + Math.sin(front) * (room[1] - b0.y) < 0) front += Math.PI;

  const solids: THREE.Object3D[] = [], others: THREE.Box3[] = [];
  const own = bb.clone().expandByScalar(0.02);
  const collect = (o: THREE.Object3D) => {
    if (!o.userData.elementId) {
      if ((o as THREE.Mesh).isMesh) solids.push(o);
      o.children.forEach(collect);
      return;
    }
    const b = new THREE.Box3().setFromObject(o);
    // the item itself, and what stands around it (a table in its chairs), does not hide it
    if (!b.isEmpty() && !own.containsPoint(b.getCenter(new THREE.Vector3()))) others.push(b.expandByScalar(-0.02));
  };
  collect(c.content);

  const pts = [0.15, 0.85].flatMap((x) => [0.2, 0.9].flatMap((y) => [0.15, 0.85].map((z) =>
    new THREE.Vector3(bb.min.x + size.x * x, bb.min.y + size.y * y, bb.min.z + size.z * z))));
  const ray = new THREE.Raycaster(), hit = new THREE.Vector3(), dir = new THREE.Vector3();
  const seen = (eye: THREE.Vector3) => pts.filter((p) => {
    const far = dir.copy(p).sub(eye).length();
    ray.set(eye, dir.normalize());
    ray.far = far - 0.08;
    if (others.some((b) => b.containsPoint(eye) || (ray.ray.intersectBox(b, hit) && hit.distanceTo(eye) < ray.far))) return false;
    return !ray.intersectObjects(solids, false).length;
  }).length / pts.length;

  let best = -Infinity, eye = new THREE.Vector3();
  for (const el of [24, 36, 50]) {
    for (const side of [25, -25, 0, 50, -50, 75, -75, 110, -110, 145, -145, 180]) {
      const a = front + THREE.MathUtils.degToRad(side), e = THREE.MathUtils.degToRad(el);
      const p = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e)).multiplyScalar(dist).add(target);
      const score = seen(p) * 3 - Math.abs(Math.abs(side) - 25) / 90 - Math.abs(el - 36) / 40;
      if (score > best) { best = score; eye = p; }
    }
  }
  return { eye, target };
}

/** Move along the view line, inside the limits OrbitControls enforces on its next update. */
function dolly(c: Ctx, k: number) {
  const offset = c.camera.position.clone().sub(c.controls.target);
  const len = Math.min(c.controls.maxDistance, Math.max(c.controls.minDistance, offset.length() * k));
  c.camera.position.copy(c.controls.target).add(offset.setLength(len));
  c.controls.update();
}

type ModelIssue = 'blocked' | 'missing';
/** Meshopt: models compressed with gltf-transform (--compress meshopt) load several times smaller. */
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
/** Món đã chọn mẫu: model qua API (cần token). Lỗi quyền thì báo, không âm thầm thay bằng model minh hoạ. */
function loadModel(models: Ctx['models'], e: DesignElement, report: (id: string, issue: ModelIssue) => void): Promise<GLTF> | null {
  const load = (key: string, get: () => Promise<GLTF>) => {
    if (!models.has(key)) models.set(key, get());
    return models.get(key)!;
  };
  // Category model: an Admin upload comes from the API (token), a placeholder from the frontend. A failure draws the plain box.
  const fallback = () => {
    const url = e.default_model_url;
    if (!url) return Promise.reject(new Error('no model'));
    return load(url, () => (isApiModelPath(url) ? fetchBlobUrl(url).then((u) => loader.loadAsync(u)) : loader.loadAsync(url)));
  };
  if (!e.product) return e.default_model_url ? fallback() : null;
  const path = designApi.elementModelPath(e.id, e.product.id);
  return load(path, () => fetchBlobUrl(path).then((url) => loader.loadAsync(url))).catch((err) => {
    models.delete(path);
    if (err instanceof ApiError && err.code === 'PRODUCT_FILE_NOT_FOUND') { report(e.id, 'missing'); return fallback(); }
    report(e.id, 'blocked');
    throw err;
  });
}

/**
 * storeySlab: thickness of the slab under an upper floor of the whole house, cut to its walls; none = the usual ground slab.
 * openings: stairwells cut out of this floor's slab (stairOpenings). flights: which of scene_json.stairs get steps
 * (stairFlights); an entry that is false is left out, a missing one is drawn as before.
 */
function buildFloor(f: VersionFloor, els: DesignElement[], models: Ctx['models'], alive: () => boolean, report: (id: string, issue: ModelIssue) => void, storeySlab?: number, openings: Pt[][] = [], flights?: boolean[], look: StyleLook = 'default') {
  const g = new THREE.Group();
  const s = f.scene_json;
  const wallMat = wallMaterial(look);
  const capMat = new THREE.MeshStandardMaterial({ color: WALL_CAP, roughness: 0.9 });
  const H = s.wall_height;
  const wallBox = (w: number, h: number, d: number, [x, y]: Pt, y0: number, rot: number) => {
    // lintels and sills: wall sides, dark top only where it is the top of the wall
    const top = y0 + h >= H - 1e-3 ? capMat.clone() : wallMat.clone();
    const side = wallMat.clone();
    const m = own(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, side, top, side, side, side])) as THREE.Mesh;
    m.castShadow = m.receiveShadow = true;
    m.position.set(x, y0 + h / 2, -y);
    m.rotation.y = rot;
    g.add(m);
  };
  const { walls, cuts } = cutWalls(s.walls, s.openings.filter((o) => o.wall_kind === 'wall'));
  for (const w of walls) {
    const shape = new THREE.Shape(w.outer.map(([x, y]) => new THREE.Vector2(x, y)));
    w.holes.forEach((h) => shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y)))));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: H, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    // ExtrudeGeometry groups: 0 = the two caps (top and bottom after rotateX), 1 = the sides
    const wall = own(new THREE.Mesh(geo, [capMat, wallMat])) as THREE.Mesh;
    wall.castShadow = wall.receiveShadow = true;
    g.add(wall);
  }
  s.wall_segments.forEach((seg, si) => {
    for (const [a, b] of cutSegment(seg, s.openings.filter((o) => o.wall_kind === 'segment' && o.wall_index === si))) {
      wallBox(Math.hypot(b[0] - a[0], b[1] - a[1]), H, s.wall_thickness, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 0, Math.atan2(b[1] - a[1], b[0] - a[0]));
    }
  });
  const doorUnit = door;
  const bedrooms = s.rooms.filter((r) => /bed|ngủ|ngu\b|master/i.test(r.name)).flatMap((r) => { const b = getRoomBoundary(s, r); return b ? [b] : []; });
  // within a wall's reach of a bedroom outline
  const besideBedroom = ([x, y]: Pt) => bedrooms.some((l) => l.some((a, i) => {
    const b = l[(i + 1) % l.length], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2));
    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) < s.wall_thickness + 0.05;
  }));
  const roomLoops = s.rooms.flatMap((r) => { const b = getRoomBoundary(s, r); return b ? [b] : []; });
  // sunken floors, and how far the doors standing on them go down with them
  const doors = s.openings.filter((o) => o.type === 'door'), drops = new Map<Opening, number>();
  const pits: SunkenPit[] = (s.sunken ?? []).map((z) => {
    // on an upper storey it stays inside the slab
    const depth = Math.min(z.depth, storeySlab == null ? Infinity : storeySlab - PIT_FLOOR);
    const p = sunkenPit(z.outline, doors.map((o) => {
      const c = cuts.get(o)?.middle ?? frameOf(o).centre;
      return { x: c[0], y: c[1], rotation: o.rotation, width: o.width, thickness: cuts.get(o)?.thickness ?? s.wall_thickness };
    }), roomLoops);
    if (depth > 0.01) p.lowered.forEach((i) => drops.set(doors[i], depth));
    return { ...p, outline: z.outline, depth };
  }).filter((p) => p.depth > 0.01);
  const pitHoles = pits.map((p) => insetPoly(p.loop, -PIT_EDGE));
  // the ground slab holds its sunken floors instead of letting them hang out below
  const slabH = storeySlab ?? Math.max(0.05, ...pits.map((p) => p.depth + PIT_FLOOR));
  for (const o of s.openings) {
    const door = o.type === 'door', drop = drops.get(o) ?? 0;
    // a lowered door is that much taller: its head stays in line with the other doors
    const sill = door ? -drop : 0.9, h = Math.min(door ? 2.1 : 1.2, door ? H : H - sill) + drop;
    const cut = cuts.get(o) ?? (o.wall_kind === 'segment' ? { thickness: s.wall_thickness, middle: frameOf(o).centre } : null);
    const mid = cut?.middle ?? frameOf(o).centre;
    if (cut) {
      if (H - sill - h > 1e-3) wallBox(o.width, H - sill - h, cut.thickness, mid, sill + h, o.rotation);
      if (sill > 1e-3) wallBox(o.width, sill, cut.thickness, mid, 0, o.rotation);
    }
    // a sliding door (balcony) is glass in a slim frame, like a tall window
    const slider = isSlider(o);
    // Japandi: a door into a bedroom is a shoji; the front door and the bathroom keep the oak leaf
    const shoji = door && !slider && look === 'japandi' && besideBedroom(mid);
    // which faces of the wall are indoors: the window's local +z points to the plan's -n side (rotation.y = rotation)
    const { n } = frameOf(o), reach = (cut?.thickness ?? s.wall_thickness) / 2 + 0.15;
    const indoors = (k: number) => roomLoops.some((l) => inLoop([mid[0] - k * n[0] * reach, mid[1] - k * n[1] * reach], l));
    const sides = [1, -1].filter(indoors);
    const m = door && !slider ? doorUnit(o.width, h, cut?.thickness ?? s.wall_thickness, look, shoji) : windowUnit(o.width, h, cut?.thickness ?? s.wall_thickness, look, slider ? [] : sides);
    m.position.set(mid[0], sill, -mid[1]);
    m.rotation.y = o.rotation;
    g.add(m);
  }
  const gaps = doors.map((o) => {
    const c = cuts.get(o)?.middle ?? frameOf(o).centre;
    return { x: c[0], y: c[1], rotation: o.rotation, width: o.width };
  });
  // along a sunken floor the skirting is down on that floor, with none on the step itself
  const wallsOf = (p: SunkenPit, step: boolean) => p.edges.flatMap((e): [Pt, Pt][] => ((e.kind === 'step') === step ? [[e.a, e.b]] : []));
  g.add(skirting(s.rooms, gaps, s.wall_thickness, look, (s.railings ?? []).flatMap(railingSegments), pits.flatMap((p) => wallsOf(p, false))));
  for (const p of pits) {
    const low = skirting([{ boundary: p.outline }], gaps, s.wall_thickness, look, [], wallsOf(p, true));
    low.position.y = -p.depth;
    g.add(pitFloor(p, wallMat, look), low);
  }
  const fb = storeySlab != null ? wallBounds(f) : null;
  // With a stairwell the slab is the same rectangle with the hole cut out; without one it stays the box it always was.
  if (fb && storeySlab != null) {
    if (openings.length || pits.length) {
      g.add(slabShape(boxPoly({ minX: fb.cx - fb.w / 2, maxX: fb.cx + fb.w / 2, minY: fb.cy - fb.d / 2, maxY: fb.cy + fb.d / 2 }), storeySlab, 0, openings, look, pitHoles));
    } else {
      const slab = slabBox(fb.w, storeySlab, fb.d, look);
      slab.position.set(fb.cx, -storeySlab / 2, -fb.cy);
      g.add(slab);
    }
  } else {
    // under the walls only: a balcony slab or a railing outside them has its own floor
    const wb = wallBounds(f) ?? (() => {
      const bb = new THREE.Box3().setFromObject(g), size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
      return { cx: c.x, cy: -c.z, w: size.x, d: size.z };
    })();
    const box2 = { minX: wb.cx - wb.w / 2 - 0.05, maxX: wb.cx + wb.w / 2 + 0.05, minY: wb.cy - wb.d / 2 - 0.05, maxY: wb.cy + wb.d / 2 + 0.05 };
    if (openings.length || pits.length) {
      g.add(slabShape(boxPoly(box2), slabH, 0, openings, look, pitHoles));
    } else {
      const slab = slabBox(wb.w + 0.1, 0.05, wb.d + 0.1, look);
      slab.position.set(wb.cx, -0.025, -wb.cy);
      g.add(slab);
    }
  }
  // Slabs, railings and stairs: added after the usual floor above, so a drawing without them looks exactly as before.
  for (const poly of floorSlabs(s)) g.add(slabShape(poly, slabH, SLAB_LIFT, openings, look, pitHoles));
  const railH = s.railing_height ?? 1.1;
  const railMetal = new THREE.MeshStandardMaterial({ color: RAIL_METAL, metalness: 0.6, roughness: 0.4 });
  for (const r of s.railings ?? []) {
    for (const [a, b] of railingSegments(r)) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), rot = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      // frosted glass panel under a dark handrail, 5 cm thick
      const glass = box(len, railH - 0.04, 0.05, RAIL_GLASS.color, RAIL_GLASS);
      glass.position.set(mid[0], (railH - 0.04) / 2, -mid[1]);
      glass.rotation.y = rot;
      const rail = own(new THREE.Mesh(new THREE.BoxGeometry(len + 0.02, 0.04, 0.06), railMetal));
      rail.position.set(mid[0], railH - 0.02, -mid[1]);
      rail.rotation.y = rot;
      g.add(glass, rail);
    }
  }
  // stairs: solid blocks climbing one storey in STAIR_STEPS steps
  const climb = storey(f);
  const stairMat = new THREE.MeshStandardMaterial({ color: '#d9d2c5', roughness: 0.85 });
  for (const [i, poly] of (s.stairs ?? []).entries()) {
    // the top floor has nowhere to climb to, and a stairwell from below is a hole here, not a flight
    if (flights?.[i] === false) continue;
    for (const st of stairSteps(poly)) {
      const h = (climb * (st.index + 1)) / STAIR_STEPS;
      const m = own(new THREE.Mesh(new THREE.BoxGeometry(st.run, h, st.width), stairMat)) as THREE.Mesh;
      m.position.set(st.center[0], h / 2, -st.center[1]);
      m.rotation.y = st.rot;
      g.add(m);
    }
  }

  // which depth side of an item faces a wall: the one nearer to a room outline
  const loops = s.rooms.flatMap((r) => { const b = getRoomBoundary(s, r); return b ? [b] : []; });
  const wallDist = ([x, y]: Pt) => Math.min(Infinity, ...loops.flatMap((l) => l.map((a, i) => {
    const b = l[(i + 1) % l.length], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L));
    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
  })));
  const backOf = (e: DesignElement, d: number, rot = e.position.rotation_deg): 1 | -1 => {
    const r = (rot * Math.PI) / 180, ux = Math.sin(r) * d / 2, uy = -Math.cos(r) * d / 2;
    return wallDist([e.position.x + ux, e.position.y + uy]) <= wallDist([e.position.x - ux, e.position.y - uy]) ? 1 : -1;
  };
  /** Angle of an item that lies across its block: its front (+z) towards the nearest coffee table, else the middle of its room. */
  const turnedAngle = (e: DesignElement) => {
    const p = e.position, far = (q: { x: number; y: number }) => Math.hypot(q.x - p.x, q.y - p.y);
    const table = els.filter((o) => o !== e && o.category?.code === 'COFFEE_TABLE').sort((a, b) => far(a.position) - far(b.position))[0];
    const label = s.rooms.find((r) => { const b = getRoomBoundary(s, r); return b && pointInLoop([p.x, p.y], b); })?.label;
    const [tx, ty] = table && far(table.position) < 3 ? [table.position.x, table.position.y] : label ?? [p.x, p.y];
    const a = p.rotation_deg + 90, r = (a * Math.PI) / 180;
    return Math.sin(r) * (tx - p.x) - Math.cos(r) * (ty - p.y) >= 0 ? a : a + 180;
  };
  // Base units and counters of one kitchen share one worktop height: products of 850 and 900 mm side by side left a step.
  const runH = Math.max(0, ...els.filter((e) => KITCHEN_RUN.has(e.category?.code ?? '')).map((e) => e.product?.height_mm ?? e.height_mm)) / 1000;
  for (const e of els) {
    const { w, d, turned } = drawnSize(e);
    const rot = turned ? turnedAngle(e) : e.position.rotation_deg;
    const h = KITCHEN_RUN.has(e.category?.code ?? '') && runH > 0 ? runH : (e.product?.height_mm ?? e.height_mm) / 1000;
    const item = new THREE.Group();
    item.userData.elementId = e.id;
    // furniture on a sunken floor stands on it
    const pit = e.element_type === 'FURNITURE' ? pits.find((p) => inPoly([e.position.x, e.position.y], p.outline)) : undefined;
    item.position.set(e.position.x, mountY(e, s.wall_height, h) - (pit?.depth ?? 0), -e.position.y);
    item.rotation.y = (rot * Math.PI) / 180;
    // against a wall the product keeps its back where the drawing has it, instead of growing into the wall or leaving a gap
    const blockD = (turned ? e.width_mm : e.depth_mm) / 1000;
    if (Math.abs(blockD - d) > 0.005) {
      const back = backOf(e, blockD, rot), sin = Math.sin(item.rotation.y) * back, cos = Math.cos(item.rotation.y) * back;
      if (wallDist([e.position.x + (sin * blockD) / 2, e.position.y - (cos * blockD) / 2]) < 0.25) {
        item.position.x += (sin * (blockD - d)) / 2;
        item.position.z += (cos * (blockD - d)) / 2;
      }
    }
    const off = e.overrides?.on === false;
    // a pendant with a mount height still hangs from the ceiling, on a longer cord
    const hung = e.category?.code === 'PENDANT_LIGHT' && mountOverride(e) != null;
    const onWall = mountOverride(e) != null && !hung;
    if (hung) item.position.y = Math.min(item.position.y, s.wall_height - h);
    const color = e.product ? '#b8a48a' : e.category ? '#c8bba8' : '#9e9e9e';
    const leds = e.element_type !== 'LIGHTING' ? furnitureLeds(e.category?.code, w, h, d, backOf(e, d, rot)) : null;
    if (leds) item.add(leds);
    const ph = box(w, h, d, color, e.element_type === 'LIGHTING' && !off ? { emissive: '#ffe9a8', emissiveIntensity: 0.8 } : {});
    ph.position.y = h / 2;
    item.add(ph);
    if (e.element_type === 'LIGHTING') {
      // applyLamps sets colour, strength and how many are on, for day or night
      if (!off) {
        // Every fixture is a cone pointing down: ceiling ones light the room below; a wall light washes down its wall
        // at a grazing angle instead of burning a white disc into it, as a bare bulb next to the wall did.
        const wallLamp = onWall;
        const lamp: Lamp = new THREE.SpotLight('#fff1d6', 1, 4, wallLamp ? 0.55 : 0.8, 0.7, 2);
        lamp.target.position.set(0, -2, 0);
        item.add(lamp.target);
        lamp.userData.wallLamp = wallLamp;
        lamp.userData.pendant = e.category?.code === 'PENDANT_LIGHT';
        lamp.position.y = -0.1;
        lamp.userData.lamp = true;
        lamp.shadow.mapSize.set(512, 512);
        lamp.shadow.bias = -0.002;
        lamp.shadow.camera.near = 0.05;
        item.add(lamp);
        if (lamp.userData.pendant) {
          // a paper, fabric or glass shade shines all around, not only down: it lights the ceiling and walls near it
          const halo = new THREE.PointLight('#ffd6a8', 0.45, 4, 1); // decay 1: no white disc on the ceiling right above
          halo.userData.halo = true;
          halo.visible = false;
          lamp.userData.halo = halo;
          item.add(halo);
        }
        // a small glowing bulb under the fixture: what the bloom turns into a halo at night
        const bulb = own(new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 8), new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffd59a', emissiveIntensity: 0.6 })));
        bulb.position.y = -0.02;
        bulb.userData.bulb = true;
        bulb.userData.noShadow = true;
        item.add(bulb);
      }
      if (mountOverride(e) == null) item.userData.ceilingDrop = h;
    }
    const pending = loadModel(models, e, report);
    if (pending) {
      pending.then((gltf) => {
        if (!alive()) return;
        const model = gltf.scene.clone(true);
        tameModel(model, e.element_type === 'LIGHTING');
        if (e.element_type === 'LIGHTING') {
          // a light keeps its proportions: stretched to the footprint, a downlight became a slab
          model.position.set(0, 0, 0);
          model.scale.setScalar(1);
          const mb = new THREE.Box3().setFromObject(model);
          const fit = fitLightModel(mb.min, mb.max, { w, h, d }, onWall ? 'wall' : 'ceiling');
          model.scale.setScalar(fit.scale);
          // the mount height is the underside of the shade
          model.position.set(fit.x, hung ? -mb.min.y * fit.scale : fit.y, fit.z);
          const gap = s.wall_height - item.position.y - (mb.max.y - mb.min.y) * fit.scale;
          if (hung && gap > 0.01) stretchCord(model, gap);
          placeBulb(item, model, !onWall);
        } else {
          const mb = new THREE.Box3().setFromObject(model);
          const ms = mb.getSize(new THREE.Vector3());
          // a model made lengthwise while its product is listed crosswise: turned, not squashed
          const across = !!e.product && (ms.x - ms.z * 1.15) * (w - d * 1.15) < 0 && (ms.z - ms.x * 1.15) * (d - w * 1.15) < 0;
          if (across) model.rotation.y += Math.PI / 2;
          model.scale.set((across ? d : w) / (ms.x || 1), h / (ms.y || 1), (across ? w : d) / (ms.z || 1));
          const fit = new THREE.Box3().setFromObject(model);
          const fc = fit.getCenter(new THREE.Vector3());
          model.position.set(-fc.x, -fit.min.y, -fc.z);
        }
        model.traverse(castsShadow);
        item.remove(ph);
        disposeOwn(ph);
        item.add(model);
      }).catch(() => undefined);
    }
    g.add(item);
  }
  g.traverse(castsShadow);
  return g;
}

export function Scene3D({ floors, elements, floorId, selectedId, highlightIds, changes, onPick, fileName, navMode, lights, ceiling: ceilingWanted, quality = 'high', look = 'default', overview = false, room, dimmed, allFloors = false, cutAbove = null, onExportError, ref }: Props) {
  // Eye level inside one floor makes no sense with the others stacked around it: the ceiling view is off in the whole house.
  const ceiling = ceilingWanted && !allFloors;
  const mountRef = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const pickRef = useRef(onPick);
  const fitKey = useRef('');
  const [issues, setIssues] = useState<Record<string, ModelIssue>>({});
  const elsRef = useRef(elements);
  const cur = floors.find((f) => f.id === floorId) ?? byLevel(floors)[0];
  // whole house: only the floors still drawn below the cut count
  const drawn = allFloors ? new Set(floors.filter((f) => cutAbove == null || f.level <= cutAbove).map((f) => f.id)) : null;
  const shown = drawn ? elements.filter((e) => drawn.has(e.floor_id)) : elements;
  const blocked = shown.filter((e) => issues[e.id] === 'blocked').length;
  const missing = shown.filter((e) => issues[e.id] === 'missing').length;
  const curRef = useRef(cur);
  const ceilingRef = useRef(ceiling);
  const roomRef = useRef(room);
  /** y of the selected floor's base: 0 unless the whole house is shown. */
  const baseY = allFloors && cur ? floorBases(floors).get(cur.id) ?? 0 : 0;
  const baseRef = useRef(baseY);
  const allRef = useRef(allFloors);
  const qualityRef = useRef(quality);
  /** One frame: through the post chain in high quality, straight to the canvas in low. */
  const draw = () => {
    const c = ctx.current;
    if (!c) return;
    if (c.quality === 'high') {
      // AO only when standing in a room: seen from above, its sampling speckles the long wall edges
      c.post.gtao.enabled = c.camera.position.y - c.controls.target.y < 2.5;
      // Compare's numbers go on top of the finished picture: corner shading and night light must not darken them
      const marks = c.compareMarks;
      if (marks) marks.visible = false;
      c.post.composer.render();
      if (marks) {
        marks.visible = true;
        c.renderer.autoClear = false;
        c.renderer.render(marks, c.camera);
        c.renderer.autoClear = true;
      }
    }
    else c.renderer.render(c.scene, c.camera);
  };
  useEffect(() => { pickRef.current = onPick; elsRef.current = elements; curRef.current = cur; ceilingRef.current = ceiling; overviewRef.current = overview; roomRef.current = room; baseRef.current = baseY; allRef.current = allFloors; });

  /** Standing in the selected room (or the largest one), back near a wall, looking across it. */
  const viewInside = () => {
    const c = ctx.current, f = curRef.current;
    const bounds = f && wallBounds(f);
    if (!c || !f || !bounds) return;
    const largest = [...f.scene_json.rooms].sort((a, b) => b.area - a.area)[0];
    const [x, y] = roomRef.current?.center ?? largest?.label ?? [bounds.cx, bounds.cy];
    const eye = new THREE.Vector3(x, EYE_HEIGHT, -y);
    const { dir, back } = clearestView(c, eye);
    eye.addScaledVector(dir, -Math.max(0, back - 0.4));
    c.controls.minDistance = 0.3;
    c.controls.maxDistance = Math.max(bounds.w, bounds.d);
    c.camera.position.copy(eye);
    c.controls.target.copy(eye).addScaledVector(dir, 1.5);
    c.controls.update();
  };

  const fitView = () => {
    const c = ctx.current;
    if (!c) return;
    const bb = new THREE.Box3().setFromObject(c.content);
    if (bb.isEmpty()) return;
    const size = bb.getSize(new THREE.Vector3()), center = bb.getCenter(new THREE.Vector3());
    // the whole house is tall too: keep its top floor in the frame
    // ...and a narrow canvas (1024px with both side panels) needs it further away to fit sideways
    const dist = (allRef.current ? Math.max(size.x, size.z, size.y * 1.3) / Math.min(1, c.camera.aspect) : Math.max(size.x, size.z)) * 1.1;
    // same limits as 2D: "fit" distance, closer by MAX_ZOOM, further by 1 / MIN_ZOOM
    const fitDistance = dist * Math.hypot(0.35, 1.2, 0.85);
    c.controls.minDistance = fitDistance / MAX_ZOOM;
    c.controls.maxDistance = fitDistance / MIN_ZOOM;
    c.camera.position.set(center.x + dist * 0.35, center.y + dist * 1.2, center.z + dist * 0.85);
    c.controls.target.copy(center);
    c.controls.update();
  };
  /** The floor from its front edge, about 57° above the ground, the whole of it in the frame. */
  const overviewView = () => {
    const c = ctx.current;
    if (!c) return;
    const bb = new THREE.Box3().setFromObject(c.content);
    if (bb.isEmpty()) return;
    const size = bb.getSize(new THREE.Vector3()), center = bb.getCenter(new THREE.Vector3());
    const v = THREE.MathUtils.degToRad(c.camera.fov) / 2, hz = Math.atan(Math.tan(v) * c.camera.aspect);
    const el = THREE.MathUtils.degToRad(57);
    // what the camera has to frame: the width across, and the depth seen at an angle plus the wall height
    const across = size.x / 2 / Math.tan(hz), deep = (size.z * Math.sin(el) + size.y * Math.cos(el)) / 2 / Math.tan(v);
    const dist = Math.max(across, deep) * 1.12 + size.y;
    c.camera.position.set(center.x, center.y + dist * Math.sin(el), center.z + dist * Math.cos(el));
    c.controls.target.copy(center);
    c.controls.update();
  };
  const overviewRef = useRef(overview);
  const homeView = () => (overviewRef.current ? overviewView() : ceilingRef.current ? viewInside() : fitView());

  useEffect(() => {
    const el = mountRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    const quality0 = qualityRef.current;
    renderer.setPixelRatio(pixelRatioFor(quality0));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // film-like response: bright lamps roll off softly instead of clipping to flat white
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = LOOK.day.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(STAGE_BG);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    // soft reflections and bounce light on every surface: wood, fabric and paint stop looking like clay
    scene.environment = envMap;
    scene.environmentIntensity = LOOK.day.env;
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8178, LOOK.day.hemi);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff4e5, LOOK.day.sun);
    sun.position.set(6, 14, 8);
    // soft daylight shadows from walls and furniture; the frustum is fitted to the house when it is built
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    scene.add(sun.target);
    const content = new THREE.Group();
    scene.add(content);
    const ceilingGroup = new THREE.Group();
    scene.add(ceilingGroup);
    const camera = new THREE.PerspectiveCamera(50, el.clientWidth / Math.max(el.clientHeight, 1), 0.1, 500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.zoomSpeed = 0.6;
    const post = createPost(renderer, scene, camera, el.clientWidth, el.clientHeight);
    post.setSize(el.clientWidth, el.clientHeight, pixelRatioFor(quality0));
    const blob = blobShadow();
    scene.add(blob);
    ctx.current = { renderer, scene, camera, controls, content, ceiling: ceilingGroup, hemi, sun, post, quality: quality0, overview: false, blob, helper: null, marks: [], changeBoxes: [], compareMarks: null, roomMark: null, models: new Map() };
    fitKey.current = '';

    // Capture on the wrapper, ahead of OrbitControls on the canvas: same sensitivity as 2D, one step per frame.
    let wheelFrame = 0, wheelK = 1;
    const flushWheel = () => {
      wheelFrame = 0;
      const k = wheelK;
      wheelK = 1;
      if (ctx.current) dolly(ctx.current, k);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      wheelK *= wheelFactor(e);
      if (!wheelFrame) wheelFrame = requestAnimationFrame(flushWheel);
    };
    el.addEventListener('wheel', onWheel, { passive: false, capture: true });

    let down = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      let o: THREE.Object3D | null = ray.intersectObject(content, true).find((h) => h.object !== ctx.current?.roomMark)?.object ?? null;
      while (o && !o.userData.elementId) o = o.parent;
      const id = o?.userData.elementId as string | undefined;
      pickRef.current(id ? elsRef.current.find((x) => x.id === id) ?? null : null, { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey });
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    const ro = new ResizeObserver(() => {
      camera.aspect = el.clientWidth / Math.max(el.clientHeight, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
      post.setSize(el.clientWidth, el.clientHeight, renderer.getPixelRatio());
    });
    ro.observe(el);
    renderer.setAnimationLoop(() => { controls.update(); ctx.current?.helper?.update(); ctx.current?.marks.forEach((m) => m.update()); ctx.current?.changeBoxes.forEach((m) => m.update()); draw(); });

    return () => {
      el.removeEventListener('wheel', onWheel, { capture: true });
      cancelAnimationFrame(wheelFrame);
      renderer.setAnimationLoop(null);
      ro.disconnect();
      controls.dispose();
      disposeOwn(scene);
      // the textures too: material.dispose() leaves them on the GPU, and their decoded images stay in memory until
      // closed. Each 3D mount loads its own copies, so a few 2D/3D or compare switches ran the tab out of memory
      ctx.current?.models.forEach((p) => p.then((g) => g.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(disposeMaterial); }
      })).catch(() => undefined));
      post.dispose();
      scene.environment = null;
      envMap.dispose();
      // dispose() frees the GPU resources; no forceContextLoss(): Chrome counts every loss a page causes and, after a
      // few (2D/3D switches, StrictMode's double mount in dev), blocks WebGL for the page until it is reloaded
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, []);

  // Orbit: left drag rotates. Pan: left drag pans, right drag rotates.
  useEffect(() => {
    const c = ctx.current!;
    c.controls.mouseButtons = navMode === 'pan'
      ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    c.controls.touches = navMode === 'pan'
      ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE }
      : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  }, [navMode]);

  // What is drawn: one floor, or the whole house up to cutAbove. Picking another floor in the whole house draws nothing new.
  const buildKey = allFloors ? `all:${cutAbove ?? ''}` : cur?.id ?? '';
  useEffect(() => {
    const c = ctx.current!;
    let alive = true;
    // dispose before clear: switching floors, the whole house or the cut level must not leak geometry
    disposeOwn(c.content);
    c.content.clear();
    c.roomMark = null;
    const report = (id: string, issue: ModelIssue) => alive && setIssues((m) => (m[id] === issue ? m : { ...m, [id]: issue }));
    // from every floor of the version, also when one floor is shown: floor 2 alone still opens down its stairwell
    const holes = stairOpenings(floors), flights = stairFlights(floors);
    const add = (f: VersionFloor, y: number, slab?: number) => {
      const g = buildFloor(f, elements.filter((e) => e.floor_id === f.id), c.models, () => alive, report, slab, holes.get(f.id), flights.get(f.id), look);
      g.position.y = y;
      g.userData.floorId = f.id;
      c.content.add(g);
    };
    if (allFloors) {
      let y = 0, below: VersionFloor | null = null;
      for (const f of byLevel(floors)) {
        // the slab fills the gap between the walls below and this floor
        if (cutAbove == null || f.level <= cutAbove) add(f, y, below ? Math.max(0.08, storey(below) - below.scene_json.wall_height) : undefined);
        y += storey(f);
        below = f;
      }
    } else if (cur) add(cur, 0);
    // aim the sun at the house and size its shadow box to it
    if (c.content.children.length) {
      const bb = new THREE.Box3().setFromObject(c.content);
      const mid = bb.getCenter(new THREE.Vector3()), r = bb.getSize(new THREE.Vector3()).length() / 2 + 1;
      c.sun.target.position.copy(mid);
      c.sun.position.copy(mid).add(new THREE.Vector3(0.45, 1, 0.6).normalize().multiplyScalar(r * 2));
      const sc = c.sun.shadow.camera;
      sc.left = sc.bottom = -r; sc.right = sc.top = r; sc.near = 0.1; sc.far = r * 4;
      sc.updateProjectionMatrix();
    }
    // frame once per floor or once for the whole house; cutting floors away keeps the camera
    const fit = allFloors ? 'all' : cur?.id ?? '';
    if (c.content.children.length && fitKey.current !== fit) { homeView(); fitKey.current = fit; }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildKey, floors, elements, look]);

  // Quality: pixel ratio and whether the post chain runs; lamp shadows follow in applyLamps below.
  useEffect(() => {
    const c = ctx.current!;
    qualityRef.current = quality;
    if (c.quality === quality) return;
    c.quality = quality;
    const el = c.renderer.domElement.parentElement;
    c.renderer.setPixelRatio(pixelRatioFor(quality));
    if (el) { c.renderer.setSize(el.clientWidth, el.clientHeight); c.post.setSize(el.clientWidth, el.clientHeight, pixelRatioFor(quality)); }
  }, [quality]);

  useEffect(() => { applyLamps(ctx.current!, lights, cur?.id); }, [lights, cur, elements, buildKey, quality, look, overview]);

  // Overview: dark stage and the soft shadow under the building, sized to it; the camera moves only when switched on.
  const lastOverview = useRef(overview);
  useEffect(() => {
    const c = ctx.current!;
    c.overview = overview;
    const bb = new THREE.Box3().setFromObject(c.content);
    c.blob.visible = overview && !bb.isEmpty();
    if (c.blob.visible) {
      const size = bb.getSize(new THREE.Vector3()), mid = bb.getCenter(new THREE.Vector3());
      c.blob.scale.set(size.x * 1.35, size.z * 1.35, 1);
      c.blob.position.set(mid.x + size.x * 0.03, bb.min.y - 0.005, mid.z + size.z * 0.05);
    }
    applyLamps(c, lights, cur?.id);
    if (overview && !lastOverview.current) overviewView();
    lastOverview.current = overview;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview, buildKey, elements]);

  // Ceiling slab; fixtures with no height of their own hang from it.
  useEffect(() => {
    const c = ctx.current!;
    disposeOwn(c.ceiling);
    c.ceiling.children.forEach((o) => (o.userData.dispose as (() => void) | undefined)?.());
    c.ceiling.clear();
    const bounds = cur && wallBounds(cur);
    if (!cur) return;
    const top = ceilingHeight(cur.scene_json.wall_height, cur.floor_height_mm);
    // each floor's fixtures hang from its own walls; only the selected floor can have the ceiling lowered
    for (const g of c.content.children) {
      const f = floors.find((x) => x.id === g.userData.floorId);
      if (!f) continue;
      const y = ceiling && f.id === cur.id ? top : f.scene_json.wall_height;
      g.traverse((o) => { if (o.userData.ceilingDrop != null) o.position.y = y - o.userData.ceilingDrop; });
    }
    if (!ceiling || !bounds) return;
    // The underside gets almost no daylight from the scene's lights, so it carries its own glow; at night the lamps light it.
    const look = { emissive: '#f6f3ec', emissiveIntensity: lights ? 0.02 : 0.15 };
    // the stairwell of the floor above is open: the same hole as in that floor's slab, to see up through it
    const above = [...floors].sort((a, b) => a.level - b.level).find((f) => f.level > cur.level);
    const holes = above ? stairOpenings(floors).get(above.id) ?? [] : [];
    if (holes.length) {
      const rect = boxPoly({ minX: bounds.cx - bounds.w / 2, maxX: bounds.cx + bounds.w / 2, minY: bounds.cy - bounds.d / 2, maxY: bounds.cy + bounds.d / 2 });
      const slab = own(new THREE.Mesh(holedGeometry(rect, holesIn(holes, polyBox(rect)), 0.06), new THREE.MeshStandardMaterial({ color: '#f6f3ec', ...look })));
      slab.position.y = top;
      c.ceiling.add(slab);
      return;
    }
    const slab = box(bounds.w, 0.06, bounds.d, '#f6f3ec', look);
    slab.position.set(bounds.cx, top + 0.03, -bounds.cy);
    c.ceiling.add(slab);
  }, [ceiling, lights, cur, elements, floors, buildKey]);

  // Only when the switch itself changes: a data reload must not move the camera.
  const lastCeiling = useRef(ceiling);
  useEffect(() => {
    if (lastCeiling.current === ceiling) return;
    lastCeiling.current = ceiling;
    homeView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ceiling]);

  // Rooms the viewer cannot edit. In the scene, not in `content`: never picked, framed or exported.
  const dimKey = JSON.stringify(dimmed ?? []);
  useEffect(() => {
    const c = ctx.current!;
    const group = new THREE.Group();
    for (const b of JSON.parse(dimKey) as Pt[][]) {
      const geo = new THREE.ShapeGeometry(new THREE.Shape(b.map(([x, y]) => new THREE.Vector2(x, y))));
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: DIM_TINT, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
      mesh.position.y = 0.014;
      mesh.renderOrder = 1;
      group.add(mesh);
    }
    group.position.y = baseY;
    c.scene.add(group);
    return () => {
      c.scene.remove(group);
      group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    };
  }, [dimKey, baseY]);

  // Selected room: tint its floor and move the camera over it (only when the room changes).
  const roomKey = room?.key ?? null;
  const lastRoom = useRef<string | null>(null);
  useEffect(() => {
    const c = ctx.current!;
    if (c.roomMark) { c.content.remove(c.roomMark); disposeOwn(c.roomMark); c.roomMark = null; }
    if (!room) { lastRoom.current = null; return; }
    if (room.boundary) {
      const shape = new THREE.Shape(room.boundary.map(([x, y]) => new THREE.Vector2(x, y)));
      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);
      const mark = own(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: ROOM_TINT, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }))) as THREE.Mesh;
      mark.position.y = baseY + 0.012;
      mark.renderOrder = 2;
      c.content.add(mark);
      c.roomMark = mark;
    }
    if (lastRoom.current === room.key) return;
    lastRoom.current = room.key;
    if (ceilingRef.current) { viewInside(); return; }
    const pts = room.boundary ?? [room.center];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 3);
    const target = new THREE.Vector3(room.center[0], baseY + 0.8, -room.center[1]);
    const dist = span * 1.25;
    c.controls.target.copy(target);
    c.camera.position.set(target.x + dist * 0.35, target.y + dist * 1.1, target.z + dist * 0.8);
    c.controls.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomKey, elements, floorId, buildKey, baseY]);

  useEffect(() => {
    const c = ctx.current!;
    if (c.helper) { c.scene.remove(c.helper); c.helper.dispose(); c.helper = null; }
    let target: THREE.Object3D | undefined;
    c.content.traverse((o) => { if (o.userData.elementId === selectedId) target = o; });
    if (target) {
      c.helper = new THREE.BoxHelper(target, PICK_BOX);
      (c.helper.material as THREE.LineBasicMaterial).depthTest = false;
      c.helper.renderOrder = 999;
      c.scene.add(c.helper);
    }
  }, [selectedId, elements, floorId, buildKey]);

  // models load after the item is placed: the boxes follow them every frame, like the selection box
  const markKey = [...(highlightIds ?? [])].sort().join(',');
  useEffect(() => {
    const c = ctx.current!;
    const ids = new Set(markKey ? markKey.split(',') : []);
    c.content.traverse((o) => {
      if (!ids.has(o.userData.elementId)) return;
      const m = new THREE.BoxHelper(o, MARK_BOX);
      (m.material as THREE.LineBasicMaterial).depthTest = false;
      m.renderOrder = 998;
      c.scene.add(m);
      c.marks.push(m);
    });
    return () => {
      for (const m of c.marks) { c.scene.remove(m); m.dispose(); }
      c.marks = [];
    };
  }, [markKey, elements, floorId, buildKey]);

  // Compare: rebuilt when the changes, the floor or the items change; outlines follow models as they load (render loop)
  const changeKey = changes?.length ? JSON.stringify(changes) : '';
  useEffect(() => {
    const c = ctx.current!;
    const list: Change3D[] = changeKey ? JSON.parse(changeKey) : [];
    if (!list.length) return;
    const byId = new Map(list.filter((m) => m.toId && m.active).map((m) => [m.toId!, m]));
    c.content.traverse((o) => {
      const m = byId.get(o.userData.elementId);
      if (!m) return;
      const box = new THREE.BoxHelper(o, new THREE.Color(m.color));
      (box.material as THREE.LineBasicMaterial).depthTest = false;
      box.renderOrder = 998;
      c.scene.add(box);
      c.changeBoxes.push(box);
    });
    const g = changeMarks3d(list, baseRef.current);
    c.scene.add(g);
    c.compareMarks = g;
    return () => {
      c.compareMarks = null;
      for (const b of c.changeBoxes) { c.scene.remove(b); b.dispose(); }
      c.changeBoxes = [];
      c.scene.remove(g);
      disposeMarks3d(g);
    };
  }, [changeKey, elements, floorId, buildKey]);

  const download = (blob: Blob, name: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  useImperativeHandle(ref, () => ({
    resetView: homeView,
    zoomBy(k) { if (ctx.current) dolly(ctx.current, k); },
    focusAt(x, y) {
      const c = ctx.current;
      if (!c) return;
      const b = baseRef.current;
      c.controls.target.set(x, b + 0.8, -y);
      c.camera.position.set(x + 1.2, b + 3.4, -y + 2.4);
      c.controls.update();
    },
    focusItem(boxes, room) {
      const c = ctx.current;
      if (!c || !boxes.length) return;
      const { eye, target } = bestItemView(c, boxes, baseRef.current, room);
      c.controls.target.copy(target);
      c.camera.position.copy(eye);
      c.controls.update();
    },
    exportGlb() {
      const c = ctx.current!;
      const mark = c.roomMark;
      if (mark) c.content.remove(mark);
      new GLTFExporter().parse(c.content, (res) => download(new Blob([res as ArrayBuffer], { type: 'model/gltf-binary' }), `${fileName}.glb`),
        () => onExportError?.(), { binary: true });
      if (mark) c.content.add(mark);
    },
    savePng() {
      const c = ctx.current!;
      draw();
      c.renderer.domElement.toBlob((b) => b && download(b, `${fileName}.png`));
    },
  }));

  return (
    <div className="relative h-full w-full">
      <div ref={mountRef} className="h-full w-full touch-none overscroll-contain" />
      {(blocked > 0 || missing > 0) && (
        <div className="pointer-events-none absolute left-3 top-14 max-w-xs space-y-1 text-xs">
          {blocked > 0 && <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-rose-700 shadow-card">{t('scene.blocked', { n: blocked })}</p>}
          {missing > 0 && <p className="rounded-lg bg-accent-soft px-2.5 py-1.5 text-accent-text shadow-card">{t('scene.missing', { n: missing })}</p>}
        </div>
      )}
    </div>
  );
}
