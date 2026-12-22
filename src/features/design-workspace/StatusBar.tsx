import type { ReactNode } from 'react';
import { ArrowRight, WandSparkles } from 'lucide-react';
import { Button, StatusChip } from '@/components/ui';
import { t } from '@/i18n';

/**
 * Bottom bar of the workspace: the product-selection progress (left) and the drafts and saving (right). The page renders
 * it only when one of them has something; the step hint lives in the top bar.
 */
export function StatusBar({ progress, drafts }: { progress?: ReactNode; drafts?: ReactNode }) {
  return (
    <footer aria-label={t('ws.statusBar')}
      className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line bg-surface px-3 py-1.5 lg:px-4">
      {progress && <div className="flex shrink-0 items-center">{progress}</div>}
      {drafts && <div className="ml-auto flex min-w-0 items-center gap-2">{drafts}</div>}
    </footer>
  );
}

/** "Selected x/y", a thin bar that grows as items get a product, a way to the next one without, and one button that fills the rest. */
export function SelectionProgress({ done, total, onNext, onFill, filling }: { done: number; total: number; onNext: () => void; onFill: () => void; filling: boolean }) {
  const label = t('ws.progressChosen', { done, total });
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium tabular-nums text-ink-2">{label}</span>
        <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-1 w-32 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-brand transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${(done / total) * 100}%` }} />
        </div>
      </div>
      {done === total ? <StatusChip tone="green" label={t('ws.allChosen')} size="sm" /> : (
        <>
          <Button size="sm" onClick={onFill} loading={filling} title={t('ws.fillHint')}>
            {!filling && <WandSparkles aria-hidden className="h-4 w-4" />}{t('ws.fillRest', { n: total - done })}
          </Button>
          <Button size="sm" variant="ghost" onClick={onNext} disabled={filling}>{t('ws.nextUnchosen')}<ArrowRight aria-hidden className="h-4 w-4" /></Button>
        </>
      )}
    </div>
  );
}
