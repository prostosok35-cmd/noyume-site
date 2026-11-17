import { useState, useEffect, useCallback } from 'react';
import { ArrowLeft, Eye, Package, Layers } from 'lucide-react';
import { adminApi, type CharacterRow, type ProductRow, type ImageRow } from '@/utils/admin';
import { LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';

interface ProductDetailProps {
  product: ProductRow;
  character: CharacterRow;
  onBack: () => void;
}

export default function ProductDetail({ product, character, onBack }: ProductDetailProps) {
  const [images, setImages] = useState<ImageRow[]>([]);
  const [allProducts, setAllProducts] = useState<ProductRow[]>([]);
  const [linkedImageIds, setLinkedImageIds] = useState<Set<string>>(new Set());
  const [linkedProductIds, setLinkedProductIds] = useState<Set<string>>(new Set());
  const [previewImageIds, setPreviewImageIds] = useState<Set<string>>(new Set());
  const [isAdult, setIsAdult] = useState(product.is_adult);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const isCollection = product.is_collection;

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [imgs, prods, links, previews] = await Promise.all([
        adminApi.list('images', { character_id: character.id }),
        adminApi.list('products', { character_id: character.id }),
        isCollection
          ? adminApi.list('product_includes', { parent_product_id: product.id })
          : adminApi.list('product_images', { product_id: product.id }),
        adminApi.list('product_previews', { product_id: product.id }),
      ]);

      setImages(imgs as unknown as ImageRow[]);
      setAllProducts((prods as unknown as ProductRow[]).filter((p) => p.id !== product.id));

      if (isCollection) {
        setLinkedProductIds(
          new Set((links as unknown as { included_product_id: string }[]).map((l) => l.included_product_id))
        );
      } else {
        setLinkedImageIds(
          new Set((links as unknown as { image_id: string }[]).map((l) => l.image_id))
        );
      }
      setPreviewImageIds(
        new Set((previews as unknown as { image_id: string }[]).map((l) => l.image_id))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [character.id, product.id, isCollection]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const toggleImageLink = (imageId: string) => {
    setLinkedImageIds((prev) => {
      const next = new Set(prev);
      if (next.has(imageId)) next.delete(imageId);
      else next.add(imageId);
      return next;
    });
  };

  const toggleProductLink = (productId: string) => {
    setLinkedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const togglePreview = (imageId: string) => {
    setPreviewImageIds((prev) => {
      const next = new Set(prev);
      if (next.has(imageId)) next.delete(imageId);
      else next.add(imageId);
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      if (isCollection) {
        const records = Array.from(linkedProductIds).map((id, idx) => ({
          parent_product_id: product.id,
          included_product_id: id,
          sort_order: idx,
        }));
        await adminApi.replaceLinks('product_includes', { parent_product_id: product.id }, records);
      } else {
        const records = Array.from(linkedImageIds).map((id, idx) => ({
          product_id: product.id,
          image_id: id,
          sort_order: idx,
        }));
        await adminApi.replaceLinks('product_images', { product_id: product.id }, records);
      }

      const previewRecords = Array.from(previewImageIds).map((id, idx) => ({
        product_id: product.id,
        image_id: id,
        sort_order: idx,
      }));
      await adminApi.replaceLinks('product_previews', { product_id: product.id }, previewRecords);
      await adminApi.update('products', product.id, { is_adult: isAdult });

      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div>
        <button onClick={onBack} className="flex items-center gap-2 text-sm text-graphite-400 hover:text-white transition-colors mb-4">
          <ArrowLeft size={16} /> Back to Products
        </button>
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div>
      <button onClick={onBack} className="flex items-center gap-2 text-sm text-graphite-400 hover:text-white transition-colors mb-4">
        <ArrowLeft size={16} /> Back to Products
      </button>

      <h2 className="font-display text-lg font-bold text-white mb-1">{product.name}</h2>
      <p className="text-sm text-graphite-500 mb-6">
        {isCollection ? 'Collection — includes other products' : `Delivers ${product.delivery_quality.toUpperCase()} quality`}
      </p>

      {error && <ErrorDisplay message={error} />}

      {/* Delivery images / Included products */}
      <div className="mb-8">
        <div className="flex items-center gap-2 mb-3">
          {isCollection ? <Layers size={18} className="text-yume-300" /> : <Package size={18} className="text-yume-300" />}
          <h3 className="font-medium text-white">
            {isCollection ? 'Included Products' : 'Delivery Images'}
          </h3>
        </div>

        {isCollection ? (
          allProducts.length === 0 ? (
            <EmptyState message="No other products available. Create more products first." />
          ) : (
            <div className="space-y-2">
              {allProducts.map((p) => (
                <label
                  key={p.id}
                  className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={linkedProductIds.has(p.id)}
                    onChange={() => toggleProductLink(p.id)}
                    className="w-4 h-4 rounded accent-yume-500"
                  />
                  <div className="flex-1 min-w-0">
                    <span className="font-medium text-white">{p.name}</span>
                    {p.is_collection && (
                      <span className="badge bg-yume-500/20 text-yume-300 ml-2">Collection</span>
                    )}
                    <span className="text-sm text-graphite-500 ml-2">
                      {p.price} {p.currency}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          )
        ) : images.length === 0 ? (
          <EmptyState message="No images available for this character. Add images first." />
        ) : (
          <div className="space-y-2">
            {images.map((img, idx) => {
              const checked = linkedImageIds.has(img.id);
              return (
                <label
                  key={img.id}
                  className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleImageLink(img.id)}
                    className="w-4 h-4 rounded accent-yume-500"
                  />
                  <span className="text-sm text-graphite-500 w-8 text-center">#{idx + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-graphite-300 truncate">
                      {img.stock_url || <span className="text-graphite-600">No stock URL</span>}
                    </div>
                    <div className="text-sm text-graphite-300 truncate">
                      {img.full_url || <span className="text-graphite-600">No 4K URL</span>}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Preview images */}
      {!isCollection && (
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-3">
            <Eye size={18} className="text-yume-300" />
            <h3 className="font-medium text-white">Preview Images (shown publicly for free)</h3>
          </div>
          {images.length === 0 ? (
            <EmptyState message="No images available." />
          ) : (
            <div className="space-y-2">
              {images.map((img, idx) => (
                <label
                  key={img.id}
                  className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={previewImageIds.has(img.id)}
                    onChange={() => togglePreview(img.id)}
                    className="w-4 h-4 rounded accent-yume-500"
                  />
                  <span className="text-sm text-graphite-500 w-8 text-center">#{idx + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-graphite-300 truncate">
                      {img.stock_url || <span className="text-graphite-600">No stock URL</span>}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 18+ flag: membership/product itself stays, only public covers are gated. */}
      <div className="mb-6 rounded-xl border border-white/10 bg-graphite-900/50 p-4">
        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={isAdult}
            onChange={(e) => setIsAdult(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-white/20 bg-transparent accent-red-500"
          />
          <span>
            <span className="block text-sm font-medium text-white">18+ packs</span>
            <span className="block text-xs text-graphite-500 mt-0.5">
              Covers and previews stay hidden until the visitor confirms their age.
            </span>
          </span>
        </label>
      </div>

      <button onClick={handleSave} disabled={saving} className="btn-primary disabled:opacity-50">
        {saving ? 'Saving...' : 'Save Changes'}
      </button>
    </div>
  );
}
