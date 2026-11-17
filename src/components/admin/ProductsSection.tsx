import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, ArrowRight } from 'lucide-react';
import { adminApi, type CharacterRow, type ProductRow } from '@/utils/admin';
import RecordModal, { ConfirmDelete, StatusBadge, LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';
import ProductDetail from '@/components/admin/ProductDetail';

interface ProductsSectionProps {
  character: CharacterRow;
}

const productFields = [
  { key: 'name', label: 'Name', type: 'text' as const, placeholder: 'Nova' },
  { key: 'description', label: 'Description', type: 'textarea' as const },
  { key: 'cover_url', label: 'Cover', type: 'image' as const, mediaFolder: 'products', placeholder: '/media/products/moyo-nazvanie.png' },
  { key: 'price', label: 'Price', type: 'number' as const, placeholder: '49' },
  { key: 'currency', label: 'Currency', type: 'text' as const, placeholder: 'RUB' },
  {
    key: 'delivery_quality',
    label: 'Delivery Quality',
    type: 'select' as const,
    options: [
      { value: 'stock', label: 'Stock' },
      { value: '4k', label: '4K' },
    ],
  },
  { key: 'attributes', label: 'Characteristics (shown on the product page)', type: 'attributes' as const },
  { key: 'is_collection', label: 'Is Collection (includes other products)', type: 'checkbox' as const },
  { key: 'is_adult', label: '18+ (скрывать превью без взрослого режима)', type: 'checkbox' as const },
  { key: 'is_active', label: 'Active', type: 'checkbox' as const },
  { key: 'sort_order', label: 'Sort Order', type: 'number' as const },
];

export default function ProductsSection({ character }: ProductsSectionProps) {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<ProductRow | null>(null);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.list('products', { character_id: character.id });
      setProducts(data as unknown as ProductRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load products');
    } finally {
      setLoading(false);
    }
  }, [character.id]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const handleSave = async (record: Record<string, unknown>) => {
    if (editing) {
      await adminApi.update('products', editing.id, record);
    } else {
      await adminApi.create('products', { ...record, character_id: character.id });
    }
    await fetchProducts();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await adminApi.delete('products', deleteId);
      await fetchProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
    setDeleteId(null);
  };

  const handleToggleActive = async (product: ProductRow) => {
    setError('');
    try {
      await adminApi.update('products', product.id, { is_active: !product.is_active });
      await fetchProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  if (selectedProduct) {
    return (
      <ProductDetail
        product={selectedProduct}
        character={character}
        onBack={() => {
          setSelectedProduct(null);
          fetchProducts();
        }}
      />
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-lg font-bold text-white">
          Products for <span className="text-yume-300">{character.name}</span>
        </h2>
        <button
          onClick={() => {
            setEditing(null);
            setShowModal(true);
          }}
          className="btn-primary text-sm"
        >
          <Plus size={16} />
          New Product
        </button>
      </div>

      {error && <ErrorDisplay message={error} />}

      {loading ? (
        <LoadingSpinner />
      ) : products.length === 0 ? (
        <EmptyState message="No products yet. Create your first product." />
      ) : (
        <div className="space-y-2">
          {products.map((product) => (
            <div
              key={product.id}
              className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-white truncate">{product.name}</span>
                  <StatusBadge active={product.is_active} />
                  {product.is_collection && (
                    <span className="badge bg-yume-500/20 text-yume-300">Collection</span>
                  )}
                  {product.is_adult && (
                    <span className="badge bg-red-500/20 text-red-300">18+</span>
                  )}
                  <span className="badge bg-graphite-700 text-graphite-300">
                    {product.delivery_quality.toUpperCase()}
                  </span>
                </div>
                <span className="text-sm text-graphite-500">
                  {product.price} {product.currency}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleToggleActive(product)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-graphite-300 hover:text-white hover:bg-white/5 transition-colors"
                >
                  {product.is_active ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  onClick={() => setSelectedProduct(product)}
                  className="p-2 rounded-lg text-graphite-400 hover:text-yume-300 hover:bg-white/5 transition-colors"
                  title="Manage images / includes / previews"
                >
                  <ArrowRight size={16} />
                </button>
                <button
                  onClick={() => {
                    setEditing(product);
                    setShowModal(true);
                  }}
                  className="p-2 rounded-lg text-graphite-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  <Pencil size={16} />
                </button>
                <button
                  onClick={() => setDeleteId(product.id)}
                  className="p-2 rounded-lg text-graphite-400 hover:text-red-400 hover:bg-white/5 transition-colors"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <RecordModal
          title={editing ? 'Edit Product' : 'New Product'}
          fields={productFields}
          initial={editing ? (editing as unknown as Record<string, unknown>) : undefined}
          onSave={handleSave}
          onClose={() => setShowModal(false)}
        />
      )}

      {deleteId && (
        <ConfirmDelete
          message="Delete this product? All linked images and collection references will also be removed."
          onConfirm={handleDelete}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  );
}
