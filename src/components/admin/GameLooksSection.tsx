import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Gamepad2, Sparkles } from 'lucide-react';
import {
  adminApi,
  type ChatCharacterRow,
  type GameLookRow,
  type WorldRow,
} from '@/utils/admin';
import { mediaUrl } from '@/utils/media';
import RecordModal, {
  ConfirmDelete,
  EmptyState,
  ErrorDisplay,
  LoadingSpinner,
  StatusBadge,
} from '@/components/admin/RecordModal';

/**
 * Образы игры: предметы коллекции, которые открываются за очки.
 *
 * Здесь только контент — арт, цена в очках и редкость. Очки и разблокировки
 * клиент не пишет: ими владеет edge-функция game-api (таблицы game_players
 * и game_unlocks закрыты от anon). Цена в очках — не Y: за Y продаются
 * только бустеры, и это настраивается в коде game-api.
 */
const RARITY_LABEL: Record<number, string> = {
  1: 'Обычный',
  2: 'Редкий',
  3: 'Легендарный',
};

export default function GameLooksSection() {
  const [rows, setRows] = useState<GameLookRow[]>([]);
  const [characters, setCharacters] = useState<ChatCharacterRow[]>([]);
  const [worlds, setWorlds] = useState<WorldRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<GameLookRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [looks, chars, worldRows] = await Promise.all([
        adminApi.list('game_looks'),
        adminApi.list('chat_characters'),
        adminApi.list('worlds'),
      ]);
      setRows((looks as GameLookRow[]) ?? []);
      setCharacters((chars as ChatCharacterRow[]) ?? []);
      setWorlds((worldRows as WorldRow[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить образы');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const worldName = useCallback(
    (worldId: string | null) => worlds.find((w) => w.id === worldId)?.name ?? '',
    [worlds],
  );

  const characterById = useMemo(
    () => new Map(characters.map((c) => [c.id, c])),
    [characters],
  );

  /** Селект персонажа: имя + мир, чтобы не путать одинаковые имена. */
  const fields = useMemo(
    () => [
      {
        key: 'character_id',
        label: 'Персонаж',
        type: 'select' as const,
        options: characters.map((c) => ({
          value: c.id,
          label: `${c.name}${worldName(c.world_id) ? ` · ${worldName(c.world_id)}` : ''}`,
        })),
      },
      { key: 'title', label: 'Название образа', type: 'text' as const, placeholder: 'Образ I' },
      {
        key: 'art_url',
        label: 'Арт образа (пусто — покажется аватар персонажа)',
        type: 'image' as const,
        mediaFolder: 'game-looks',
      },
      {
        key: 'rarity',
        label: 'Редкость',
        type: 'select' as const,
        options: [
          { value: '1', label: '1 — Обычный' },
          { value: '2', label: '2 — Редкий' },
          { value: '3', label: '3 — Легендарный' },
        ],
      },
      {
        key: 'price',
        label: 'Цена в очках (за тапы, не Y)',
        type: 'number' as const,
        placeholder: '150',
      },
      {
        key: 'quote',
        label: 'Реплика образа (показывается в осмотре)',
        type: 'textarea' as const,
        placeholder: '«Ты правда пришёл… я думала, ты забудешь.»',
      },
      { key: 'sort_order', label: 'Sort Order', type: 'number' as const },
      { key: 'is_active', label: 'Active', type: 'checkbox' as const },
    ],
    [characters, worldName],
  );

  const handleSave = async (record: Record<string, unknown>) => {
    const payload: Record<string, unknown> = {
      ...record,
      // Select отдаёт строки, в БД rarity/price — целые.
      rarity: Number(record.rarity) || 1,
      price: Math.max(0, Number(record.price) || 0),
    };
    if (editing) {
      await adminApi.update('game_looks', editing.id, payload);
    } else {
      await adminApi.create('game_looks', payload);
    }
    await fetchAll();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await adminApi.delete('game_looks', deleteId);
      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
    setDeleteId(null);
  };

  const handleToggleActive = async (row: GameLookRow) => {
    setError('');
    try {
      await adminApi.update('game_looks', row.id, { is_active: !row.is_active });
      await fetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const sorted = useMemo(
    () =>
      [...rows].sort((a, b) => {
        const ca = characterById.get(a.character_id)?.name ?? '';
        const cb = characterById.get(b.character_id)?.name ?? '';
        return ca.localeCompare(cb) || a.price - b.price || a.sort_order - b.sort_order;
      }),
    [rows, characterById],
  );

  return (
    <div>
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Gamepad2 size={18} className="text-yume-300" />
            Игра · образы
          </h2>
          <p className="text-sm text-graphite-400 mt-1">
            Образы открываются за очки с тапов. Цена — в очках, не в Y; очки и коллекцию
            считает серверная функция game-api.
          </p>
        </div>
        <button
          onClick={() => {
            setEditing(null);
            setShowModal(true);
          }}
          disabled={characters.length === 0}
          className="btn-primary text-sm shrink-0 disabled:opacity-50"
          title={characters.length === 0 ? 'Сначала создай чат-персонажа' : undefined}
        >
          <Plus size={16} />
          New Look
        </button>
      </div>

      {error && <ErrorDisplay message={error} />}

      {characters.length === 0 && !loading && (
        <p className="text-sm text-amber-300/90 mb-4">
          Нет ни одного чат-персонажа — образ добавить не к кому. Создай его в «Chat
          Characters» и укажи мир.
        </p>
      )}

      {loading ? (
        <LoadingSpinner />
      ) : sorted.length === 0 ? (
        <EmptyState
          message="Образов пока нет — добавь первый, и он сразу появится в игре"
          action={
            characters.length > 0 ? (
              <button
                onClick={() => {
                  setEditing(null);
                  setShowModal(true);
                }}
                className="btn-outline"
              >
                <Plus size={16} />
                Добавить образ
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-2">
          {sorted.map((row) => {
            const character = characterById.get(row.character_id);
            const art = mediaUrl(row.art_url || character?.avatar_url || '');
            return (
              <div
                key={row.id}
                className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors"
              >
                <div className="w-10 h-14 rounded-lg overflow-hidden border border-white/10 shrink-0 flex items-center justify-center bg-graphite-800">
                  {art ? (
                    <img src={art} alt={row.title} className="w-full h-full object-cover" />
                  ) : (
                    <Sparkles size={14} className="text-graphite-500" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-white truncate">{row.title}</span>
                    <StatusBadge active={row.is_active} />
                    <span className="badge bg-yume-500/15 text-yume-200">
                      {RARITY_LABEL[row.rarity] ?? row.rarity}
                    </span>
                  </div>
                  <span className="text-sm text-graphite-500 truncate block">
                    {character?.name ?? 'персонаж удалён'}
                    {character && worldName(character.world_id)
                      ? ` · ${worldName(character.world_id)}`
                      : ''}
                  </span>
                </div>

                <span className="text-sm text-graphite-300 tabular-nums shrink-0">
                  {row.price} очк.
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => void handleToggleActive(row)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-graphite-300 hover:text-white hover:bg-white/5 transition-colors"
                  >
                    {row.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                  <button
                    onClick={() => {
                      setEditing(row);
                      setShowModal(true);
                    }}
                    className="p-2 rounded-lg text-graphite-400 hover:text-white hover:bg-white/5 transition-colors"
                    title="Редактировать"
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    onClick={() => setDeleteId(row.id)}
                    className="p-2 rounded-lg text-graphite-400 hover:text-red-400 hover:bg-white/5 transition-colors"
                    title="Удалить"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showModal && (
        <RecordModal
          title={editing ? 'Edit Look' : 'New Look'}
          fields={fields}
          initial={editing ? (editing as unknown as Record<string, unknown>) : undefined}
          onSave={handleSave}
          onClose={() => setShowModal(false)}
        />
      )}

      {deleteId && (
        <ConfirmDelete
          message="Удалить образ? Если кто-то его уже открыл, запись из коллекции тоже исчезнет."
          onConfirm={() => void handleDelete()}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  );
}
