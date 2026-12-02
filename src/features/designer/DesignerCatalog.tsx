import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, RefreshCw, Search } from 'lucide-react';
import { AuthImage } from '@/components/ui';
import { ApiError, downloadFile } from '@/services/authService';
import { t } from '@/i18n';
import { formatCatalogPrice, productStockLabel, catalogService, type CatalogProduct } from '@/services/catalogService';
import { DesignerBadge, DesignerCard, DesignerPageFrame } from './DesignerPageFrame';

export const DesignerCatalog: React.FC = () => {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [query, setQuery] = useState(''); const [categoryId, setCategoryId] = useState(''); const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); setError(''); try { const productPage = await catalogService.listProducts({ q: query || undefined, categoryId: categoryId || undefined, status: 'ACTIVE', limit: 100 }); setProducts(productPage.items); } catch (cause) { setError(cause instanceof ApiError ? `${cause.message} (HTTP ${cause.status || 'network'}).` : 'Could not load the catalog.'); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [query, categoryId]);
  // the model is served by the API and needs the token: a plain link would answer 401
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelBusy, setModelBusy] = useState<string | null>(null);
  const downloadModel = async (product: CatalogProduct) => {
    setModelError(null); setModelBusy(product.id);
    const url = product.model3dUrl!;
    // an API path goes through apiFetch (token, API base); a full URL elsewhere just opens
    if (!url.startsWith('/')) { window.open(url, '_blank', 'noopener'); setModelBusy(null); return; }
    try { await downloadFile(url, `${product.sku}.glb`); } catch { setModelError(product.id); } finally { setModelBusy(null); }
  };
  return <DesignerPageFrame title="Product catalog" description="Browse active products returned by the supplier catalog API.">
    <DesignerCard><div className="flex flex-col gap-3 md:flex-row"><label className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtext"/><input value={query} onChange={(event)=>setQuery(event.target.value)} placeholder="Search product name or SKU" className="w-full rounded-xl border border-line py-2.5 pl-9 pr-3 text-sm"/></label><select aria-label="Filter by category" value={categoryId} onChange={(event)=>setCategoryId(event.target.value)} className="rounded-xl border border-line bg-surface px-3 py-2.5 text-sm"><option value="">All categories</option>{[...new Map(products.map((product)=>[product.category.id,product.category])).values()].map((category)=><option key={category.id} value={category.id}>{category.name}</option>)}</select></div></DesignerCard>
    {error && <div role="alert" className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}<button onClick={()=>void load()} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-3 py-2"><RefreshCw size={14}/> Retry</button></div>}
    {loading ? <p className="py-16 text-center text-sm text-slate-500">Loading products…</p> : products.length === 0 ? <DesignerCard className="mt-5 py-16 text-center"><ImageIcon className="mx-auto text-slate-300" size={36}/><p className="mt-3 font-semibold text-ink">No active catalog products found.</p><p className="mt-1 text-sm text-slate-500">Products displayed here come directly from the API.</p></DesignerCard> : <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{products.map((product)=><DesignerCard key={product.id} className="overflow-hidden p-0"><AuthImage path={product.thumbnailUrl} alt={product.name} className="h-48 w-full bg-slate-100 object-cover" fallback={<div className="grid h-48 place-items-center bg-slate-100 text-slate-300"><ImageIcon size={42}/></div>}/><div className="p-5"><div className="flex items-start justify-between gap-2"><div><h2 className="font-bold text-ink">{product.name}</h2><p className="mt-1 text-xs text-slate-500">{product.supplier.companyName} · {product.sku}</p></div><DesignerBadge tone={product.stockStatus==='IN_STOCK'?'green':product.stockStatus==='PRE_ORDER'?'amber':'gray'}>{productStockLabel(product.stockStatus)}</DesignerBadge></div><p className="mt-3 min-h-10 text-sm text-slate-600">{product.description || product.category.name}</p><div className="mt-4 flex items-center justify-between border-t border-line pt-4"><b className="text-lg text-ink">VND {formatCatalogPrice(product.price)}</b><span className="text-xs text-slate-500">{product.category.name}</span></div>{product.styles.length>0&&<div className="mt-3 flex flex-wrap gap-1.5">{product.styles.map((style)=><span key={style.id} className="rounded-full bg-sand-100 px-2.5 py-1 text-xs text-brand-text">{style.name}</span>)}</div>}{product.model3dUrl&&<button type="button" disabled={modelBusy===product.id} onClick={()=>void downloadModel(product)} className="mt-4 inline-block text-sm font-semibold text-brand-text disabled:opacity-50">View 3D model</button>}{modelError===product.id&&<p role="alert" className="mt-1 text-xs text-rose-700">{t('supplier.modelError')}</p>}</div></DesignerCard>)}</div>}
  </DesignerPageFrame>;
};
export default DesignerCatalog;
