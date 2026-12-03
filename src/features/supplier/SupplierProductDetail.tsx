import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, Box, CheckCircle2, Pencil } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { AuthImage } from '@/components/ui';
import { ModelViewerDialog } from '@/components/viewer';
import { ApiError, downloadFile } from '@/services/authService';
import { formatCatalogPrice, productStockLabel, catalogService, type CatalogProduct } from '@/services/catalogService';
import { t } from '@/i18n';
import { SupplierBadge, SupplierButton, SupplierPageFrame } from './SupplierPageFrame';

/** `mountHeight` → "Mount height", `led_color` → "Led color". */
const specLabel = (key: string) => {
  const words = key.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const specValue = (value: unknown): string => {
  if (value == null || value === '') return '—';
  if (Array.isArray(value)) return value.map(specValue).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

export const SupplierProductDetail: React.FC = () => {
  const { productId = '' } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState<CatalogProduct | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [show3d, setShow3d] = useState(false);

  useEffect(() => {
    let active = true;
    catalogService.getProduct(productId).then((item) => { if (active) setProduct(item); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof ApiError ? `${cause.message} (HTTP ${cause.status || 'network'}).` : t('supplier.detail.unavailable')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productId]);

  const downloadModel = async () => {
    if (!product?.model3dUrl) return;
    setDownloading(true);
    setError('');
    try { await downloadFile(product.model3dUrl, `${product.sku || 'product'}.glb`); }
    catch { setError(t('supplier.detail.downloadError')); }
    finally { setDownloading(false); }
  };

  if (loading) return <SupplierPageFrame title={t('supplier.detail.loading')} description={t('supplier.loading')} />;
  if (!product) return <SupplierPageFrame title={t('supplier.detail.unavailable')} description={error || t('supplier.detail.unavailableHint')}><SupplierButton secondary onClick={() => navigate('/supplier-catalog')}><ArrowLeft size={16} /> {t('supplier.detail.back')}</SupplierButton></SupplierPageFrame>;

  const stockTone = product.stockStatus === 'IN_STOCK' ? 'green' : product.stockStatus === 'PRE_ORDER' ? 'amber' : 'red';
  const hasSize = product.widthMm != null || product.depthMm != null || product.heightMm != null;
  const specs: [string, string][] = [
    [t('supplier.form.field.material'), product.material || '—'],
    [t('supplier.detail.dimensionsWdh'), hasSize ? `${product.widthMm ?? '—'} × ${product.depthMm ?? '—'} × ${product.heightMm ?? '—'} mm` : '—'],
    [t('supplier.form.field.brand'), product.brand || '—'],
    [t('supplier.col.sku'), product.sku],
    [t('supplier.col.block'), product.blockCode],
    ...Object.entries(product.specifications ?? {}).map(([key, value]): [string, string] => [specLabel(key), specValue(value)]),
  ];

  return <SupplierPageFrame title={product.name} description={`${product.sku} · ${product.category.name}`} action={<SupplierButton onClick={() => navigate(`/supplier-products/${product.id}/edit`)}><Pencil size={16} /> {t('supplier.editProduct')}</SupplierButton>}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><button type="button" onClick={() => navigate('/supplier-catalog')} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-text"><ArrowLeft size={16} /> {t('supplier.detail.back')}</button><SupplierBadge tone={product.status === 'ACTIVE' ? 'green' : 'gray'}>{product.status === 'ACTIVE' ? t('supplier.status.active') : t('supplier.status.inactive')}</SupplierBadge></div>
    {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

    <div className="grid items-start gap-6 lg:grid-cols-2 lg:gap-10">
      {/* Left: the product image on a white stage, with "View in 3D" floating at its bottom-left corner. */}
      <div className="relative overflow-hidden rounded-2xl border border-line bg-white lg:sticky lg:top-24">
        <AuthImage path={product.thumbnailUrl} alt={product.name} className="aspect-square w-full object-contain p-6 sm:p-10" fallback={<div className="grid aspect-square w-full place-items-center text-slate-300"><Box size={64} /></div>} />
        {product.model3dUrl && (
          <button type="button" onClick={() => setShow3d(true)} className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded-full bg-dark/90 px-4 py-2 text-sm font-semibold text-white shadow-float backdrop-blur transition hover:bg-dark"><Box size={16} />{t('supplier.actions.viewIn3d')}</button>
        )}
      </div>

      {/* Right: category, name, description, price and stock, colour, then the specification table. */}
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-subtext">{product.category.name}</p>
        <h2 className="mt-2 break-words text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">{product.name}</h2>
        {product.styles.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{product.styles.map((style) => <SupplierBadge key={style.id} tone="blue">{style.name}</SupplierBadge>)}</div>}
        <p className="mt-4 whitespace-pre-line text-sm leading-6 text-slate-600">{product.description || t('supplier.detail.descriptionMissing')}</p>

        <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-line py-4">
          <span className="text-2xl font-bold tabular-nums text-ink">VND {formatCatalogPrice(product.price)}</span>
          <span className="text-sm text-slate-500">/ {t(`supplier.form.unitValues.${product.unit}`)}</span>
          <SupplierBadge tone={stockTone}>{productStockLabel(product.stockStatus)}</SupplierBadge>
        </div>

        {(product.colorName || product.colorCode) && (
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-700">
            <span className="text-slate-500">{t('supplier.form.field.colorName')}:</span>
            {product.colorCode && <span aria-hidden className="h-5 w-5 shrink-0 rounded-full border border-line shadow-sm" style={{ backgroundColor: product.colorCode }} />}
            <span className="font-semibold">{product.colorName || product.colorCode}</span>
          </p>
        )}

        <h3 className="mt-6 text-sm font-bold text-ink">{t('supplier.detail.specifications')}</h3>
        <dl className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{specs.map(([label, value]) => <div key={label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-4 py-2.5 text-sm"><dt className="text-slate-500">{label}</dt><dd className="break-words font-medium text-slate-700">{value}</dd></div>)}</dl>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sand-50 p-4">
          <span className="flex items-center gap-2 text-sm text-slate-700"><CheckCircle2 size={17} className={product.model3dUrl ? 'text-emerald-700' : 'text-slate-400'} />{product.model3dUrl ? t('supplier.detail.modelAvailable') : t('supplier.detail.modelMissing')}</span>
          {product.model3dUrl && <SupplierButton secondary disabled={downloading} onClick={() => void downloadModel()}><ArrowDownToLine size={15} />{downloading ? t('supplier.detail.downloading') : t('supplier.detail.downloadModel')}</SupplierButton>}
        </div>
      </div>
    </div>
    {show3d && product.model3dUrl && <ModelViewerDialog title={product.name} path={product.model3dUrl} onClose={() => setShow3d(false)} />}
  </SupplierPageFrame>;
};

export default SupplierProductDetail;
