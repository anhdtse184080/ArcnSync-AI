import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Pt } from './types';

/**
 * Render quality of the 3D view. High: ambient occlusion in the corners, bloom on the lit fixtures, shadows from the
 * night lamps, full screen resolution. Low: plain render at pixel ratio 1, for weak laptops and projectors.
 */
export type RenderQuality = 'high' | 'low';

/** Day and night settings of the renderer and the scene's light, in one place so they are tuned together. */
export const LOOK = {
  day: { exposure: 0.95, env: 0.5, hemi: 0.5, sun: 1.5, bloom: 0 },
  night: { exposure: 0.8, env: 0.18, hemi: 0.08, sun: 0.03, bloom: 0.3 },
} as const;

export const pixelRatioFor = (q: RenderQuality) => (q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1);

export interface Post {
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  gtao: GTAOPass;
  setSize(w: number, h: number, pixelRatio: number): void;
  dispose(): void;
}

/** Layer of the lamp models: the mask below draws only these. */
export const LAMP_LAYER = 5;

/**
 * Lamps are left out of the ambient occlusion (a lit one printed a black halo on the ceiling). The AO of what is behind
 * them would then be drawn over them, such as the dark line where a wall meets the ceiling: this wipes the AO where a
 * lamp is in front, just before it is blended in.
 */
function maskLamps(gtao: GTAOPass, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const white = new THREE.ShaderMaterial({
    uniforms: { tDepth: { value: (gtao as unknown as { normalRenderTarget: THREE.WebGLRenderTarget }).normalRenderTarget.depthTexture } },
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDepth;
      void main() {
        if (texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r < gl_FragCoord.z) discard;
        gl_FragColor = vec4(1.0);
      }`,
    side: THREE.DoubleSide, depthTest: false, depthWrite: false,
  });
  type Pass = (renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget | null, color?: number, alpha?: number) => void;
  const inner = gtao as unknown as { _renderPass: Pass; blendMaterial: THREE.Material };
  const renderPass = inner._renderPass.bind(gtao);
  inner._renderPass = (renderer, material, target, color, alpha) => {
    if (material === inner.blendMaterial) {
      const lamps: THREE.Object3D[] = [];
      scene.traverse((o) => { if (o.userData.lampModel && !o.visible) lamps.push(o); });
      lamps.forEach((o) => { o.visible = true; });
      const layers = camera.layers.mask, auto = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate;
      camera.layers.set(LAMP_LAYER);
      renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false;
      const background = scene.background; // a colour background clears the target, whatever autoClear says
      scene.background = null;
      scene.overrideMaterial = white;
      renderer.setRenderTarget(gtao.pdRenderTarget);
      renderer.render(scene, camera);
      scene.overrideMaterial = null;
      scene.background = background;
      renderer.shadowMap.autoUpdate = shadows;
      renderer.autoClear = auto;
      camera.layers.mask = layers;
      lamps.forEach((o) => { o.visible = false; });
    }
    renderPass(renderer, material, target, color, alpha);
  };
  return white;
}

/** RenderPass → GTAO (contact shadows in corners and under furniture) → bloom (glowing fixtures) → tone mapping + sRGB. */
export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, w: number, h: number): Post {
  // half float keeps the lamps' HDR values for the bloom; 4 samples keep the edges smooth (the canvas MSAA is bypassed)
  const target = new THREE.WebGLRenderTarget(Math.max(w, 1), Math.max(h, 1), { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, Math.max(w, 1), Math.max(h, 1));
  gtao.blendIntensity = 1;
  gtao.updateGtaoMaterial({ radius: 0.25, distanceExponent: 1.5, thickness: 1, scale: 1, samples: 24 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  // see-through overlays (glass, LED glow) would print their outline into the AO's depth and normals: hidden from it
  const aoRender = gtao.render.bind(gtao);
  gtao.render = (...args: Parameters<GTAOPass['render']>) => {
    const hidden: THREE.Object3D[] = [];
    scene.traverseVisible((o) => { if (o.userData.noAo) hidden.push(o); });
    hidden.forEach((o) => { o.visible = false; });
    aoRender(...args);
    hidden.forEach((o) => { o.visible = true; });
  };
  const mask = maskLamps(gtao, scene, camera);
  composer.addPass(gtao);
  const bloom = new UnrealBloomPass(new THREE.Vector2(Math.max(w, 1), Math.max(h, 1)), LOOK.day.bloom, 0.3, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  return {
    composer,
    bloom,
    gtao,
    setSize(width, height, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(Math.max(width, 1), Math.max(height, 1));
    },
    dispose() {
      mask.dispose();
      gtao.dispose();
      bloom.dispose();
      composer.dispose();
    },
  };
}

export const LED_COLOR = '#ffcf8a';
let washTex: THREE.CanvasTexture | null = null;
/** Vertical fade, bright at the top: the light an LED strip throws on the surface next to it. */
export function washTexture() {
  if (washTex) return washTex;
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128;
  const g = cv.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 128);
  washTex = new THREE.CanvasTexture(cv);
  washTex.colorSpace = THREE.SRGBColorSpace;
  return washTex;
}

const areaOf = (l: Pt[]) => l.reduce((acc, a, i) => acc + (a[0] * l[(i + 1) % l.length][1] - a[1] * l[(i + 1) % l.length][0]), 0) / 2;

/** The outline moved `d` metres inwards (each edge shifted, neighbours intersected). Collinear corners keep the shift. */
export function insetPoly(poly: Pt[], d: number): Pt[] {
  const l = areaOf(poly) >= 0 ? poly : [...poly].reverse();
  const n = l.length;
  // inward normal of a CCW outline is the left of each edge
  const lines = l.map((a, i) => {
    const b = l[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    return { p: [a[0] + nx * d, a[1] + ny * d] as Pt, u: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] as Pt };
  });
  return lines.map((cur, i) => {
    const prev = lines[(i - 1 + n) % n];
    const den = prev.u[0] * cur.u[1] - prev.u[1] * cur.u[0];
    if (Math.abs(den) < 1e-9) return cur.p;
    const t = ((cur.p[0] - prev.p[0]) * cur.u[1] - (cur.p[1] - prev.p[1]) * cur.u[0]) / den;
    return [prev.p[0] + prev.u[0] * t, prev.p[1] + prev.u[1] * t] as Pt;
  });
}
