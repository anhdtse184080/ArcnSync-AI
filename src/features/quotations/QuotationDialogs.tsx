import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, EmptyState, ErrorState, Field, Input, Modal, Skeleton, Textarea } from '@/components/ui';
import { errorText, formatMoney, t } from '@/i18n';
import { Thumb } from '@/features/design-workspace/ItemPanel';
import { isQuietOptionsError } from '@/features/design-workspace/logic';
import { ITEM_NOTE_MAX, quotationApi, REASON_MAX, signedMoney, todayVn } from './quotationApi';
import type { ProductOption, QuotationChangeItem, QuotationItem } from './quotationApi';

/** Confirmation with one primary action; the caller runs the request and closes on success. */
export function ConfirmDialog({ title, body, confirm, danger, onConfirm, onClose }: {
  title: string; body: ReactNode; confirm: string; danger?: boolean; onConfirm: () => Promise<void>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true); setError('');
    try { await onConfirm(); onClose(); } catch (e) { setError(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <Button onClick={onClose}>{t('common.cancel')}</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={run}>{confirm}</Button>
    </>}>
      <div className="space-y-3 text-sm text-slate-700">
        {typeof body === 'string' ? <p>{body}</p> : body}
        {error && <ErrorState message={error} />}
      </div>
    </Modal>
  );
}

/**
 * Staff sets the draft's expiry (the only field the backend lets them change). Empty = today + 14 days when sent.
 * extend: new expiry for a sent quotation that expired; a date is required, today + 14 days is suggested.
 */
export function ValidUntilDialog({ initial, extend = false, onSubmit, onClose }: {
  initial: string | null; extend?: boolean; onSubmit: (validUntil: string | null) => Promise<void>; onClose: () => void;
}) {
  const [value, setValue] = useState(() => (extend ? new Date(Date.parse(todayVn()) + 14 * 86_400_000).toISOString().slice(0, 10) : initial ?? ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const today = todayVn();
  const invalid = value !== '' && value < today;
  const blocked = invalid || (extend && !value);
  const submit = async () => {
    if (blocked) return;
    setBusy(true); setError('');
    try { await onSubmit(value || null); onClose(); } catch (e) { setError(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title={t(extend ? 'quotation.extend' : 'quotation.editValidUntil')} size="md" onClose={onClose} footer={<>
      <Button onClick={onClose}>{t('common.cancel')}</Button>
      <Button variant="primary" loading={busy} disabled={blocked} onClick={submit}>{t(extend ? 'quotation.extend' : 'common.save')}</Button>
    </>}>
      <div className="space-y-4">
        <Field label={t('quotation.validUntilField')} hint={t(extend ? 'quotation.extendHint' : 'quotation.validUntilHint')} optional={!extend} error={invalid ? t('errors.QUOTATION_VALID_UNTIL_PAST') : undefined}>
          {(p) => <Input {...p} type="date" min={today} value={value} invalid={invalid} onChange={(e) => setValue(e.target.value)} className="w-48" />}
        </Field>
        {error && <ErrorState message={error} />}
      </div>
    </Modal>
  );
}

/**
 * Products of the same category as the line, cheapest first. "Use this" adds a what-if option: it only changes the
 * estimate on the page, nothing is saved.
 */
export function OptionsDialog({ item, elementId, picked, onPick, onClose }: {
  item: QuotationItem; elementId: string; picked: ProductOption | undefined;
  onPick: (option: ProductOption | null) => void; onClose: () => void;
}) {
  const [options, setOptions] = useState<ProductOption[] | null>(null);
  const [error, setError] = useState('');
  /** 422 PREVIOUS_MILESTONE_UNPAID: options open after the layout payment; a quiet line, not an error. */
  const [locked, setLocked] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let alive = true;
    quotationApi.options(elementId).then((o) => alive && setOptions(o), (e) => { if (!alive) return; if (isQuietOptionsError(e)) setLocked(true); else setError(errorText(e)); });
    return () => { alive = false; };
  }, [elementId, reload]);

  const qty = Number(item.quantity);
  const chosenId = picked?.id ?? item.productId;
  return (
    <Modal title={t('quotation.tryTitle', { name: item.productName })} size="md" onClose={onClose}
      footer={<>
        {picked && <Button onClick={() => { onPick(null); onClose(); }}>{t('quotation.undo')}</Button>}
        <Button onClick={onClose}>{t('common.close')}</Button>
      </>}>
      <p className="mb-3 text-[13px] text-slate-600">{t('quotation.tryHint')}</p>
      {locked ? <p className="rounded-lg bg-muted px-3 py-2.5 text-[13px] text-ink-2">{t('ws.optionsLocked')}</p>
        : error ? <ErrorState message={error} onRetry={() => { setError(''); setOptions(null); setReload((n) => n + 1); }} />
        : !options ? <div aria-busy="true" className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
        : options.filter((o) => o.id !== item.productId).length === 0 ? <EmptyState compact title={t('quotation.noOptions')} />
        : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-line">
            {options.map((o) => {
              const isLine = o.id === item.productId;
              const isChosen = o.id === chosenId;
              const delta = (Number(o.price) - Number(item.unitPrice)) * qty;
              return (
                <li key={o.id} className={`flex items-center gap-3 px-3 py-2.5 ${isChosen ? 'bg-brand-soft' : ''}`}>
                  <Thumb path={o.thumbnailUrl} className="h-12 w-12" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{o.name}</p>
                    <p className="truncate text-xs text-slate-500">{[o.supplierName, o.sku].filter(Boolean).join(' · ')}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums text-ink">{formatMoney(o.price)}</p>
                    {!isLine && <p className={`text-xs tabular-nums ${delta < 0 ? 'text-emerald-700' : delta > 0 ? 'text-rose-700' : 'text-slate-500'}`}>{signedMoney(delta)}</p>}
                  </div>
                  <div className="w-24 text-right">
                    {isLine && !picked ? <span className="text-xs font-semibold text-slate-500">{t('quotation.current')}</span>
                      : isChosen ? <span className="text-xs font-semibold text-brand">{t('quotation.trying')}</span>
                      : <Button size="sm" onClick={() => { onPick(isLine ? null : o); onClose(); }}>{t('quotation.pick')}</Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
    </Modal>
  );
}

/**
 * Homeowner asks for changes: a note for the whole quotation, and the items they tried another product for on the
 * page ("Try options"). Each ticked item becomes a pin on the drawing for the Lead, with that product and an optional note.
 */
export function RequestChangesDialog({ items, picked, left, limit, onSubmit, onClose }: {
  items: QuotationItem[]; picked: Record<string, ProductOption>;
  /** Change requests left in this 3D round and the round's limit; null when the backend sent no counts. */
  left: number | null; limit: number | null;
  onSubmit: (reason: string, items: QuotationChangeItem[]) => Promise<void>; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>(() => Object.fromEntries(Object.keys(picked).map((id) => [id, ''])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // only the items the homeowner chose to change on the page
  const ordered = items.filter((i) => picked[i.id]);
  const count = Object.keys(chosen).length;
  const toggle = (id: string) => setChosen((c) => {
    const next = { ...c };
    if (id in next) delete next[id]; else next[id] = '';
    return next;
  });
  const submit = async () => {
    setBusy(true); setError('');
    const changes = items.filter((i) => i.id in chosen).map((i): QuotationChangeItem => ({
      quotationItemId: i.id,
      ...(picked[i.id] ? { proposedProductId: picked[i.id].id } : {}),
      ...(chosen[i.id].trim() ? { note: chosen[i.id].trim() } : {}),
    }));
    try { await onSubmit(reason.trim(), changes); onClose(); } catch (e) { setError(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title={t('quotation.requestChangesTitle')} size="md" onClose={onClose} footer={<>
      <Button onClick={onClose}>{t('common.cancel')}</Button>
      <Button variant="primary" loading={busy} disabled={!reason.trim()} onClick={submit}>{t('quotation.requestChanges')}</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t('quotation.requestChangesHint')}</p>
        {left !== null && left > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-900">
            {t('quotation.requestUsesOne', { n: left, limit: limit ?? left })}
          </p>
        )}
        <Field label={t('quotation.reason')}>
          {(p) => <Textarea {...p} autoFocus rows={3} maxLength={REASON_MAX} placeholder={t('quotation.reasonPlaceholder')} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <section aria-label={t('quotation.pinItemsTitle')} className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-[13px] font-medium text-slate-700">{t('quotation.pinItemsTitle')}</h3>
            {count > 0 && <span className="text-xs font-semibold text-brand-text">{t('quotation.pinnedCount', { n: count })}</span>}
          </div>
          <p className="text-xs text-slate-500">{t(ordered.length ? 'quotation.pinItemsHint' : 'quotation.pinItemsNone')}</p>
          {ordered.length > 0 && <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-line">
            {ordered.map((item) => {
              const on = item.id in chosen;
              const pick = picked[item.id];
              return (
                <li key={item.id} className={`px-3 py-2 ${on ? 'bg-brand-soft/40' : ''}`}>
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-brand" checked={on} onChange={() => toggle(item.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{item.productName}</span>
                      {pick
                        ? <span className="block truncate text-xs text-brand-text">{t('quotation.swapTo', { name: pick.name, price: formatMoney(pick.price) })}</span>
                        : <span className="block text-xs tabular-nums text-slate-500">{formatMoney(item.unitPrice)}</span>}
                    </span>
                  </label>
                  {on && (
                    <Input aria-label={t('quotation.itemNoteLabel', { name: item.productName })} className="mt-1.5" maxLength={ITEM_NOTE_MAX}
                      placeholder={t('quotation.itemNotePlaceholder')} value={chosen[item.id]}
                      onChange={(e) => setChosen((c) => ({ ...c, [item.id]: e.target.value }))} />
                  )}
                </li>
              );
            })}
          </ul>}
        </section>
        {error && <ErrorState message={error} />}
      </div>
    </Modal>
  );
}
