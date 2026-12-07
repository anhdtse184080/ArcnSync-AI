import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Box, ImageOff, Undo2 } from 'lucide-react';
import { Button, EmptyState, ErrorState, Input, Skeleton, StatusChip } from '@/components/ui';
import { ModelViewerDialog } from '@/components/viewer';
import { errorText, t } from '@/i18n';
import { fetchBlobUrl } from '@/services/authService';
import { designApi } from './designApi';
import { elementCategory, elementName, formatVnd, isDiscontinuedItem, isNotChosenItem, isQuietOptionsError, isUnknownItem, itemChoice, productSize } from './logic';
import type { DesignElement, Product, ProductOption, Role } from './types';

/** Model of one product for this item, through the project-scoped route (the homeowner may use it). */
const productModelPath = (elementId: string, p: Pick<Product, 'id' | 'model_3d_url'>) =>
  p.model_3d_url ? designApi.elementModelPath(elementId, p.id) : null;

interface ViewerState { title: string; path: string; sample: boolean }

/** Small "3D" button over a product card: opens the model viewer. */
function View3dButton({ label, onClick, className = '' }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className={`inline-flex items-center gap-1 rounded-md border border-line bg-surface/95 px-1.5 py-0.5 text-[11px] font-semibold text-ink shadow-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-brand ${className}`}>
      <Box aria-hidden className="h-3.5 w-3.5" />3D
    </button>
  );
}

interface Props {
  role: Role;
  element: DesignElement | null;
  elements: DesignElement[];
  editable: boolean;
  onSelect: (e: DesignElement) => void;
  onChange: (patch: Partial<DesignElement>) => void;
  /** Opens the catalog drawer for the item's category. */
  onBrowse?: () => void;
  /** The viewer may comment: shows how to do it from the drawing. */
  canComment: boolean;
  /** "Next not chosen": it works on the whole version, so Lead only. */
  leadTools: boolean;
  /** Who is in charge of this item's room. */
  note?: string;
  noteAvatar?: ReactNode;
  /** Lead on a room assigned to someone else. */
  onTakeOver?: () => void;
  /** Old → new product of this item, shown during Compare before merge. */
  change?: ReactNode;
  /** Homeowner at Products: suggest an alternative in an item comment (can('suggestProduct')). Nothing changes yet. */
  onSuggest?: (p: ProductOption) => void;
  /** Goes to the next item still without a product (the page decides which). Left out when the page shows its own button. */
  onNextUnchosen?: () => void;
  /** The item has an unsaved change: put it back as saved. */
  onRevert?: () => void;
  /** Homeowner before the layout installment is paid: this line replaces the alternatives (no product-options call). */
  optionsLocked?: string;
}

/** Product image behind auth: fetched as a blob URL. */
export function Thumb({ path, className = 'h-10 w-10' }: { path: string | null; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (path) fetchBlobUrl(path).then((u) => alive && setSrc(u), () => undefined);
    return () => { alive = false; };
  }, [path]);
  return src
    ? <img src={src} alt="" className={`shrink-0 rounded-lg bg-muted object-cover ${className}`} />
    : <div aria-hidden className={`flex shrink-0 items-center justify-center rounded-lg bg-muted text-subtext-2 ${className}`}><ImageOff className="h-1/3 w-1/3" /></div>;
}

const ALT_SHOWN = 6;

export function ItemPanel({ role, element: e, elements, editable, onSelect, onChange, onBrowse, canComment, leadTools, note, noteAvatar, onTakeOver, change, onSuggest, onNextUnchosen, onRevert, optionsLocked }: Props) {
  const designer = role === 'designer';
  const [options, setOptions] = useState<ProductOption[] | null>(null);
  const [error, setError] = useState('');
  /** The backend answered 422 PREVIOUS_MILESTONE_UNPAID: shown like optionsLocked, not as an error. */
  const [unpaid, setUnpaid] = useState(false);
  const [reload, setReload] = useState(0);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const unknown = elements.filter(isUnknownItem);
  const notChosen = elements.filter(isNotChosenItem);
  const elementId = e && !isUnknownItem(e) ? e.id : null;

  useEffect(() => {
    let alive = true;
    if (elementId && !optionsLocked) {
      designApi.listProductOptions(elementId).then((o) => alive && setOptions(o), (err) => {
        if (!alive) return;
        if (isQuietOptionsError(err)) setUnpaid(true); else setError(errorText(err));
      });
    }
    return () => { alive = false; setOptions(null); setError(''); setUnpaid(false); setViewer(null); };
  }, [elementId, reload, optionsLocked]);
  const lockedLine = optionsLocked || (unpaid ? t('ws.optionsLocked') : '');

  if (!e) {
    return (
      <div className="flex h-full flex-col gap-3 p-4">
        <EmptyState compact title={t(designer ? 'items.empty' : 'items.emptyView')} />
        {leadTools && onNextUnchosen && !!notChosen.length && (
          <Button size="sm" onClick={onNextUnchosen}>{t('ws.firstNotChosen', { n: notChosen.length })}</Button>
        )}
      </div>
    );
  }

  const choice = itemChoice(e);
  const discontinued = isDiscontinuedItem(e);
  const mountM = e.overrides?.mountHeight ?? (e.product?.specifications?.mountHeight as number | undefined);
  const alts = (options ?? []).filter((p) => p.id !== e.product?.id);
  const size = e.product ? productSize(e.product) : null;
  const chosenModel = e.product && elementId ? productModelPath(elementId, e.product) : null;
  // No real product (or it has no model yet): the category's sample model, clearly labelled as such.
  const sampleModel = !chosenModel && elementId ? e.default_model_url : null;

  return (
    <div className="h-full min-h-0 space-y-4 overflow-y-auto p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink">{elementCategory(e, role)}</h3>
          <p className="mt-0.5 text-xs text-subtext">{t('items.size', { w: e.width_mm, d: e.depth_mm })} · {t('ws.footprintNote')}</p>
        </div>
        <StatusChip kind="choice" value={choice} size="sm" />
      </div>

      {change && <div className="rounded-lg border border-brand/30 bg-brand-soft/40 p-2.5">{change}</div>}

      {(note || onTakeOver) && (
        <div className="flex items-center justify-between gap-2">
          <p className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-ink-2">{noteAvatar}<span className="min-w-0">{note}</span></p>
          {onTakeOver && <Button size="sm" className="shrink-0" onClick={onTakeOver}>{t('team.takeOver')}</Button>}
        </div>
      )}

      {e.product ? (
        <div className="flex gap-3 rounded-lg border border-line p-3">
          <Thumb path={e.product.thumbnail_url} className="h-20 w-20" />
          <div className="min-w-0 flex-1 text-[13px]">
            <p className="font-semibold leading-snug text-ink">{e.product.name}</p>
            {discontinued && <p className="mt-0.5 text-xs font-medium text-rose-700">{t(designer ? 'ws.discontinuedHelp' : 'drafts.noLongerAvailable')}</p>}
            <p className="mt-0.5 truncate text-subtext">{e.product.supplier_name}</p>
            {size && <p className="mt-0.5 tabular-nums text-subtext">{size}</p>}
            <p className="mt-1 font-semibold tabular-nums text-ink">{e.product.unit_price ? formatVnd(e.product.unit_price) : '—'}</p>
          </div>
        </div>
      ) : !isUnknownItem(e) && (
        <p className="rounded-lg bg-accent-soft px-3 py-2.5 text-[13px] text-accent-text">{t('ws.noProductYet', { name: elementName(e, role) })}</p>
      )}

      {discontinued && editable && onBrowse && (
        <Button size="sm" variant="primary" className="-mt-2 w-full" onClick={onBrowse}>{t('ws.chooseAnother')}</Button>
      )}

      {onRevert && (
        <Button size="sm" variant="ghost" className="-mt-2" onClick={onRevert}>
          <Undo2 aria-hidden className="h-4 w-4" />{t('items.revertItem')}
        </Button>
      )}

      {(chosenModel || sampleModel) && (
        <Button size="sm" className="w-full" onClick={() => setViewer(chosenModel
          ? { title: e.product!.name, path: chosenModel, sample: false }
          : { title: elementCategory(e, role), path: sampleModel!, sample: true })}>
          <Box aria-hidden className="h-4 w-4" />{chosenModel ? t('viewer.view3d') : t('viewer.sampleModel')}
        </Button>
      )}

      {canComment && <p className="text-xs text-subtext">{t('ws.pressCToComment')}</p>}

      {isUnknownItem(e) && (
        <p className="rounded-lg bg-muted px-3 py-2.5 text-[13px] text-ink-2">{designer ? t('items.unknownHelp', { block: e.block_name }) : `${t('reasons.unknownCustomer')}.`}</p>
      )}

      {editable && (e.element_type === 'DECOR' || e.element_type === 'LIGHTING') && (
        <div className="grid grid-cols-2 items-end gap-3 rounded-lg border border-line p-3">
          <label className="text-xs font-medium text-ink-2">{t('items.mountHeight')}
            <Input type="number" step={50} min={0} className="mt-1" value={mountM == null ? '' : Math.round(mountM * 1000)}
              onChange={(ev) => onChange({ overrides: { ...e.overrides, mountHeight: ev.target.value === '' ? undefined : Number(ev.target.value) / 1000 } })} />
          </label>
          {e.element_type === 'LIGHTING' && (
            <label className="flex h-9 items-center gap-2 text-sm text-ink-2">
              <input type="checkbox" className="h-4 w-4 rounded border-line-strong accent-brand" checked={e.overrides?.on !== false} onChange={(ev) => onChange({ overrides: { ...e.overrides, on: ev.target.checked } })} />
              {t('items.lightOn')}
            </label>
          )}
        </div>
      )}

      {elementId && (
        <section>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-ink">{t('ws.alternatives')}</h4>
            {onBrowse && !lockedLine && <button type="button" onClick={onBrowse} className="rounded text-xs font-medium text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">{t('ws.browseCatalog')}</button>}
          </div>
          {lockedLine ? <p className="rounded-lg bg-muted px-3 py-2.5 text-[13px] text-ink-2">{lockedLine}</p>
            : error ? <ErrorState message={error} onRetry={() => setReload((n) => n + 1)} /> : !options ? (
            <div className="grid grid-cols-2 gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-40 w-full" />)}</div>
          ) : !alts.length ? <EmptyState compact title={t('ws.noAlternatives')} /> : (
            <ul className="grid grid-cols-2 gap-2">
              {alts.slice(0, ALT_SHOWN).map((p) => {
                const altModel = productModelPath(e.id, p);
                return (
                <li key={p.id} className="flex flex-col rounded-lg border border-line p-2 text-xs">
                  <div className="relative">
                    <Thumb path={p.thumbnail_url} className="aspect-[4/3] w-full" />
                    {altModel && <View3dButton label={t('viewer.view3dOf', { name: p.name })} className="absolute bottom-1 left-1"
                      onClick={() => setViewer({ title: p.name, path: altModel, sample: false })} />}
                  </div>
                  <p className="mt-1.5 line-clamp-2 font-medium leading-snug text-ink">{p.name}</p>
                  <p className="truncate text-subtext">{p.supplier_name}</p>
                  <div className="mt-auto flex flex-col gap-1.5 pt-1.5">
                    <span className="font-semibold tabular-nums text-ink">{formatVnd(p.unit_price)}</span>
                    {editable ? <Button size="sm" className="h-7 w-full px-2 text-xs" onClick={() => onChange({ product: p, choice: 'CHOSEN' })}>{t('ws.swap')}</Button>
                      : onSuggest && <Button size="sm" className="h-7 w-full px-2 text-xs" onClick={() => onSuggest(p)}>{t('ws.suggestThis')}</Button>}
                  </div>
                </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {viewer && (
        <ModelViewerDialog title={viewer.title} path={viewer.path} note={viewer.sample ? t('viewer.sampleNote') : undefined}
          onClose={() => setViewer(null)} />
      )}

      {leadTools && !!notChosen.length && (
        <div className="rounded-lg border border-accent/30 bg-accent-soft p-3">
          <p className="text-[13px] font-medium text-accent-text">{t('items.notChosen', { n: notChosen.length })}</p>
          {onNextUnchosen && <Button size="sm" className="mt-2" onClick={onNextUnchosen}>{t('items.nextNotChosen')}</Button>}
        </div>
      )}

      {!!unknown.length && designer && (
        <div className="rounded-lg border border-line bg-canvas p-3">
          <p className="text-[13px] font-medium text-ink">{t('items.unknownTitle', { n: unknown.length })}</p>
          <ul className="mt-1 space-y-0.5">
            {unknown.map((u) => (
              <li key={u.id}><button type="button" className="rounded font-mono text-[13px] text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand" onClick={() => onSelect(u)}>{u.block_name}</button></li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-subtext">{t('items.renameHint')}</p>
        </div>
      )}
    </div>
  );
}
