import * as THREE from 'three';
import type { Change3D } from './compareMarks';
import { MOVE_COLOR } from './logic';

/** Floor marks sit just over the floor and are drawn over everything, like the selection box. */
const LIFT = 0.02;
const ORDER = 997;
const STRIP = 0.035;

const flat = (shape: THREE.Shape, color: string, opacity = 0.95) => {
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, side: THREE.DoubleSide }));
  // shapes are drawn in plan coordinates: x stays x, plan y becomes -z once laid flat
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = ORDER;
  return m;
};

/** A dashed-free arrow from a to b in plan metres, head at b. */
function arrowShape(a: { x: number; y: number }, b: { x: number; y: number }, stopShort: number) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  const end = Math.max(len - stopShort, len * 0.5), head = Math.min(0.22, end * 0.45), w = STRIP / 2, hw = 0.11;
  const p = (along: number, side: number) => new THREE.Vector2(a.x + ux * along + nx * side, a.y + uy * along + ny * side);
  return new THREE.Shape([p(0, w), p(end - head, w), p(end - head, hw), p(end, 0), p(end - head, -hw), p(end - head, -w), p(0, -w)]);
}

/** Arc around (x, y) from the item's old front to its new one, with a head at the end. Angles: rotation_deg. */
function arcShape(x: number, y: number, fromDeg: number, toDeg: number, r: number) {
  const d = ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  // front of a block is its -Y side: at rotation θ it points at angle θ - 90°
  const a0 = ((fromDeg - 90) * Math.PI) / 180, span = (d * Math.PI) / 180, s = Math.sign(d) || 1;
  const headSpan = Math.min(Math.abs(span) * 0.4, 0.28 / r) * s, a1 = a0 + span - headSpan;
  const sh = new THREE.Shape();
  sh.absarc(x, y, r + STRIP / 2, a0, a1, s < 0);
  const tip = a0 + span, hw = 0.11;
  sh.lineTo(x + Math.cos(a1) * (r + hw), y + Math.sin(a1) * (r + hw));
  sh.lineTo(x + Math.cos(tip) * r, y + Math.sin(tip) * r);
  sh.lineTo(x + Math.cos(a1) * (r - hw), y + Math.sin(a1) * (r - hw));
  sh.absarc(x, y, r - STRIP / 2, a1, a0, s > 0);
  return sh;
}

/** The number in a coloured disc, then the label, on a white pill: a sprite that always faces the camera. */
function badge(n: number, label: string, color: string, active: boolean, dim = false) {
  const px = 64, font = `500 ${px * 0.44}px system-ui, sans-serif`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const textW = label ? probe.measureText(label).width + px * 0.45 : 0;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(px + textW + 8);
  cv.height = px + 8;
  const g = cv.getContext('2d')!;
  const r = px / 2;
  if (label) {
    g.fillStyle = 'rgba(255,255,255,0.94)';
    g.beginPath();
    g.roundRect(4, 4, cv.width - 8, px, r);
    g.fill();
  }
  g.fillStyle = color;
  g.beginPath();
  g.arc(4 + r, 4 + r, r, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#fff';
  g.stroke();
  g.fillStyle = '#fff';
  g.font = `700 ${px * 0.55}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 4 + r, 4 + r + 1);
  if (label) {
    g.fillStyle = '#2b3445';
    g.font = font;
    g.textAlign = 'left';
    g.fillText(label, 4 + px + px * 0.15, 4 + r + 1);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  // same size on screen however far the camera is: readable in the overview and up close
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false, transparent: true, opacity: dim ? 0.4 : 1, sizeAttenuation: false }));
  const hgt = active ? 0.032 : 0.028;
  sp.scale.set((hgt * cv.width) / cv.height, hgt, 1);
  sp.renderOrder = ORDER + (active ? 3 : 2);
  return sp;
}

/**
 * Compare in 3D: everything a change list row means, on the floor at height base: an outline is added by the caller
 * (it follows the model as it loads); here the old place as a faint block, an arrow on the floor for a move, an arc for a
 * turn, and the numbered label floating over the item. Outside `content`, so exports never carry it.
 */
export function changeMarks3d(changes: Change3D[], base: number) {
  const g = new THREE.Group();
  g.userData.compare = true;
  const y = base + LIFT;
  for (const c of changes) {
    if (c.ghost) {
      const { x, y: gy, z, rot, w, d, h } = c.ghost;
      const geo = new THREE.BoxGeometry(w, h, d);
      const box = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c.color, transparent: true, opacity: 0.16, depthWrite: false }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: c.color, transparent: true, opacity: 0.8, depthTest: false }));
      for (const o of [box, edges]) {
        o.position.set(x, base + z + h / 2, -gy);
        o.rotation.y = (rot * Math.PI) / 180;
        o.renderOrder = ORDER;
        g.add(o);
      }
    }
    // arrows and arcs on the picked change only: they are drawn over the walls and would look like the next room's
    if (c.active && c.from && Math.hypot(c.at.x - c.from.x, c.at.y - c.from.y) > 0.05) {
      const m = flat(arrowShape(c.from, c.at, 0.12), MOVE_COLOR);
      m.position.y = y;
      g.add(m);
    }
    if (c.active && c.turn && Math.abs(((((c.turn.to - c.turn.from) % 360) + 540) % 360) - 180) >= 0.5) {
      const m = flat(arcShape(c.at.x, c.at.y, c.turn.from, c.turn.to, c.turn.r + 0.15), MOVE_COLOR);
      m.position.y = y + 0.002;
      g.add(m);
    }
    const sp = badge(c.n, c.label, c.color, c.active, c.dim);
    sp.position.set(c.at.x, base + c.top + (c.top > 2.2 ? 0.1 : 0.3), -c.at.y);
    g.add(sp);
  }
  return g;
}

/** Frees what changeMarks3d made. */
export function disposeMarks3d(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
    if (mat) { mat.map?.dispose(); mat.dispose(); }
  });
}
