import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { adminApi, type CharacterRow, type ImageRow } from '@/utils/admin';
import RecordModal, { ConfirmDelete, LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';

interface ImagesSectionProps {
  character: CharacterRow;
}

const imageFields = [
  { key: 'stock_url', label: 'Stock URL', type: 'text' as const, placeholder: 'https://...' },
  { key: 'full_url', label: 'Full (4K) URL', type: 'text' as const, placeholder: 'https://...' },
  { key: 'sort_order', label: 'Sort Order', type: 'number' as const },
];

export default function ImagesSection({ character }: ImagesSectionProps) {
  const [images, setImages] = useState<ImageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ImageRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const fetchImages = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.list('images', { character_id: character.id });
      setImages(data as unknown as ImageRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load images');
    } finally {
      setLoading(false);
    }
  }, [character.id]);

  useEffect(() => {
    fetchImages();
  }, [fetchImages]);

  const handleSave = async (record: Record<string, unknown>) => {
    if (editing) {
      await adminApi.update('images', editing.id, record);
    } else {
      await adminApi.create('images', { ...record, character_id: character.id });
    }
    await fetchImages();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await adminApi.delete('images', deleteId);
      await fetchImages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
    setDeleteId(null);
  };

  const handleMove = async (image: ImageRow, direction: 'up' | 'down') => {
    const index = images.findIndex((i) => i.id === image.id);
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= images.length) return;

    const swapImage = images[swapIndex];
    setError('');
    try {
      await adminApi.update('images', image.id, { sort_order: swapImage.sort_order });
      await adminApi.update('images', swapImage.id, { sort_order: image.sort_order });
      await fetchImages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reorder failed');
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-lg font-bold text-white">
          Images for <span className="text-yume-300">{character.name}</span>
        </h2>
        <button
          onClick={() => {
            setEditing(null);
            setShowModal(true);
          }}
          className="btn-primary text-sm"
        >
          <Plus size={16} />
          New Image
        </button>
      </div>

      {error && <ErrorDisplay message={error} />}

      {loading ? (
        <LoadingSpinner />
      ) : images.length === 0 ? (
        <EmptyState message="No images yet. Add image URLs manually." />
      ) : (
        <div className="space-y-2">
          {images.map((img, idx) => (
            <div
              key={img.id}
              className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors"
            >
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleMove(img, 'up')}
                  disabled={idx === 0}
                  className="p-1 rounded text-graphite-500 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  onClick={() => handleMove(img, 'down')}
                  disabled={idx === images.length - 1}
                  className="p-1 rounded text-graphite-500 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  <ArrowDown size={14} />
                </button>
              </div>
              <span className="text-sm text-graphite-500 w-8 text-center">#{idx + 1}</span>
              <div className="flex-1 min-w-0 space-y-0.5">
                <div className="text-sm text-graphite-300 truncate">
                  <span className="text-graphite-500">Stock:</span>{' '}
                  {img.stock_url || <span className="text-graphite-600">—</span>}
                </div>
                <div className="text-sm text-graphite-300 truncate">
                  <span className="text-graphite-500">4K:</span>{' '}
                  {img.full_url || <span className="text-graphite-600">—</span>}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    setEditing(img);
                    setShowModal(true);
                  }}
                  className="p-2 rounded-lg text-graphite-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  <Pencil size={16} />
                </button>
                <button
                  onClick={() => setDeleteId(img.id)}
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
          title={editing ? 'Edit Image' : 'New Image'}
          fields={imageFields}
          initial={editing ? (editing as unknown as Record<string, unknown>) : undefined}
          onSave={handleSave}
          onClose={() => setShowModal(false)}
        />
      )}

      {deleteId && (
        <ConfirmDelete
          message="Delete this image? It will be removed from all products that reference it."
          onConfirm={handleDelete}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  );
}
