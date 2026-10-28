import { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Pencil, Trash2, MessageCircle, Sparkles } from 'lucide-react';
import {
  adminApi,
  type ChatCharacterRow,
  type WorldRow,
} from '@/utils/admin';
import { mediaUrl } from '@/utils/media';
import RecordModal, { ConfirmDelete, StatusBadge, LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';

/**
 * Ростер чат-персонажей. Персона — промпт на сервере: пользовательWebsite
 * видит только имя/аватар/tagline. Категория sfw|adult: 18+ карточки
 * в чате заперты, пока не включён взрослый режим.
 */
const baseFields = [
  { key: 'name', label: 'Name', type: 'text' as const, placeholder: 'NoYume-chan' },
  { key: 'tagline', label: 'Tagline (visible in list)', type: 'text' as const, placeholder: 'Ночная чародейка на твоей частоте' },
  { key: 'avatar_url', label: 'Avatar', type: 'image' as const, mediaFolder: 'chat-avatars', placeholder: '/media/chat-avatars/moyo-nazvanie.png' },
  {
    key: 'category',
    label: 'Category',
    type: 'select' as const,
    options: [
      { value: 'sfw', label: 'SFW' },
      { value: 'adult', label: '18+ (locked without adult mode)' },
    ],
  },
  { key: 'description', label: 'Description (shown on profile page)', type: 'textarea' as const, placeholder: 'Кто она, характер, почему интересно разговориться…' },
  { key: 'system_prompt', label: 'Persona prompt (sent by server)', type: 'textarea' as const, placeholder: 'Ты — ролевой собеседник… держись в образе…' },
  { key: 'personality', label: 'Personality (личность: манера речи, ценности, слабости)', type: 'textarea' as const, placeholder: 'Дерзкая, но заботливая; говорит короткими фразами, любит шутить над собеседником…' },
  { key: 'scenario', label: 'Scenario (сценарий: где вы, что происходит)', type: 'textarea' as const, placeholder: 'Поздний вечер, крыша многоэтажки, вы сидите рядом и смотрите на город…' },
  { key: 'first_message', label: 'First message (приветствие, от лица персонажа)', type: 'textarea' as const, placeholder: '*оглядывается через плечо* О, ты всё-таки пришёл…' },
  { key: 'alt_greetings', label: 'Alt greetings (альтернативные приветствия, каждое — абзац)', type: 'list' as const },
  { key: 'example_dialogue', label: 'Example dialogue (примеры диалогов: {{user}} / {{char}})', type: 'textarea' as const, placeholder: '{{user}}: Привет!\n{{char}}: *усмехается* Ну надо же, ты жив…' },
  { key: 'spontaneity', label: 'Spontaneity 0–100 (живость: неожиданные эмоции/ходы)', type: 'number' as const },
  { key: 'mood', label: 'Mood (текущее состояние: tired / excited / flirty…)', type: 'text' as const, placeholder: 'весёлая, но немного уставшая' },
  { key: 'unexpected_chance', label: 'Unexpected event chance 0–100 (%)', type: 'number' as const },
  { key: 'sort_order', label: 'Sort Order', type: 'number' as const },
  { key: 'is_active', label: 'Active', type: 'checkbox' as const },
];

export default function ChatCharactersSection() {
  const [rows, setRows] = useState<ChatCharacterRow[]>([]);
  /** Миры нужны для селекта: персонаж привязан к миру и в чате, и в игре. */
  const [worlds, setWorlds] = useState<WorldRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ChatCharacterRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.list('chat_characters');
      setRows(data as unknown as ChatCharacterRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chat characters');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  useEffect(() => {
    let alive = true;
    adminApi
      .list('worlds')
      .then((data) => alive && setWorlds((data as WorldRow[]) ?? []))
      .catch(() => alive && setWorlds([]));
    return () => {
      alive = false;
    };
  }, []);

  /**
   * Поля формы: мир вставляется третьим (после имени и tagline). useMemo —
   * потому что RecordModal сбрасывает черновик при смене идентичности массива,
   * и новая ссылка на каждом рендере стёрла бы ввод.
   */
  const fields = useMemo(
    () => [
      baseFields[0],
      baseFields[1],
      {
        key: 'world_id',
        label: 'Мир (игра и каталог; пусто — без мира)',
        type: 'select' as const,
        options: [
          { value: '', label: '— без мира —' },
          ...worlds.map((w) => ({ value: w.id, label: w.name })),
        ],
      },
      ...baseFields.slice(2),
    ],
    [worlds],
  );

  const handleSave = async (record: Record<string, unknown>) => {
    if (editing) {
      await adminApi.update('chat_characters', editing.id, record);
    } else {
      await adminApi.create('chat_characters', record);
    }
    await fetchRows();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await adminApi.delete('chat_characters', deleteId);
      await fetchRows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
    setDeleteId(null);
  };

  const handleToggleActive = async (row: ChatCharacterRow) => {
    setError('');
    try {
      await adminApi.update('chat_characters', row.id, { is_active: !row.is_active });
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
            <MessageCircle size={18} className="text-yume-300" />
            Chat Characters
          </h2>
          <p className="text-sm text-graphite-400 mt-1">
            Ростер чата. Персоны хранятся скрыто, пользователь видит только имя/tagline/аватар.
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
          New Character
        </button>
      </div>

      {error && <ErrorDisplay message={error} />}

      {loading ? (
        <LoadingSpinner />
      ) : rows.length === 0 ? (
        <EmptyState message="No chat characters yet — создать первого" />
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <div
              key={row.id}
              className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors"
            >
              <div className="w-10 h-10 rounded-lg overflow-hidden border border-white/10 shrink-0 flex items-center justify-center bg-graphite-800">
                {row.avatar_url ? (
                  <img src={mediaUrl(row.avatar_url)} alt={row.name} className="w-full h-full object-cover" />
                ) : (
                  <Sparkles size={14} className="text-graphite-500" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-white truncate">{row.name}</span>
                  <StatusBadge active={row.is_active} />
                  {row.category === 'adult' && (
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-500/80 text-white">18+</span>
                  )}
                </div>
                {row.tagline && (
                  <span className="text-sm text-graphite-500 truncate block">{row.tagline}</span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleToggleActive(row)}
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
          title={editing ? 'Edit Chat Character' : 'New Chat Character'}
          fields={fields}
          initial={editing ? (editing as unknown as Record<string, unknown>) : undefined}
          onSave={handleSave}
          onClose={() => setShowModal(false)}
        />
      )}

      {deleteId && (
        <ConfirmDelete
          message="Delete this chat character? Existing conversations keep local history but the roster entry disappears."
          onConfirm={handleDelete}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  );
}
