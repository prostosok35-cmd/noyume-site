import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, Boxes } from 'lucide-react';
import { adminApi, type AiModelRow } from '@/utils/admin';
import RecordModal, { ConfirmDelete, StatusBadge, LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';

/**
 * AI Models — студийный каталог (текст/картинки/видео/аудио), управляется
 * отсюда целиком: добавить модель = одна строка в админке, код не трогаем.
 * Ключи провайдеров идут в Secrets edge-function (AI_API_KEY/AI_BASE_URL),
 * НЕ сюда.
 */

const KIND_OPTIONS = [
  { value: 'chat', label: 'chat — текст (чат)' },
  { value: 'image', label: 'image — картинки' },
  { value: 'image-edit', label: 'image-edit — правка референса' },
  { value: 'video', label: 'video — видео' },
  { value: 'tts', label: 'tts — аудио (озвучка)' },
];

const fields = [
  { key: 'kind', label: 'Type (kind)', type: 'select' as const, options: KIND_OPTIONS },
  { key: 'provider', label: 'Provider', type: 'text' as const, placeholder: 'vibecode' },
  { key: 'api_id', label: 'API model id (его видит провайдер)', type: 'text' as const, placeholder: 'grok-4-7' },
  { key: 'display_label', label: 'Display name (что видит пользователь)', type: 'text' as const, placeholder: 'Grok 4.7' },
  {
    key: 'rating',
    label: 'Rating',
    type: 'select' as const,
    options: [
      { value: 'sfw', label: 'SFW' },
      { value: 'adult', label: '18+' },
    ],
  },
  {
    key: 'tier',
    label: 'Tier gate (пусто = доступна всем)',
    type: 'select' as const,
    options: [
      { value: '', label: '— без гейта —' },
      { value: 'free', label: 'free' },
      { value: 'yume', label: 'yume' },
      { value: 'yumePro', label: 'yumePro' },
    ],
  },
  { key: 'price_y', label: 'Price (Y за 1 действие)', type: 'number' as const, placeholder: '3' },
  {
    key: 'price_unit',
    label: 'Price unit',
    type: 'select' as const,
    options: [
      { value: 'message', label: 'message — за сообщение' },
      { value: 'image', label: 'image — за картинку' },
      { value: 'edit', label: 'edit — за правку' },
      { value: 'voice-200-chars', label: 'voice-200-chars — TTS' },
      { value: 'video-quote', label: 'video-quote — цена по квоте' },
    ],
  },
  { key: 'tags', label: 'Tags (через запятую)', type: 'text' as const, placeholder: 'аниме, эконом' },
  { key: 'sort_order', label: 'Sort Order', type: 'number' as const },
  { key: 'active', label: 'Active', type: 'checkbox' as const },
  { key: 'inactive_reason', label: 'Inactive reason (если выключена)', type: 'text' as const, placeholder: 'нет поддержки у провайдера' },
];

const KIND_LABEL: Record<string, string> = {
  chat: 'chat',
  image: 'image',
  'image-edit': 'image-edit',
  video: 'video',
  tts: 'tts',
};

export default function AiModelsSection() {
  const [rows, setRows] = useState<AiModelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<AiModelRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.list('ai_models');
      setRows(data as unknown as AiModelRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI models');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  const handleSave = async (record: Record<string, unknown>) => {
    const clean = { ...record };
    if (!clean.tier) clean.tier = null;
    if (typeof clean.tags === 'string') {
      clean.tags = clean.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
    }
    if (editing) {
      await adminApi.update('ai_models', editing.id, clean);
    } else {
      await adminApi.create('ai_models', clean);
    }
    await fetchRows();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await adminApi.delete('ai_models', deleteId);
      await fetchRows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
    setDeleteId(null);
  };

  const handleToggleActive = async (row: AiModelRow) => {
    setError('');
    try {
      await adminApi.update('ai_models', row.id, { active: !row.active });
      await fetchRows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Boxes size={18} className="text-yume-300" />
            AI Models
          </h2>
          <p className="text-sm text-graphite-400 mt-1">
            Каталог Студии: текст, картинки, видео, аудио. Включил модель — она сразу на сайте,
            без изменений кода.
          </p>
        </div>
        <button
          onClick={() => {
            setEditing(null);
            setShowModal(true);
          }}
          className="btn-primary text-sm"
        >
          <Plus size={16} />
          New Model
        </button>
      </div>

      {error && <ErrorDisplay message={error} />}

      {loading ? (
        <LoadingSpinner />
      ) : rows.length === 0 ? (
        <EmptyState message="No AI models yet — добавить первую" />
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <div
              key={row.id}
              className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors"
            >
              <div className="w-10 h-10 rounded-lg border border-white/10 shrink-0 flex items-center justify-center bg-graphite-800">
                <Boxes size={14} className="text-graphite-400" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-white truncate">
                    {row.display_label || row.api_id}
                  </span>
                  <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-yume-500/20 text-yume-200">
                    {KIND_LABEL[row.kind] ?? row.kind}
                  </span>
                  {row.rating === 'adult' && (
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-500/80 text-white">18+</span>
                  )}
                  {row.tier && (
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-white/10 text-graphite-300">
                      tier: {row.tier}
                    </span>
                  )}
                  <StatusBadge active={row.active} />
                </div>
                <span className="text-sm text-graphite-500 truncate block">
                  {apiView(row)} · {row.price_y} Y / {row.price_unit}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleToggleActive(row)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-graphite-300 hover:text-white hover:bg-white/5 transition-colors"
                >
                  {row.active ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  onClick={() => {
                    setEditing(row);
                    setShowModal(true);
                  }}
                  className="p-2 rounded-lg text-graphite-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  <Pencil size={16} />
                </button>
                <button
                  onClick={() => setDeleteId(row.id)}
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
          title={editing ? 'Edit AI Model' : 'New AI Model'}
          fields={fields}
          initial={
            editing
              ? {
                  ...(editing as unknown as Record<string, unknown>),
                  tier: editing.tier ?? '',
                  tags: editing.tags.join(', '),
                }
              : { kind: 'chat', provider: 'vibecode', rating: 'sfw', price_unit: 'image', price_y: 1, active: true }
          }
          onSave={handleSave}
          onClose={() => setShowModal(false)}
        />
      )}

      {deleteId && (
        <ConfirmDelete
          message="Delete this AI model? It disappears from the Studio immediately (history entries keep their labels)."
          onConfirm={handleDelete}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  );
}

function apiView(row: AiModelRow): string {
  const id = row.api_id;
  return `${row.provider} · ${id}`;
}
