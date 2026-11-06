import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown, ListPlus } from 'lucide-react';
import { adminApi, type CharacterRow, type ImageRow } from '@/utils/admin';
import RecordModal, { ConfirmDelete, LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';
import { ART_MAX_SIDE } from '@/utils/imageFile';

interface ImagesSectionProps {
  character: CharacterRow;
}

/**
 * Арты галереи: файл льётся в Cloudflare R2 (admin-api → upload-media),
 * разрешение до 2560 px, чтобы 4K-колонка не превращалась в обложку.
 * URL по-прежнему можно вставить руками — например, на старые Pexels-арты.
 */
const imageFields = [
  {
    key: 'stock_url',
    label: 'Сток-арт (превью)',
    type: 'image' as const,
    mediaFolder: 'art',
    imageMaxSide: ART_MAX_SIDE,
    placeholder: 'https://...',
  },
  {
    key: 'full_url',
    label: '4K-арт (если пусто — возьмётся сток)',
    type: 'image' as const,
    mediaFolder: 'art',
    imageMaxSide: ART_MAX_SIDE,
    placeholder: 'https://...',
  },
  { key: 'sort_order', label: 'Sort Order', type: 'number' as const },
];

export default function ImagesSection({ character }: ImagesSectionProps) {
  const [images, setImages] = useState<ImageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ImageRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // Массовый добавок: textarea с URL построчно.
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<string | null>(null);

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

  /**
   * Массовый добавок: вставляешь сколько угодно URL — по одному в строке,
   * каждая строка создаёт картинку. Формат строки:
   *   https://...stock.jpg | https://...full.jpg   (сток + 4K через «|»)
   *   https://...one.jpg                           (один URL = и сток, и 4K)
   * Комментарии (#) и пустые строки игнорируются.
   */
  const handleBulkAdd = async () => {
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    if (lines.length === 0) return;
    setBulkBusy(true);
    setBulkResult(null);
    let ok = 0;
    let fail = 0;
    // sort_order продолжаем после последней существующей картинки.
    const startAt = images.length > 0 ? Math.max(...images.map((i) => i.sort_order ?? 0)) + 1 : 0;
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split('|').map((p) => p.trim());
      const stock = parts[0] || '';
      const full = parts[1] || stock;
      try {
        await adminApi.create('images', {
          character_id: character.id,
          stock_url: stock || null,
          full_url: full || null,
          sort_order: startAt + i,
        });
        ok++;
      } catch {
        fail++;
      }
    }
    setBulkBusy(false);
    setBulkResult(fail === 0 ? `Добавлено картинок: ${ok}` : `Добавлено: ${ok}, ошибок: ${fail}`);
    if (ok > 0) {
      setBulkText('');
      await fetchImages();
    }
  };

  const handleSave = async (record: Record<string, unknown>) => {
    // 4K не обязателен: если загрузили только сток, он же станет полной версией.
    const payload = { ...record };
    if (!payload.full_url && payload.stock_url) payload.full_url = payload.stock_url;
    if (editing) {
      await adminApi.update('images', editing.id, payload);
    } else {
      await adminApi.create('images', { ...payload, character_id: character.id });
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
        <div className="flex items-center gap-2">
          <button onClick={() => setBulkOpen((v) => !v)} className="btn-outline text-sm">
            <ListPlus size={16} />
            Массово
          </button>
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
      </div>

      {bulkOpen && (
        <div className="mb-4 rounded-xl border border-white/10 bg-graphite-900/60 p-4">
          <p className="text-xs text-graphite-400 mb-2">
            По одному URL в строке — каждая строка станет картинкой. Пара «сток | 4K» — через
            вертикальную черту. Одиночный URL вставится и в сток, и в 4K. Порядок — сверху вниз,
            сортировка продолжится после существующих картинок. Это только ссылки; файлы с
            компьютера заливаются через New Image — они уходят в R2.
          </p>
          <textarea
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            rows={6}
            placeholder={'https://cdn.example.com/miyabi-01.jpg | https://cdn.example.com/miyabi-01_4k.jpg\nhttps://cdn.example.com/miyabi-02.jpg\n# это комментарий — игнорируется'}
            className="w-full px-3 py-2 rounded-lg bg-graphite-900 border border-white/10 text-white placeholder-graphite-600 focus:outline-none focus:border-yume-400/60 transition-colors text-sm font-mono"
          />
          <div className="flex items-center gap-3 mt-3">
            <button
              onClick={handleBulkAdd}
              disabled={bulkBusy || !bulkText.trim()}
              className="btn-primary text-sm disabled:opacity-50"
            >
              {bulkBusy ? 'Добавляю…' : 'Добавить все'}
            </button>
            {bulkResult && <span className="text-sm text-graphite-300">{bulkResult}</span>}
          </div>
        </div>
      )}

      {error && <ErrorDisplay message={error} />}

      {loading ? (
        <LoadingSpinner />
      ) : images.length === 0 ? (
        <EmptyState message="Артов пока нет. Нажми New Image и загрузи файл — он уйдёт в R2, ссылка подставится сама." />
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
