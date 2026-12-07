import { Maximize, Minus, Plus } from 'lucide-react';
import { t } from '@/i18n';
import { ribbonBtn } from './wsClasses';
import type { Floor } from './types';

const floating = 'pointer-events-auto rounded-lg border border-line bg-surface/95 shadow-float backdrop-blur-sm';

/** Zoom out / in / Fit, floating at the canvas' bottom-right (shortcuts − + 0). */
export function ZoomControls({ onZoomIn, onZoomOut, onFit }: { onZoomIn: () => void; onZoomOut: () => void; onFit: () => void }) {
  return (
    <div role="group" aria-label={t('ws.zoomControls')} className={`flex items-center gap-0.5 p-0.5 ${floating}`}>
      <button type="button" onClick={onZoomOut} aria-label={t('ws.zoomOut')} title={t('ws.zoomOutHint')} aria-keyshortcuts="-" className={ribbonBtn()}><Minus aria-hidden className="h-4 w-4" /></button>
      <button type="button" onClick={onZoomIn} aria-label={t('ws.zoomIn')} title={t('ws.zoomInHint')} aria-keyshortcuts="+" className={ribbonBtn()}><Plus aria-hidden className="h-4 w-4" /></button>
      <button type="button" onClick={onFit} aria-label={t('ws.fit')} title={t('ws.fitHint')} aria-keyshortcuts="0" className={ribbonBtn()}><Maximize aria-hidden className="h-4 w-4" /></button>
    </div>
  );
}

/** Floors of the version, floating at the canvas' top-left; only when there is more than one. Same action as the tree. */
export function FloorSwitcher({ floors, floorId, onFloor }: { floors: readonly Floor[]; floorId: string; onFloor: (id: string) => void }) {
  if (floors.length < 2) return null;
  const sorted = [...floors].sort((a, b) => a.level - b.level);
  return (
    <div role="radiogroup" aria-label={t('ws.floorSwitcher')} className={`flex max-w-full items-center gap-0.5 overflow-x-auto p-0.5 ${floating}`}>
      {sorted.map((f) => {
        const on = f.id === floorId;
        return (
          <button key={f.id} type="button" role="radio" aria-checked={on} onClick={() => onFloor(f.id)} title={f.name}
            className={`${ribbonBtn(on)} max-w-[10rem] px-2.5`}><span className="truncate">{f.name}</span></button>
        );
      })}
    </div>
  );
}
