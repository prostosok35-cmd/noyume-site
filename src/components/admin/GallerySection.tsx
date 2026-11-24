import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, ExternalLink, RefreshCw, X } from 'lucide-react';
import { adminApi, type GalleryModerationRow } from '@/utils/admin';

type Tab = 'pending' | 'approved' | 'rejected';

const TABS: { id: Tab; label: string }[] = [
  { id: 'pending', label: 'На модерации' },
  { id: 'approved', label: 'В галерее' },
  { id: 'rejected', label: 'Отклонённые' },
];

function formatDate(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
}

/** Очередь публичной галереи: одобрение копирует файл в публичный бакет. */
export default function GallerySection() {
  const [tab, setTab] = useState<Tab>('pending');
  const [rows, setRows] = useState<GalleryModerationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (status: Tab) => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.galleryList(status);
      setRows(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить галерею');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  const review = async (row: GalleryModerationRow, decision: 'approve' | 'reject') => {
    setBusyId(row.id);
    setError('');
    try {
      await adminApi.galleryReview(row.id, decision);
      await load(tab);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось обновить работу');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-bold text-white">Публичная галерея</h2>
        <p className="text-xs text-graphite-400">
          Генерации попадают сюда только после одобрения — до этого они приватные.
        </p>
        <button
          onClick={() => void load(tab)}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-graphite-300 hover:bg-white/5"
        >
          <RefreshCw size={13} /> Обновить
        </button>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === item.id
                ? 'border-yume-400/40 bg-yume-500/20 text-yume-100'
                : 'border-white/10 text-graphite-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <p className="py-10 text-center text-sm text-graphite-400">Загружаю…</p>
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-graphite-400">
          {tab === 'pending' ? 'Очередь пуста — новых заявок нет.' : 'Здесь пока пусто.'}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row) => {
            const preview = row.previewUrl || row.url;
            return (
              <article
                key={row.id}
                className="overflow-hidden rounded-xl border border-white/10 bg-graphite-900/60"
              >
                <div className="flex min-h-[170px] items-center justify-center bg-graphite-950/60">
                  {row.kind === 'image' && preview ? (
                    <img
                      src={preview}
                      alt={row.prompt}
                      className="max-h-[60vh] w-full object-contain"
                      loading="lazy"
                    />
                  ) : row.kind === 'video' && preview ? (
                    <video src={preview} controls className="max-h-[60vh] w-full object-contain" preload="metadata" />
                  ) : row.kind === 'audio' && preview ? (
                    <audio src={preview} controls className="w-full px-3" />
                  ) : (
                    <span className="text-xs text-graphite-500">Предпросмотр недоступен</span>
                  )}
                </div>
                <div className="space-y-2 p-3">
                  <p className="line-clamp-2 text-xs text-graphite-200">
                    {row.prompt || 'Без описания'}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-graphite-500">
                    <span className="rounded bg-white/5 px-1.5 py-0.5 uppercase">{row.kind}</span>
                    {row.is_adult && (
                      <span className="rounded bg-red-500/80 px-1.5 py-0.5 font-bold text-white">
                        18+
                      </span>
                    )}
                    {row.model_label && <span>{row.model_label}</span>}
                    <span className="ml-auto">{formatDate(row.created_at)}</span>
                  </div>
                  {row.gallery_note && (
                    <p className="text-[11px] text-amber-300">Причина: {row.gallery_note}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {tab !== 'approved' && (
                      <button
                        onClick={() => void review(row, 'approve')}
                        disabled={busyId === row.id}
                        className="inline-flex items-center gap-1 rounded-lg bg-green-500/20 px-2.5 py-1.5 text-xs font-semibold text-green-200 hover:bg-green-500/30 disabled:opacity-50"
                      >
                        <Check size={13} /> Одобрить
                      </button>
                    )}
                    {tab !== 'rejected' && (
                      <button
                        onClick={() => void review(row, 'reject')}
                        disabled={busyId === row.id}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-500/15 px-2.5 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-50"
                      >
                        <X size={13} /> Отклонить
                      </button>
                    )}
                    {row.url && (
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-graphite-200 hover:bg-white/5"
                      >
                        <ExternalLink size={13} /> Открыть
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
