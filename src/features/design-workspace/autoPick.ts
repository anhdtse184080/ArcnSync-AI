import type { DesignElement, Product } from './types';

/** A product of the catalog, and whether it is tagged with the project's style. */
export interface Candidate { product: Product; inStyle: boolean; inStock: boolean }

/** Furniture more than this much larger or smaller than the drawn block (a side, as a share) is left to the designer. */
const SIZE_TOLERANCE = 0.25;

type Placed = { element: DesignElement; level: number };

/** How far the product's footprint is from the block's (worst side, as a share), either way round; null when its size is unknown. */
function sizeOff(e: DesignElement, p: Product): number | null {
  if (!p.width_mm || !p.depth_mm) return null;
  const off = (w: number, d: number) => Math.max(Math.abs(w - e.width_mm) / e.width_mm, Math.abs(d - e.depth_mm) / e.depth_mm);
  return Math.min(off(p.width_mm, p.depth_mm), off(p.depth_mm, p.width_mm));
}

/**
 * Products for the items that have none, for the designer to look over before saving. In order: what the same item had in
 * the last version with products (a new layout starts Products empty); what the same block had there (an added chair like
 * the others); the project's style and the closest size. `none`: items with nothing close enough in the catalog.
 */
export function autoPick(items: readonly Placed[], before: readonly Placed[], catalog: ReadonlyMap<string, readonly Candidate[]>) {
  const itemKey = (p: Placed) => `${p.level}|${p.element.dxf_handle}|${p.element.block_name}`;
  const blockKey = (e: DesignElement) => `${e.block_name}|${e.width_mm}|${e.depth_mm}`;
  const had = new Map<string, string>(), blockHad = new Map<string, string>();
  for (const p of before) {
    if (!p.element.product) continue;
    if (p.element.dxf_handle) had.set(itemKey(p), p.element.product.id);
    if (!blockHad.has(blockKey(p.element))) blockHad.set(blockKey(p.element), p.element.product.id);
  }
  const picks = new Map<string, { product: Product; kept: boolean }>(), none: string[] = [];
  for (const p of items) {
    const e = p.element, list = catalog.get(e.category?.id ?? '') ?? [];
    // only what is still sold, with today's price
    const live = (id: string | undefined) => list.find((c) => c.product.id === id)?.product;
    const same = live(had.get(itemKey(p))) ?? live(blockHad.get(blockKey(e)));
    if (same) { picks.set(e.id, { product: same, kept: true }); continue; }
    // a lamp or a picture has no place it must fill
    const free = e.element_type === 'LIGHTING' || e.element_type === 'DECOR';
    const best = list.filter((c) => c.inStock).map((c) => ({ ...c, off: sizeOff(e, c.product) ?? (free ? 1 : Infinity) }))
      .filter((c) => free || c.off <= SIZE_TOLERANCE)
      .sort((a, b) => Number(b.inStyle) - Number(a.inStyle) || a.off - b.off || Number(a.product.unit_price) - Number(b.product.unit_price))[0];
    if (best) picks.set(e.id, { product: best.product, kept: false });
    else none.push(e.id);
  }
  return { picks, none };
}
