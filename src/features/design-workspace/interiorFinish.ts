import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { insetPoly, LED_COLOR } from './renderQuality';
import type { StyleLook } from './styleLook';

type Pt = [number, number];

/**
 * Backdrop the plan does not carry: framed doors and windows, skirting, a faint paint texture on the walls, and LED
 * strips built into some furniture. Walls, doors and skirting follow the project's style only to set the scene: the
 * company sells furniture, so none of this is a product, a choice or a quotation line.
 * Coordinates: DXF metres, world z = -DXF y. Materials and textures are shared: three.js uploads them again if a floor
 * rebuild disposes them.
 */

interface Look {
  wall: string;
  /** Cloudy concrete instead of plain paint. */
  concrete?: boolean;
  /** Door casing, window lining and sill. */
  trim: MatKey;
  door: { leaf: MatKey; kind: 'grooved' | 'flush' | 'panels' | 'louvre'; slim?: boolean; pull: 'lever' | 'bar'; metal: MatKey };
  /** grid: glazing bars, panes about 40 cm. sill: the board under the window inside. */
  window: { frame: MatKey; face: number; grid?: boolean; sill: boolean };
  skirting: { mat: MatKey; h: number; d: number };
  floor: FloorKind;
}
const LOOKS: Record<StyleLook, Look> = {
  // warm limewash-like walls, light oak frames and skirting, oak door with vertical grooves
  japandi: {
    wall: '#ece4d8', trim: 'oak', door: { leaf: 'oak', kind: 'grooved', pull: 'lever', metal: 'metal' },
    window: { frame: 'frame', face: 0.045, sill: true }, skirting: { mat: 'oak', h: 0.09, d: 0.012 }, floor: 'oak',
  },
  // ivory walls, a flush white door in a slim frame, black aluminium, a dark shadow-gap line for skirting
  minimalist: {
    wall: '#f2efe9', trim: 'white', door: { leaf: 'flat', kind: 'flush', slim: true, pull: 'bar', metal: 'black' },
    window: { frame: 'black', face: 0.03, sill: false }, skirting: { mat: 'shadow', h: 0.04, d: 0.004 }, floor: 'porcelain',
  },
  // bright white walls, white panelled doors and windows, whitewashed planks
  scandinavian: {
    wall: '#f4f3ef', trim: 'flat', door: { leaf: 'flat', kind: 'panels', pull: 'lever', metal: 'metal' },
    window: { frame: 'flat', face: 0.045, sill: true }, skirting: { mat: 'flat', h: 0.1, d: 0.012 }, floor: 'ash',
  },
  // concrete walls and floor, black steel windows with glazing bars, dark wood doors in steel frames
  industrial: {
    wall: '#c3beb6', concrete: true, trim: 'black', door: { leaf: 'walnut', kind: 'grooved', slim: true, pull: 'bar', metal: 'black' },
    window: { frame: 'black', face: 0.035, grid: true, sill: false }, skirting: { mat: 'black', h: 0.06, d: 0.008 }, floor: 'concrete',
  },
  // cream-yellow walls, dark wood louvred doors and barred windows, patterned cement tiles (gạch bông), brass
  indochine: {
    wall: '#f0d9a4', trim: 'darkwood', door: { leaf: 'darkwood', kind: 'louvre', pull: 'lever', metal: 'brass' },
    window: { frame: 'darkwood', face: 0.05, grid: true, sill: true }, skirting: { mat: 'darkwood', h: 0.12, d: 0.015 }, floor: 'encaustic',
  },
  // pale grey walls, walnut veneer doors in slim black frames, marble, brass pulls
  contemporary: {
    wall: '#e8e6e2', trim: 'black', door: { leaf: 'walnut', kind: 'flush', slim: true, pull: 'bar', metal: 'brass' },
    window: { frame: 'black', face: 0.035, sill: false }, skirting: { mat: 'black', h: 0.06, d: 0.008 }, floor: 'marble',
  },
  default: {
    wall: '#ece6dc', trim: 'white', door: { leaf: 'oak', kind: 'grooved', pull: 'lever', metal: 'metal' },
    window: { frame: 'frame', face: 0.045, sill: true }, skirting: { mat: 'white', h: 0.09, d: 0.012 }, floor: 'oak',
  },
};

const own = (m: THREE.Object3D) => { m.userData.own = true; return m; };

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb: boolean) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Seeded so every load draws the same grain. */
function rand(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

let oakTex: THREE.CanvasTexture | null = null;
/** Light oak, straight vertical grain, no plank joints. */
function oakGrain() {
  if (oakTex) return oakTex;
  const r = rand(7);
  oakTex = canvas(256, 512, (g) => {
    g.fillStyle = '#c9a27a'; g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 90; i++) {
      const x = r() * 256, a = 0.04 + r() * 0.1;
      g.strokeStyle = r() > 0.5 ? `rgba(120,80,45,${a})` : `rgba(235,205,170,${a})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath(); g.moveTo(x, 0);
      g.bezierCurveTo(x + (r() - 0.5) * 10, 170, x + (r() - 0.5) * 10, 340, x + (r() - 0.5) * 6, 512);
      g.stroke();
    }
  }, true);
  return oakTex;
}

let paintTex: THREE.CanvasTexture | null = null;
/** Faint roller texture for painted walls, as a bump map: 1 tile ≈ 1 m of wall. */
function wallPaint() {
  if (paintTex) return paintTex;
  const r = rand(11);
  paintTex = canvas(256, 256, (g) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const v = 110 + Math.floor(r() * 40);
      g.fillStyle = `rgba(${v},${v},${v},0.35)`;
      g.beginPath(); g.arc(r() * 256, r() * 256, 0.6 + r() * 2.2, 0, Math.PI * 2); g.fill();
    }
  }, false);
  return paintTex;
}

let concreteTex: THREE.CanvasTexture | null = null;
/** Pale cloudy concrete, seamless, used tinted: walls take it through their colour, the floor as it is. */
function concrete() {
  if (concreteTex) return concreteTex;
  const r = rand(23);
  concreteTex = canvas(512, 512, (g) => {
    g.fillStyle = '#e4e2de'; g.fillRect(0, 0, 512, 512);
    clouds(g, r, 90, 40, 120, 0.05);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(60,58,55,${0.05 + r() * 0.12})`;
      g.beginPath(); g.arc(r() * 512, r() * 512, 0.4 + r() * 0.9, 0, Math.PI * 2); g.fill();
    }
  }, true);
  return concreteTex;
}

/** Soft light and dark clouds, wrapped round the edges so the tile repeats without a seam. */
function clouds(g: CanvasRenderingContext2D, r: () => number, count: number, min: number, max: number, strength: number) {
  for (let k = 0; k < count; k++) {
    const x = r() * 512, y = r() * 512, rad = min + r() * (max - min), a = strength * (0.4 + r() * 0.6);
    const tone = r() > 0.5 ? '255,255,250' : '95,90,84';
    for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) {
      const cx = x + dx, cy = y + dy;
      if (cx + rad < 0 || cx - rad > 512 || cy + rad < 0 || cy - rad > 512) continue;
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
      grad.addColorStop(0, `rgba(${tone},${a})`);
      grad.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = grad;
      g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
  }
}

/** The painted wall of a look: its colour, a faint roller texture, or concrete. */
export function wallMaterial(look: StyleLook) {
  const L = LOOKS[look];
  const m = new THREE.MeshStandardMaterial({ color: L.wall, roughness: 0.92 });
  m.bumpMap = wallPaint();
  m.bumpScale = 0.6;
  if (L.concrete) m.map = concrete();
  return m;
}

type MatKey = 'walnut' | 'darkwood' | 'brass' | 'black' | 'shadow' | 'white' | 'oak' | 'flat' | 'metal' | 'glass' | 'frame' | 'groove' | 'paper';
let mats: Record<MatKey, THREE.MeshStandardMaterial> | null = null;
function materials() {
  if (mats) return mats;
  mats = {
    // warm off-white like the walls, a touch lighter so frames and skirting read against them
    white: new THREE.MeshStandardMaterial({ color: '#f3eee6', roughness: 0.6 }),
    oak: new THREE.MeshStandardMaterial({ color: '#ffffff', map: oakGrain(), roughness: 0.55 }),
    flat: new THREE.MeshStandardMaterial({ color: '#f4f1ec', roughness: 0.45 }),
    metal: new THREE.MeshStandardMaterial({ color: '#2b2b2b', metalness: 0.8, roughness: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: '#dceef4', metalness: 0, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 1.5 }),
    frame: new THREE.MeshStandardMaterial({ color: '#4a4744', roughness: 0.5, metalness: 0.3 }),
    groove: new THREE.MeshStandardMaterial({ color: '#5a4632', roughness: 0.8 }),
    // the oak grain tinted: walnut veneer, and the near-black brown wood of Indochine
    walnut: new THREE.MeshStandardMaterial({ color: '#87766a', map: oakGrain(), roughness: 0.5 }),
    darkwood: new THREE.MeshStandardMaterial({ color: '#5c4c43', map: oakGrain(), roughness: 0.5 }),
    brass: new THREE.MeshStandardMaterial({ color: '#b08d57', metalness: 0.85, roughness: 0.35 }),
    // Minimalist: slim black window and balcony frames, the dark strip of a shadow-gap skirting and of the gap round a flush door
    black: new THREE.MeshStandardMaterial({ color: '#1f1f21', roughness: 0.45, metalness: 0.3 }),
    shadow: new THREE.MeshStandardMaterial({ color: '#2f2e2c', roughness: 0.9 }),
    // washi paper of a shoji: lets a little warm light through at night (applyLamps raises its glow)
    paper: new THREE.MeshStandardMaterial({ color: '#f3ede0', emissive: '#ffd6a0', emissiveIntensity: 0, roughness: 0.95, side: THREE.DoubleSide }),
  };
  return mats;
}

const part = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z = 0) => {
  const p = own(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)) as THREE.Mesh;
  p.position.set(x, y, z);
  p.castShadow = p.receiveShadow = true;
  return p;
};

type Bar = [w: number, h: number, d: number, x: number, y: number, z: number, tilt?: number];
/** Many small boxes of one material (louvres, glazing bars) as a single mesh: one draw call. tilt: round x, radians. */
function bars(list: Bar[], m: THREE.Material) {
  const geos = list.map(([w, h, d, x, y, z, tilt]) => {
    const b = new THREE.BoxGeometry(w, h, d);
    if (tilt) b.rotateX(tilt);
    return b.translate(x, y, z);
  });
  const p = own(new THREE.Mesh(mergeGeometries(geos), m)) as THREE.Mesh;
  geos.forEach((b) => b.dispose());
  p.castShadow = p.receiveShadow = true;
  return p;
}

/**
 * A door in its wall hole, local to the hole: x along the wall, y up from the floor, z across the wall.
 * Casing round the hole on both faces, or a slim flush frame; a 40 mm leaf; a lever or an upright bar. See LOOKS.
 */
export function door(width: number, height: number, wall: number, look: StyleLook, shoji = false) {
  const m = materials(), L = LOOKS[look], D = L.door;
  const trim = m[L.trim], leaf = m[D.leaf], metal = m[D.metal];
  const g = new THREE.Group();
  const slim = !!D.slim && !shoji;
  // slim: a thin frame 2 mm proud instead of a casing, so the door reads as a cut in the wall
  const C = slim ? 0.02 : 0.06, cd = wall + (slim ? 0.004 : 0.03); // casing width, depth (proud of each face)
  g.add(part(C, height, cd, trim, -width / 2 + C / 2, height / 2));
  g.add(part(C, height, cd, trim, width / 2 - C / 2, height / 2));
  g.add(part(width, C, cd, trim, 0, height - C / 2));
  const lw = width - 2 * C - 0.006, lh = height - C - 0.008, T = 0.04;
  if (shoji) {
    g.add(shojiLeaf(lw, lh, T));
    return g;
  }
  const y0 = 0.005, mid = y0 + lh / 2;
  if (D.kind === 'louvre') {
    // stiles, three rails, slanted slats above the middle rail and a solid panel below it
    const S = 0.09, iw = lw - 2 * S, rail = 0.95, from = rail + S / 2, to = y0 + lh - S;
    for (const s of [-1, 1]) g.add(part(S, lh, T, leaf, s * (lw - S) / 2, mid));
    for (const y of [y0 + S / 2, rail, y0 + lh - S / 2]) g.add(part(iw, S, T, leaf, 0, y));
    g.add(part(iw, rail - S * 1.5 - y0, T * 0.5, leaf, 0, (y0 + S + rail - S / 2) / 2));
    // a thin dark board behind the slats: from above or below one would look straight through them
    g.add(part(iw, to - from, 0.004, m.shadow, 0, (from + to) / 2));
    const n = Math.max(1, Math.round((to - from) / 0.05)), step = (to - from) / n;
    // each slat overlaps the next when seen from the front, so the door stays closed to the eye
    g.add(bars(Array.from({ length: n }, (_, i): Bar => [iw, step * 1.35, 0.008, 0, from + step * (i + 0.5), 0, 0.5]), leaf));
  } else {
    g.add(part(lw, lh, T, leaf, 0, mid));
  }
  // the shadow gap of a slim frame: a dark backing just bigger than the leaf shows as a thin dark line round it
  if (slim) g.add(part(lw + 0.008, lh + 0.004, T - 0.006, m.shadow, 0, lh / 2 + 0.003));
  if (D.kind === 'grooved') {
    for (const s of [-1, 1]) for (const f of [-1, 1]) g.add(part(0.006, lh - 0.3, 0.002, m.groove, s * lw / 6, mid, f * (T / 2 + 0.001)));
  } else if (D.kind === 'panels') {
    // two panels, upper and lower, each outlined by a raised moulding on both faces
    const M = 0.018, pw = lw - 0.24, list: Bar[] = [];
    for (const [a, b] of [[y0 + 0.14, 0.88], [1.1, y0 + lh - 0.14]]) for (const f of [-1, 1]) {
      const z = f * (T / 2 + 0.004), c = (a + b) / 2;
      for (const y of [a, b]) list.push([pw, M, 0.008, 0, y, z]);
      for (const s of [-1, 1]) list.push([M, b - a, 0.008, s * (pw - M) / 2, c, z]);
    }
    g.add(bars(list, leaf));
  }
  if (D.pull === 'bar') {
    // a slim upright bar pull on both faces
    const hx = lw / 2 - 0.07;
    for (const f of [-1, 1]) {
      g.add(part(0.014, 0.4, 0.014, metal, hx, 1.05, f * (T / 2 + 0.03)));
      for (const y of [0.9, 1.2]) g.add(part(0.01, 0.01, 0.026, metal, hx, y, f * (T / 2 + 0.013)));
    }
    return g;
  }
  const hx = lw / 2 - (D.kind === 'louvre' ? 0.045 : 0.08);
  for (const f of [-1, 1]) {
    g.add(part(0.05, 0.05, 0.008, metal, hx, 1.0, f * (T / 2 + 0.004)));
    g.add(part(0.13, 0.016, 0.016, metal, hx - 0.05, 1.0, f * (T / 2 + 0.03)));
    g.add(part(0.016, 0.016, 0.03, metal, hx, 1.0, f * (T / 2 + 0.017)));
  }
  return g;
}

/**
 * Shoji leaf: oak stiles and rails, a kumiko grid of thin bars over washi paper, a solid oak kick panel at the bottom,
 * a small recessed pull instead of a lever. Same local frame as door().
 */
function shojiLeaf(w: number, h: number, T: number) {
  const m = materials();
  const g = new THREE.Group();
  const S = 0.045, kick = 0.3, y0 = 0.005;
  g.add(part(S, h, T, m.oak, -w / 2 + S / 2, y0 + h / 2));
  g.add(part(S, h, T, m.oak, w / 2 - S / 2, y0 + h / 2));
  g.add(part(w, S, T, m.oak, 0, y0 + h - S / 2));
  g.add(part(w, kick, T, m.oak, 0, y0 + kick / 2));
  const iw = w - 2 * S, top = y0 + h - S, bottom = y0 + kick, ih = top - bottom;
  // a thin box, not a plane: the ambient occlusion pass sees a plane from its front only, so from behind the furniture
  // in the next room was drawn through the paper
  const paper = own(new THREE.Mesh(new THREE.BoxGeometry(iw, ih, 0.004), m.paper)) as THREE.Mesh;
  paper.position.set(0, bottom + ih / 2, 0);
  paper.userData.paper = true;
  paper.userData.noShadow = true;
  g.add(paper);
  // kumiko: 3 columns, rows about 28 cm apart, bars on both faces of the paper
  const B = 0.012, D = 0.012, rows = Math.max(3, Math.round(ih / 0.28));
  for (const f of [-1, 1]) {
    for (let i = 1; i < 3; i++) g.add(part(B, ih, D, m.oak, -iw / 2 + (iw * i) / 3, bottom + ih / 2, f * D / 2));
    for (let j = 1; j < rows; j++) g.add(part(iw, B, D, m.oak, 0, bottom + (ih * j) / rows, f * D / 2));
    g.add(part(0.025, 0.08, 0.004, m.groove, w / 2 - S - 0.06, 1.0, f * (T / 2 + 0.001)));
  }
  return g;
}

/**
 * A window in its wall hole, local to the hole like door(): slim dark frame, a mullion when wider than 0.9 m,
 * clear glass that picks up the environment, a sill board on each face (the plan does not say which side is the room).
 */
/** roomSides: local z sides (+1 / -1) that face a room and get an inner sill; the outside gets none. */
export function windowUnit(width: number, height: number, wall: number, look: StyleLook, roomSides: number[] = [1, -1]) {
  const m = materials();
  const g = new THREE.Group();
  const L = LOOKS[look], W = L.window;
  const F = W.face, fd = Math.min(0.07, wall), fm = m[W.frame];
  g.add(part(F, height, fd, fm, -width / 2 + F / 2, height / 2));
  g.add(part(F, height, fd, fm, width / 2 - F / 2, height / 2));
  g.add(part(width, F, fd, fm, 0, height - F / 2));
  g.add(part(width, F, fd, fm, 0, F / 2));
  if (width > 0.9) g.add(part(F * 0.8, height - 2 * F, fd, fm, 0, height / 2));
  if (W.grid) {
    // glazing bars between the frame and the mullion, panes about 40 cm
    const B = 0.018, iw = width - 2 * F, ih = height - 2 * F, list: Bar[] = [];
    const cols = Math.max(1, Math.round(iw / 0.4)), rows = Math.max(1, Math.round(ih / 0.4));
    for (let i = 1; i < cols; i++) if (!(width > 0.9 && i * 2 === cols)) list.push([B, ih, 0.03, -iw / 2 + (iw * i) / cols, height / 2, 0]);
    for (let j = 1; j < rows; j++) list.push([iw, B, 0.03, 0, F + (ih * j) / rows, 0]);
    if (list.length) g.add(bars(list, fm));
  }
  const glass = own(new THREE.Mesh(new THREE.BoxGeometry(width - 2 * F, height - 2 * F, 0.01), m.glass)) as THREE.Mesh;
  glass.position.set(0, height / 2, 0);
  glass.userData.noShadow = true;
  glass.userData.noAo = true;
  g.add(glass);
  // lining: the four faces of the hole boxed in the trim, wall deep, so no bare reveal or gap shows beside the frame
  const trim = m[L.trim], t = 0.018;
  g.add(part(t, height, wall, trim, -width / 2 + t / 2, height / 2));
  g.add(part(t, height, wall, trim, width / 2 - t / 2, height / 2));
  g.add(part(width, t, wall, trim, 0, height - t / 2));
  g.add(part(width, t, wall, trim, 0, t / 2));
  // inner sill (stool): on the bottom of the hole, a little proud of the room-side face and wider than the hole.
  // Without one the lining runs flush to the wall face.
  if (W.sill) for (const f of roomSides) g.add(part(width + 0.06, 0.025, 0.05, trim, 0, 0.0125, f * (wall / 2 + 0.025)));
  return g;
}

/**
 * Outline without the notches the room finder leaves at doors and windows: a short step out, a run, the same short
 * step back. The run is dropped and its two ends join, so the outline follows the wall face straight past the opening.
 */
export function dropNotches(loop: Pt[], depth: number): Pt[] {
  let l = loop.slice();
  const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
  for (let changed = true; changed && l.length > 4;) {
    changed = false;
    const n = l.length;
    for (let i = 0; i < n; i++) {
      const B = l[i], C = l[(i + 1) % n], D = l[(i + 2) % n], E = l[(i + 3) % n];
      const v1: Pt = [C[0] - B[0], C[1] - B[1]], v3: Pt = [E[0] - D[0], E[1] - D[1]], v2: Pt = [D[0] - C[0], D[1] - C[1]];
      const l1 = Math.hypot(...v1), l3 = Math.hypot(...v3), l2 = Math.hypot(...v2);
      if (!l1 || !l2 || l1 > depth || Math.abs(l1 - l3) > 1e-3 || Math.hypot(v1[0] + v3[0], v1[1] + v3[1]) > 1e-3) continue;
      if (Math.abs(v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2) > 0.05) continue; // the step must be square to the run
      const drop = new Set([(i + 1) % n, (i + 2) % n]);
      l = l.filter((_, k) => !drop.has(k));
      changed = true;
      break;
    }
  }
  // then the points left standing in the middle of a straight run
  return l.filter((p, i) => {
    const a = l[(i - 1 + l.length) % l.length], b = l[(i + 1) % l.length];
    if (near(a, p) || near(p, b)) return false;
    return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9;
  });
}

/** An opening as buildFloor knows it: centre, rotation (radians, DXF), width. */
export type Gap = { x: number; y: number; rotation: number; width: number };

/**
 * Skirting along the inside of every room outline, broken where a door stands; height and depth from LOOKS.
 */
export function skirting(rooms: { boundary?: Pt[] | null }[], doors: Gap[], wallThickness: number, look: StyleLook) {
  const m = materials();
  const { mat: key, h: H, d: D } = LOOKS[look].skirting, mat = m[key];
  const g = new THREE.Group();
  for (const r of rooms) {
    if (!r.boundary || r.boundary.length < 3) continue;
    // the room outline runs along the wall faces, with a small notch at every opening: take the notches out first
    const loop = insetPoly(dropNotches(r.boundary, wallThickness + 0.06), D / 2);
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) return;
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
      // doors on this edge: within a wall's reach of its line, as an interval along it
      const cuts = doors.flatMap((d) => {
        const dx = d.x - a[0], dy = d.y - a[1];
        const off = Math.abs(dx * uy - dy * ux), t = dx * ux + dy * uy;
        const along = Math.abs(Math.cos(d.rotation) * ux + Math.sin(d.rotation) * uy);
        return off < wallThickness + 0.05 && along > 0.9 ? [[t - d.width / 2, t + d.width / 2] as const] : [];
      }).sort((p, q) => p[0] - q[0]);
      let from = 0;
      const pieces: [number, number][] = [];
      for (const [s, e] of cuts) { if (s > from) pieces.push([from, Math.min(s, len)]); from = Math.max(from, e); }
      if (from < len) pieces.push([from, len]);
      for (let [s, e] of pieces) {
        if (e - s < 0.04) continue;
        // run on past a corner by half its depth so the two boards of a corner close it; never into a door
        if (s === 0) s -= D / 2;
        if (e === len) e += D / 2;
        const mid = (s + e) / 2;
        const p = own(new THREE.Mesh(new THREE.BoxGeometry(e - s, H, D), mat)) as THREE.Mesh;
        p.position.set(a[0] + ux * mid, H / 2, -(a[1] + uy * mid));
        p.rotation.y = Math.atan2(uy, ux);
        p.receiveShadow = true;
        g.add(p);
      }
    });
  }
  return g;
}

/**
 * Furniture that comes with built-in LED strips, by catalog category code. The catalog has no mirror or wall-shelf
 * category yet: add their codes here when it does.
 */
export const ACCENT_CATEGORIES = ['KITCHEN_WALL', 'TV_CONSOLE', 'BED'] as const;

let softTex: THREE.CanvasTexture | null = null;
/** Glow of a strip on the surface beside it: bright at the top edge, fading down and towards both ends, no hard border. */
function softWash() {
  if (softTex) return softTex;
  softTex = canvas(128, 128, (g) => {
    const img = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const v = Math.pow(1 - y / 127, 2.2);
      const e = Math.min(x, 127 - x) / 30, h = e >= 1 ? 1 : e * e * (3 - 2 * e);
      const i = (y * 128 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * v * h);
    }
    g.putImageData(img, 0, 0);
  }, true);
  softTex.wrapS = softTex.wrapT = THREE.ClampToEdgeWrapping;
  return softTex;
}

let accentMats: { strip: THREE.MeshStandardMaterial; wash: THREE.MeshBasicMaterial } | null = null;
function accentMaterials() {
  if (accentMats) return accentMats;
  accentMats = {
    strip: new THREE.MeshStandardMaterial({ color: '#000000', emissive: LED_COLOR, emissiveIntensity: 1.6 }),
    // the light the strip throws on the wall or floor next to it: no real light, the shader's light count stays low
    wash: new THREE.MeshBasicMaterial({ color: LED_COLOR, map: softWash(), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  };
  return accentMats;
}

/**
 * LED strips of one piece of furniture, in the item's own frame (x = width, y up from its base, z = depth, centred).
 * back: +1 or -1, the side of z facing the wall. Hidden: applyLamps shows them at night only.
 * - KITCHEN_WALL: strip under the front edge, light washing down the splashback.
 * - TV_CONSOLE: a glow on the floor from under the console (the strip itself stays out of sight).
 * - BED: strip behind the top of a tall headboard, light washing up the wall.
 */
export function furnitureLeds(code: string | undefined, w: number, h: number, d: number, back: 1 | -1) {
  if (!code || !(ACCENT_CATEGORIES as readonly string[]).includes(code)) return null;
  const { strip, wash } = accentMaterials();
  const g = new THREE.Group();
  g.visible = false;
  g.userData.accent = true;
  const add = (o: THREE.Mesh) => { o.userData.noShadow = o.userData.noAo = true; o.renderOrder = 3; g.add(own(o)); return o; };
  if (code === 'KITCHEN_WALL') {
    add(new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, 0.012, 0.02), strip)).position.set(0, -0.008, -back * (d / 2 - 0.05));
    const p = add(new THREE.Mesh(new THREE.PlaneGeometry(w - 0.04, 0.55), wash));
    p.position.set(0, -0.275, back * (d / 2 - 0.005));
  } else if (code === 'TV_CONSOLE') {
    // no visible strip: under a console on legs it read as a bar floating over the floor. Only its glow shows,
    // starting under the console and no wider than it.
    const p = add(new THREE.Mesh(new THREE.PlaneGeometry(Math.max(w - 0.15, 0.2), 0.45), wash));
    // flat on the floor, bright edge under the console
    p.rotation.x = -Math.PI / 2;
    p.rotation.z = back > 0 ? Math.PI : 0;
    p.position.set(0, 0.004, -back * (d / 2 - 0.1));
  } else if (code === 'BED') {
    if (h < 0.9) return null; // a low bed has no headboard to hide a strip behind
    add(new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 0.012, 0.02), strip)).position.set(0, h - 0.03, back * (d / 2 + 0.02));
    const p = add(new THREE.Mesh(new THREE.PlaneGeometry(w, 0.7), wash));
    p.scale.y = -1; // bright at the bottom, fading up the wall
    p.position.set(0, h + 0.3, back * (d / 2 + 0.035));
  }
  return g;
}

let tileTex: THREE.CanvasTexture | null = null;
/**
 * Minimalist floor: large 600 x 1200 mm porcelain tiles in a pale warm grey, hairline joints, a faint cloud in each
 * tile. One canvas = 1.2 m x 1.2 m of floor (two tiles side by side), like the oak planks.
 */
function porcelain(): THREE.CanvasTexture {
  if (tileTex) return tileTex;
  tileTex = canvas(512, 512, (g) => {
    const r = rand(7);
    for (let i = 0; i < 2; i++) {
      const x0 = i * 256;
      const base = 214 + Math.round(r() * 6);
      g.fillStyle = `rgb(${base},${base - 4},${base - 10})`;
      g.fillRect(x0, 0, 256, 512);
      for (let k = 0; k < 40; k++) {
        const cx = x0 + r() * 256, cy = r() * 512, rad = 20 + r() * 70;
        const grad = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
        const a = 0.025 + r() * 0.03, light = r() > 0.5;
        grad.addColorStop(0, light ? `rgba(255,255,250,${a})` : `rgba(120,110,100,${a})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      }
    }
    // hairline joints, a little darker than the tile
    g.fillStyle = 'rgba(120,112,104,0.55)';
    g.fillRect(0, 0, 512, 1.5);
    g.fillRect(0, 0, 1.5, 512);
    g.fillRect(255.25, 0, 1.5, 512);
  }, true);
  tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
  return tileTex;
}

type FloorKind = 'oak' | 'ash' | 'porcelain' | 'marble' | 'concrete' | 'encaustic';

const floorTex: Partial<Record<FloorKind, THREE.CanvasTexture>> = {};
/** Planks, 8 rows over 1.2 m, staggered joints. tone: [red, green, blue] of the palest plank. */
function planks([R, G, B]: [number, number, number], grain: string, joint: string) {
  return canvas(512, 512, (g) => {
    const rows = 8, h = 512 / rows;
    for (let r = 0; r < rows; r++) {
      let x = -((r * 173) % 300);
      while (x < 512) {
        const len = 220 + ((r * 97 + Math.floor(x)) % 160), dark = 21 - ((r * 31 + Math.floor(x / 7)) % 22);
        g.fillStyle = `rgb(${R - dark},${G - dark},${B - dark})`;
        g.fillRect(x, r * h, len, h);
        g.strokeStyle = grain; g.lineWidth = 1;
        for (let k = 0; k < 6; k++) { g.beginPath(); const y = r * h + 6 + k * (h - 12) / 5; g.moveTo(x, y); g.bezierCurveTo(x + len / 3, y + 3, x + 2 * len / 3, y - 3, x + len, y); g.stroke(); }
        g.fillStyle = joint; g.fillRect(x, r * h, 2, h);
        x += len;
      }
      g.fillStyle = joint; g.fillRect(0, r * h, 512, 2);
    }
  }, true);
}

/** Polished marble, two 600 x 1200 tiles: white with soft grey veins that stop at the joint. */
function marble() {
  const r = rand(31);
  return canvas(512, 512, (g) => {
    g.fillStyle = '#e9e7e4'; g.fillRect(0, 0, 512, 512);
    clouds(g, r, 50, 40, 130, 0.06);
    for (let i = 0; i < 2; i++) {
      g.save();
      g.beginPath(); g.rect(i * 256, 0, 256, 512); g.clip();
      for (let k = 0; k < 4; k++) {
        let x = i * 256 + r() * 256, y = -10;
        const lean = 40 + r() * 50;
        g.strokeStyle = `rgba(120,116,112,${0.2 + r() * 0.25})`; g.lineWidth = 1 + r() * 3.5;
        g.beginPath(); g.moveTo(x, y);
        while (y < 520) { x += (r() - 0.35) * lean; y += 18 + r() * 30; g.lineTo(x, y); }
        g.stroke();
      }
      g.restore();
    }
    g.fillStyle = 'rgba(120,115,110,0.5)';
    g.fillRect(0, 0, 512, 1.5); g.fillRect(0, 0, 1.5, 512); g.fillRect(255.25, 0, 1.5, 512);
  }, true);
}

/** Gạch bông: four 200 mm cement tiles, quarter rings that meet into circles and an eight-petal flower in each tile. */
function encaustic() {
  return canvas(512, 512, (g) => {
    const T = 256;
    for (const tx of [0, 1]) for (const ty of [0, 1]) {
      g.save();
      g.translate(tx * T, ty * T);
      g.beginPath(); g.rect(0, 0, T, T); g.clip();
      g.fillStyle = '#e6dcc3'; g.fillRect(0, 0, T, T);
      for (const [cx, cy] of [[0, 0], [T, 0], [0, T], [T, T]]) {
        for (const [rad, c] of [[104, '#8fa39a'], [94, '#e6dcc3'], [72, '#cdb07c'], [64, '#e6dcc3'], [30, '#8fa39a']] as const) {
          g.fillStyle = c; g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.fill();
        }
      }
      g.translate(T / 2, T / 2);
      for (let k = 0; k < 8; k++) {
        g.fillStyle = k % 2 ? '#cdb07c' : '#8fa39a';
        g.beginPath(); g.ellipse(0, -34, 11, 28, 0, 0, Math.PI * 2); g.fill();
        g.rotate(Math.PI / 4);
      }
      g.fillStyle = '#a8735a'; g.beginPath(); g.arc(0, 0, 13, 0, Math.PI * 2); g.fill();
      g.restore();
      g.strokeStyle = 'rgba(90,80,65,0.5)'; g.lineWidth = 2;
      g.strokeRect(tx * T, ty * T, T, T);
    }
  }, true);
}

const FLOORS: Record<FloorKind, { draw: () => THREE.CanvasTexture; size: number; roughness: number }> = {
  oak: { draw: () => planks([227, 199, 159], 'rgba(90,60,30,0.10)', 'rgba(70,45,20,0.32)'), size: 1.2, roughness: 0.6 },
  ash: { draw: () => planks([226, 203, 170], 'rgba(120,90,60,0.10)', 'rgba(100,75,50,0.28)'), size: 1.2, roughness: 0.65 },
  porcelain: { draw: porcelain, size: 1.2, roughness: 0.4 },
  marble: { draw: marble, size: 1.2, roughness: 0.22 },
  concrete: { draw: concrete, size: 2.4, roughness: 0.45 },
  encaustic: { draw: encaustic, size: 0.4, roughness: 0.55 },
};

/** Floor of a look: its texture (shared, clone before setting a repeat), the metres one tile of it covers, roughness. */
export function floorOf(look: StyleLook) {
  const kind = LOOKS[look].floor, { draw, size, roughness } = FLOORS[kind];
  let map = floorTex[kind];
  if (!map) {
    map = floorTex[kind] = draw();
    map.anisotropy = 8; // small patterns and joints stay sharp at a low angle
  }
  return { map, size, roughness, color: kind === 'concrete' ? '#b4b0a9' : '#ffffff' };
}
