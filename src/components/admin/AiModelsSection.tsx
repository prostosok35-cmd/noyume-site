import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, Boxes, Activity } from 'lucide-react';
import { adminApi, getAdminPassword, type AiModelRow } from '@/utils/admin';
import { runHealthCheck } from '@/services/aiModels';
import { modelCost, type CostUnit } from '@/constants/modelCosts';
import { MUSIC_PRICE_FLOOR_RATE_RUB, marginRatio, priceForCost } from '@/constants/economy';
import RecordModal, { ConfirmDelete, StatusBadge, LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';

/**
 * AI Models — студийный каталог (текст/картинки/видео/аудио), управляется
 * отсюда целиком: добавить модель = одна строка в админке, код не трогаем.
 * Ключи провайдеров идут в Secrets edge-function (OFOX_API_KEY /
 * PROBLEMBO_API_TOKEN), НЕ сюда.
 */

const KIND_OPTIONS = [
  { value: 'chat', label: 'chat — текст (чат)' },
  { value: 'image', label: 'image — картинки' },
  { value: 'image-edit', label: 'image-edit — правка референса' },
  { value: 'video', label: 'video — видео' },
  { value: 'tts', label: 'tts — аудио (озвучка)' },
  { value: 'music', label: 'music — музыка' },
  { value: 'sfx', label: 'sfx — звуковые эффекты' },
];

const fields = [
  { key: 'kind', label: 'Type (kind)', type: 'select' as const, options: KIND_OPTIONS },
  { key: 'provider', label: 'Provider', type: 'text' as const, placeholder: 'ofox' },
  { key: 'api_id', label: 'API model id (его видит провайдер)', type: 'text' as const, placeholder: 'openai/gpt-6-luna' },
  { key: 'display_label', label: 'Display name (что видит пользователь)', type: 'text' as const, placeholder: 'GPT-6 Luna' },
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
      { value: 'video-quote', label: 'video-quote — цена по квоте провайдера' },
      { value: 'audio-quote', label: 'audio-quote — аудио по квоте' },
      { value: 'music-gen', label: 'music-gen — фикс. цена за трек' },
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
  music: 'music',
  sfx: 'sfx',
};

export default function AiModelsSection() {
  const [rows, setRows] = useState<AiModelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<AiModelRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const [checkInfo, setCheckInfo] = useState<string | null>(null);
  /** Автопроверка раз в 3 часа (cron) — тумблер ниже. */
  const [autoCheck, setAutoCheck] = useState<boolean | null>(null); // null = ещё загрузили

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
    // Текущее состояние автопроверки читаем из ai_settings (single-row).
    adminApi
      .get('ai_settings', 'true')
      .then((row) => {
        const auto = (row as { auto_check?: boolean } | null)?.auto_check;
        setAutoCheck(auto !== false);
      })
      .catch(() => setAutoCheck(false));
  }, [fetchRows]);

  /** Ручная фоновая проверка: дёргает ai-health и обновляет список.
   *  (определена ПОСЛЕ fetchRows — иначе TDZ-ошибка убивала рендер
   *  всей секции, от этого был чёрный экран). */
  const runCheck = useCallback(async () => {
    setCheckBusy(true);
    setCheckInfo(null);
    try {
      const out = await runHealthCheck(getAdminPassword() ?? undefined);
      const checked = typeof out.checked === 'number' ? out.checked : 0;
      setCheckInfo(`Проверено моделей: ${checked}`);
      await fetchRows();
    } catch (err) {
      setCheckInfo(err instanceof Error ? err.message : 'Проверка не удалась');
    } finally {
      setCheckBusy(false);
    }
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

  /**
   * Поставить цену по формуле «себестоимость × курс × наценка» — тот же
   * расчёт, что зашит в код. Ручная цена может быть ниже, но админка
   * подсветит, что такая модель убыточна.
   */
  const handlePriceByFormula = async (row: AiModelRow) => {
    const cost = modelCost(row.provider, row.api_id);
    if (!cost) {
      setError('Себестоимость этой модели неизвестна — добавь её в modelCosts.ts');
      return;
    }
    setError('');
    try {
      const floorRate = row.kind === 'music' ? MUSIC_PRICE_FLOOR_RATE_RUB : undefined;
      await adminApi.update('ai_models', row.id, { price_y: priceForCost(cost.usd, floorRate) });
      await fetchRows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить цену');
    }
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
        <div className="flex items-center gap-2">
          {/* Тумблер автопроверки: раз в 3 часа по cron. */}
          {autoCheck !== null && (
            <div className="flex items-center gap-2 mr-2">
              <button
                onClick={async () => {
                  const next = !autoCheck;
                  setAutoCheck(next);
                  try {
                    await adminApi.update('ai_settings', 'true', { auto_check: next });
                  } catch (err) {
                    setAutoCheck(!next); // откат, если сервер не принял
                    setError(err instanceof Error ? err.message : 'Не удалось сохранить');
                  }
                }}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  autoCheck ? 'bg-yume-500' : 'bg-graphite-600'
                }`}
                title={autoCheck ? 'Автопроверка включена (раз в 3 часа)' : 'Автопроверка выключена'}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    autoCheck ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
              <span className="text-xs text-graphite-400 whitespace-nowrap">
                Автопроверка
              </span>
            </div>
          )}
          <button
            onClick={runCheck}
            disabled={checkBusy}
            className="btn-outline text-sm disabled:opacity-50"
          >
            <Activity size={16} className={checkBusy ? 'animate-pulse' : ''} />
            {checkBusy ? 'Проверяю…' : 'Проверить сейчас'}
          </button>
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
      </div>

      {checkInfo && (
        <p className="text-sm text-graphite-400 mb-2 flex items-center gap-2">
          <Activity size={14} className="text-yume-300" />
          {checkInfo}
        </p>
      )}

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
                  {row.active && (
                    <span
                      title={
                        row.health_status === 'ok'
                          ? 'Проверено автоматически — модель отвечает'
                          : row.health_status === 'down'
                          ? `Модель не отвечает${row.health_error ? `: ${row.health_error}` : ''}`
                          : 'Ещё не проверялась'
                      }
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        row.health_status === 'ok'
                          ? 'bg-emerald-500/80 text-white'
                          : row.health_status === 'down'
                          ? 'bg-red-500/80 text-white'
                          : 'bg-graphite-700 text-graphite-300'
                      }`}
                    >
                      {row.health_status === 'ok' ? '✓ работает' : row.health_status === 'down' ? '✗ не отвечает' : '? не проверялась'}
                    </span>
                  )}
                  <StatusBadge active={row.active} />
                </div>
                <span className="text-sm text-graphite-500 truncate block">
                  {apiView(row)} · {row.price_y} Y / {row.price_unit}
                </span>
                <CostLine row={row} />
              </div>
              <div className="flex items-center gap-1">
                <PriceByFormula row={row} onApply={() => handlePriceByFormula(row)} />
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
              : { kind: 'chat', provider: 'ofox', rating: 'sfw', price_unit: 'message', price_y: 1, active: true }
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

const COST_UNIT_LABEL: Record<CostUnit, string> = {
  image: 'за картинку',
  edit: 'за правку',
  message: 'за сообщение',
  'voice-200-chars': 'за 200 символов',
  'music-gen': 'за трек',
  video: 'за видео',
  'audio-quote': 'по квоте',
};

const USD = (n: number): string => `$${n < 0.01 ? n.toFixed(4) : n.toFixed(3)}`;

/**
 * Строка экономики модели: сколько платим провайдеру, сколько берём и во
 * сколько раз цена покрывает себестоимость. Красным — если продаём в минус
 * или ниже минимальной маржи (тогда скидка тарифа съедает прибыль).
 */
function CostLine({ row }: { row: AiModelRow }) {
  const cost = modelCost(row.provider, row.api_id);
  if (!cost) {
    return (
      <span className="block text-[11px] text-graphite-600">
        себестоимость неизвестна — маржу не проверить (добавь в modelCosts.ts)
      </span>
    );
  }
  const base = `себестоимость ${USD(cost.usd)} ${COST_UNIT_LABEL[cost.unit]}`;
  const isQuote = row.price_unit === 'video-quote' || row.price_unit === 'audio-quote';
  if (isQuote) {
    return (
      <span className="block text-[11px] text-graphite-600">
        {base} · цена по квоте провайдера (наценка тарифа 1.6/1.4/1.2)
      </span>
    );
  }
  const floorRate = row.kind === 'music' ? MUSIC_PRICE_FLOOR_RATE_RUB : undefined;
  const ratio = marginRatio(row.price_y, cost.usd, floorRate) ?? 0;
  const tone =
    ratio < 1
      ? 'text-red-400'
      : ratio < 1.15
      ? 'text-amber-400'
      : 'text-emerald-400/90';
  return (
    <span className="block text-[11px] text-graphite-600">
      {base} ·{' '}
      <span className={tone}>
        наценка ×{ratio.toFixed(2)}
        {ratio < 1 ? ' — в минус!' : ratio < 1.15 ? ' — тоньше минимальной' : ''}
      </span>
    </span>
  );
}

/** Кнопка «поставить цену по формуле» — видна, только если цена отличается. */
function PriceByFormula({ row, onApply }: { row: AiModelRow; onApply: () => void }) {
  const cost = modelCost(row.provider, row.api_id);
  if (!cost) return null;
  if (row.price_unit === 'video-quote' || row.price_unit === 'audio-quote') return null;
  const suggested = priceForCost(
    cost.usd,
    row.kind === 'music' ? MUSIC_PRICE_FLOOR_RATE_RUB : undefined,
  );
  if (suggested === row.price_y) return null;
  return (
    <button
      onClick={onApply}
      title={`Поставить цену по формуле: ${suggested} Y (себестоимость + 15% после налогов)`}
      className="px-2 py-1.5 rounded-lg text-xs font-medium text-yume-200 hover:text-white hover:bg-yume-500/20 transition-colors whitespace-nowrap"
    >
      ⇄ {suggested} Y
    </button>
  );
}
