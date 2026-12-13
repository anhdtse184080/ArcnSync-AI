import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Button, ErrorState } from '@/components/ui';
import { errorText, t } from '@/i18n';
import { STAGE_BG } from '@/features/design-workspace/view';

function disposeObject(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.geometry.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      for (const value of Object.values(mat)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      mat.dispose();
    }
  });
}

function frameModel(root: THREE.Object3D, camera: THREE.PerspectiveCamera, controls: OrbitControls) {
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) {
    camera.position.set(3, 2, 3);
    controls.target.set(0, 0, 0);
    controls.update();
    return;
  }
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.5);
  const fovRad = (camera.fov * Math.PI) / 180;
  const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.45;
  controls.target.copy(center);
  camera.position.set(center.x + dist * 0.65, center.y + dist * 0.45, center.z + dist * 0.85);
  camera.near = Math.max(maxDim / 1000, 0.01);
  camera.far = Math.max(maxDim * 50, 200);
  camera.updateProjectionMatrix();
  controls.minDistance = maxDim * 0.2;
  controls.maxDistance = maxDim * 8;
  controls.update();
}

/** Loads one .glb as a Blob (an authenticated API route or a static file); aborted when the preview closes. */
export type GlbLoader = (signal: AbortSignal) => Promise<Blob>;

export interface GlbPreviewProps {
  /** Identifies the model: a new key reloads it, a new `load` function with the same key does not. */
  modelKey: string;
  load: GlbLoader;
}

/**
 * Standalone Three.js GLB previewer (handover models, product models).
 * Loads the .glb through `load` into an object URL, loads it with GLTFLoader,
 * revokes the object URL once loaded/unmounted, and disposes WebGL resources on unmount.
 */
export function GlbPreviewCanvas({ modelKey, load }: GlbPreviewProps) {
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);
  const mountRef = useRef<HTMLDivElement>(null);
  const resetRef = useRef<(() => void) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setError('');
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    let alive = true;
    const ac = new AbortController();
    let objectUrl: string | null = null;
    let modelRoot: THREE.Object3D | null = null;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(el.clientWidth, Math.max(el.clientHeight, 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(STAGE_BG);
    // Metal surfaces (metalness ≈ 1, e.g. gold) only show what they reflect: without an environment they render black.
    // The environment goes on metal materials only, so the other models keep the lights' look and are not washed out.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(el.clientHeight, 1), 0.05, 500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    scene.add(new THREE.HemisphereLight('#ffffff', '#c7c2b8', 1.4));
    const keyLight = new THREE.DirectionalLight('#fffaf2', 1.4);
    keyLight.position.set(8, 14, 10);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight('#dce8ff', 0.6);
    fillLight.position.set(-8, 6, -8);
    scene.add(fillLight);

    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    });
    ro.observe(el);

    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(scene, camera);
    });

    void (async () => {
      try {
        const blob = await loadRef.current(ac.signal);
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(objectUrl);
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
        if (!alive) {
          disposeObject(gltf.scene);
          return;
        }
        modelRoot = gltf.scene;
        modelRoot.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
            if (mat instanceof THREE.MeshStandardMaterial && mat.metalness > 0.5 && !mat.envMap) {
              mat.envMap = envMap;
              mat.needsUpdate = true;
            }
          }
        });
        scene.add(modelRoot);
        frameModel(modelRoot, camera, controls);
        resetRef.current = () => { if (modelRoot) frameModel(modelRoot, camera, controls); };
        setLoading(false);
      } catch (e) {
        if (!alive || ac.signal.aborted) return;
        setError(errorText(e));
        setLoading(false);
      }
    })();

    return () => {
      alive = false;
      ac.abort();
      resetRef.current = null;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      renderer.setAnimationLoop(null);
      ro.disconnect();
      controls.dispose();
      if (modelRoot) disposeObject(modelRoot);
      envMap.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [modelKey, attempt]);

  return (
    <div className="space-y-2">
      <div className="relative h-[58vh] min-h-[320px] w-full overflow-hidden rounded-xl border border-line bg-stage">
        <div ref={mountRef} className="h-full w-full touch-none overscroll-contain" />
        {loading && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-stage/85 text-sm text-slate-600">
            <span aria-hidden className="h-5 w-5 animate-spin rounded-full border-2 border-brand border-r-transparent" />
            <span>{t('viewer.loading')}</span>
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface/95 p-6">
            <div className="w-full max-w-md">
              <ErrorState message={error} onRetry={retry} />
            </div>
          </div>
        )}
        {!loading && !error && (
          <div className="absolute right-3 top-3">
            <Button size="sm" onClick={() => resetRef.current?.()}>
              <RotateCcw aria-hidden className="h-3.5 w-3.5" />
              {t('viewer.resetView')}
            </Button>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">{t('viewer.controlsHint')}</p>
    </div>
  );
}
