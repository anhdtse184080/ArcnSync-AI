import { useState } from 'react';
import { ChevronDown, ChevronRight, Download, RefreshCw } from 'lucide-react';
import { Button, ErrorState, Skeleton, StatusChip } from '@/components/ui';
import { formatMoney, formatNumber, t } from '@/i18n';
import { MAX_OVER_BUDGET_PERCENT, budgetTone, projectedBudget } from './logic';
import type { BudgetSummary, QuantityItem, RoomQuantities, VersionQuantities } from './types';

const GROUPS = ['FURNITURE', 'FINISHING', 'LIGHTING', 'DECOR', 'OTHER'] as const;
const num = (v: number | null) => (v === null ? t('qty.noOutline') : formatNumber(Math.round(v * 100) / 100));
/** Narrow rail: 67,700,000 ₫ → "67.7M ₫" (the full amount goes in the tooltip). */
const compactMoney = (v: string) => {
  const n = Number(v);
  return Math.abs(n) >= 1_000_000 ? `${formatNumber(Math.round(n / 100_000) / 10)}M ₫` : formatMoney(n);
};

/** "Budget 52%" chip for the top bar: green / amber / red; opens the Quantities tab. */
export function BudgetChip({ budget, onOpen }: { budget: BudgetSummary; onOpen: () => void }) {
  const state = t(`qty.state.${budget.state}`);
  return (
    <button type="button" onClick={onOpen}
      title={t('qty.chipTitle', { total: formatMoney(budget.total), limit: formatMoney(budget.limit), state })}
      aria-label={t('qty.chipTitle', { total: formatMoney(budget.total), limit: formatMoney(budget.limit), state })}
      className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
      <StatusChip tone={budgetTone(budget.state)} size="sm" label={t('qty.chip', { percent: budget.usedPercent })} />
    </button>
  );
}

/** Thin bar: chosen (solid) and estimated (light) parts of the limit; past the limit the bar is full and red. */
function BudgetBar({ budget }: { budget: BudgetSummary }) {
  const limit = Number(budget.limit) || 1;
  const pct = (v: string) => Math.min(100, (Number(v) / limit) * 100);
  const chosen = pct(String(Number(budget.chosenTotal) + Number(budget.designFee)));
  const estimate = Math.max(0, Math.min(100 - chosen, pct(budget.estimatedTotal)));
  const over = budget.state === 'OVER';
  return (
    <div role="progressbar" aria-label={t('qty.used', { percent: budget.usedPercent })} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.min(100, budget.usedPercent)} className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
      <div className={over ? 'bg-rose-500' : budget.state === 'NEAR' ? 'bg-amber-500' : 'bg-brand'} style={{ width: `${chosen}%` }} />
      <div className={over ? 'bg-rose-300' : 'bg-brand/35'} style={{ width: `${estimate}%` }} />
    </div>
  );
}

function ItemRow({ item }: { item: QuantityItem }) {
  const dims = [item.widthMm, item.depthMm, item.heightMm].filter((v): v is number => v !== null);
  const size = dims.length ? t('qty.size', { dims: dims.join('×') }) : null;
  const quantity = Number(item.quantity);
  return (
    <li className="flex items-start justify-between gap-2 py-1.5 text-xs">
      <div className="min-w-0">
        <p className="truncate text-ink">{item.categoryName ?? item.name}</p>
        <p className={`truncate ${item.product ? 'text-ink-2' : 'italic text-subtext'}`}>
          {item.product ? item.product.name : t('qty.notChosen')}
          {quantity !== 1 && <span className="ml-1 tabular-nums">{t('qty.qtyTimes', { n: formatNumber(quantity) })}</span>}
        </p>
        {size && <p className="tabular-nums text-subtext">{size}</p>}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        {item.lineTotal ? <span title={formatMoney(item.lineTotal)} className={item.priceSource === 'ESTIMATE' ? 'text-subtext' : 'text-ink'}>
          {item.priceSource === 'ESTIMATE' ? '~ ' : ''}{compactMoney(item.lineTotal)}
        </span> : <span className="text-subtext">{t('qty.noPrice')}</span>}
        {item.priceSource === 'ESTIMATE' && <span className="block text-[11px] text-subtext">{t('qty.estimate')}</span>}
      </div>
    </li>
  );
}

function RoomRow({ room, floorName }: { room: RoomQuantities; floorName: string | null }) {
  const [open, setOpen] = useState(false);
  const outside = room.floorArea === null;
  return (
    <li className="border-t border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
        {open ? <ChevronDown aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtext" /> : <ChevronRight aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtext" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-ink">{outside ? t('qty.outside') : room.name}</span>
          <span className="block text-[11px] tabular-nums text-subtext">
            {floorName ? `${floorName} · ` : ''}
            {!outside && <>{t('qty.floorArea')} {t('qty.sqm', { n: num(room.floorArea) })} · {t('qty.wallArea')} {room.wallArea === null ? t('qty.noOutline') : t('qty.sqm', { n: num(room.wallArea) })} · </>}
            {t('qty.items')} {room.chosenCount}/{room.itemCount}
          </span>
        </span>
        <span className="shrink-0 text-[13px] font-medium tabular-nums text-ink" title={formatMoney(room.itemsTotal)}>{compactMoney(room.itemsTotal)}</span>
      </button>
      {open && (
        <div className="px-3 pb-2 pl-8">
          {!outside && (
            <dl className="mb-1 grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-lg bg-canvas px-2.5 py-2 text-[11px]">
              <dt className="text-subtext">{t('qty.floorArea')}</dt><dd className="text-right tabular-nums text-ink">{t('qty.sqm', { n: num(room.floorArea) })}</dd>
              <dt className="text-subtext">{t('qty.perimeter')}</dt><dd className="text-right tabular-nums text-ink">{room.perimeter === null ? t('qty.noOutline') : t('qty.m', { n: num(room.perimeter) })}</dd>
              <dt className="text-subtext">{t('qty.wallArea')}</dt><dd className="text-right tabular-nums text-ink">{room.wallArea === null ? t('qty.noOutline') : t('qty.sqm', { n: num(room.wallArea) })}</dd>
              <dt className="text-subtext">{t('qty.openings')}</dt><dd className="text-right tabular-nums text-ink">{room.doorCount} / {room.windowCount}</dd>
            </dl>
          )}
          <ul className="divide-y divide-line">{room.items.map((i) => <ItemRow key={i.elementId} item={i} />)}</ul>
        </div>
      )}
    </li>
  );
}

/**
 * Left rail tab "Quantities & estimate": the budget against the limit, floor and wall areas per room, every item with
 * its size and price (unchosen items at the category's median price), cost groups and a CSV export. Everyone who sees
 * the version sees it, the homeowner included.
 */
export function QuantitiesPanel({ data, loading, error, unsavedDelta, onReload, onExport }: {
  data: VersionQuantities | null;
  loading: boolean;
  error: string;
  /** The Lead's unsaved change to the chosen total (merge summary), or null. */
  unsavedDelta: string | null;
  onReload: () => void;
  onExport: () => void;
}) {
  if (error) return <div className="p-3"><ErrorState message={error} onRetry={onReload} /></div>;
  if (!data) {
    return (
      <div className="space-y-2 p-3" aria-busy={loading}>
        <p className="text-xs text-subtext">{t('qty.loading')}</p>
        <Skeleton className="h-16 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" />
      </div>
    );
  }
  const b = data.budget;
  const remaining = Number(b.remaining);
  const projected = projectedBudget(b, unsavedDelta);
  const multi = data.floors.length > 1;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2.5 border-b border-line p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">{t('qty.title')}</h2>
          <StatusChip tone={budgetTone(b.state)} size="sm" label={t(`qty.state.${b.state}`)} />
        </div>
        <div>
          <p className="text-[11px] text-subtext">{t('qty.total')}</p>
          <p className="mb-1 text-base font-semibold tabular-nums text-ink">{formatMoney(b.total)}</p>
          <BudgetBar budget={b} />
          <p className="mt-1 text-[11px] font-medium tabular-nums text-ink-2">{t('qty.used', { percent: b.usedPercent })}</p>
          <p className="mt-1 text-[11px] leading-4 text-subtext">
            {t('qty.limitLine', {
              limit: formatMoney(b.limit), max: formatMoney(b.budgetMax), tol: Number(b.tolerancePercent),
              left: remaining >= 0 ? t('qty.left', { amount: formatMoney(remaining) }) : t('qty.over', { amount: formatMoney(-remaining) }),
            })}
          </p>
        </div>
        <dl className="space-y-0.5 rounded-lg bg-canvas px-2.5 py-1.5 text-xs">
          {([['qty.chosen', b.chosenTotal], ['qty.estimated', b.estimatedTotal], ['qty.designFee', b.designFee]] as const).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2">
              <dt className="min-w-0 truncate text-ink-2">{t(k)}</dt>
              <dd className="shrink-0 font-medium tabular-nums text-ink">{formatMoney(v)}</dd>
            </div>
          ))}
        </dl>
        {projected && (
          <p className={`rounded-lg px-2.5 py-1.5 text-[11px] ${projected.over ? 'bg-rose-50 text-rose-800' : 'bg-brand-soft text-ink-2'}`}>
            {projected.blocked ? t('qty.afterSaveBlocked', { total: formatMoney(projected.total), max: MAX_OVER_BUDGET_PERCENT })
              : projected.over ? t('qty.afterSaveOver', { total: formatMoney(projected.total) })
              : t('qty.afterSave', { total: formatMoney(projected.total), percent: projected.usedPercent })}
          </p>
        )}
        <p className="text-[11px] tabular-nums text-ink-2">
          {t('qty.totalsLine', { floor: num(data.totals.floorArea), wall: num(data.totals.wallArea), chosen: data.totals.chosenCount, items: data.totals.itemCount })}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <h3 className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-subtext">{t('qty.rooms')}</h3>
        <ul>
          {data.floors.flatMap((f) => f.rooms.map((r) => (
            <RoomRow key={`${f.floorId}:${r.roomId ?? r.name}`} room={r} floorName={multi ? f.floorName : null} />
          )))}
        </ul>
        <h3 className="border-t border-line px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-subtext">{t('qty.byGroup')}</h3>
        <dl className="px-3 pb-2 text-xs">
          {GROUPS.filter((g) => Number(data.costBreakdown[g] ?? 0) > 0).map((g) => (
            <div key={g} className="flex justify-between gap-2 py-0.5">
              <dt className="text-ink-2">{t(`qty.group.${g}`)}</dt>
              <dd className="tabular-nums text-ink">{formatMoney(data.costBreakdown[g])}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-2 py-0.5">
            <dt className="text-ink-2">{t('qty.designFee')}</dt>
            <dd className="tabular-nums text-ink">{formatMoney(b.designFee)}</dd>
          </div>
        </dl>
        <p className="px-3 pb-3 text-[11px] leading-4 text-subtext">
          {t('qty.assumptions', { door: data.assumptions.doorHeight, window: data.assumptions.windowHeight })}
        </p>
      </div>

      <div className="flex gap-2 border-t border-line p-2.5">
        <Button size="sm" onClick={onExport}><Download aria-hidden className="h-4 w-4" />{t('qty.export')}</Button>
        <Button size="sm" variant="ghost" loading={loading} onClick={onReload}><RefreshCw aria-hidden className="h-4 w-4" />{t('qty.refresh')}</Button>
      </div>
    </div>
  );
}
