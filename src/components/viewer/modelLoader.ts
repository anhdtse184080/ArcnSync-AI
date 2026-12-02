import { t } from '@/i18n';
import { fetchApiBlob } from '@/services/authService';
import type { GlbLoader } from './GlbPreviewCanvas';

/** Static files the frontend ships (category placeholders): public, fetched without a token. */
const isStaticModel = (path: string) => path.startsWith('/models/');

/** Loader for a model path: an API route (Bearer token) or a static placeholder. */
export function modelLoader(path: string): GlbLoader {
  if (!isStaticModel(path)) return (signal) => fetchApiBlob(path, signal);
  return async (signal) => {
    const res = await fetch(path, { signal });
    if (!res.ok) throw new Error(t('scene.loadFailed'));
    return res.blob();
  };
}
