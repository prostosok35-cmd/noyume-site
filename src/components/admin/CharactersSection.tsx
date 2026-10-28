import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, ArrowRight } from 'lucide-react';
import { adminApi, type WorldRow, type CharacterRow } from '@/utils/admin';
import RecordModal, { ConfirmDelete, StatusBadge, LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';

interface CharactersSectionProps {
  world: WorldRow;
  onSelectCharacter: (character: CharacterRow) => void;
}

const characterFields = [
  { key: 'name', label: 'Name', type: 'text' as const, placeholder: 'Chasca' },
  { key: 'slug', label: 'Slug', type: 'text' as const, placeholder: 'chasca' },
  { key: 'cover_url', label: 'Cover', type: 'image' as const, mediaFolder: 'characters', placeholder: '/media/characters/moyo-nazvanie.png' },
  { key: 'description', label: 'Description', type: 'textarea' as const },
  { key: 'sort_order', label: 'Sort Order', type: 'number' as const },
  { key: 'is_active', label: 'Active', type: 'checkbox' as const },
];

export default function CharactersSection({ world, onSelectCharacter }: CharactersSectionProps) {
  const [characters, setCharacters] = useState<CharacterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<CharacterRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const fetchCharacters = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.list('characters', { world_id: world.id });
      setCharacters(data as unknown as CharacterRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load characters');
    } finally {
      setLoading(false);
    }
  }, [world.id]);

  useEffect(() => {
    fetchCharacters();
  }, [fetchCharacters]);

  const handleSave = async (record: Record<string, unknown>) => {
    if (editing) {
      await adminApi.update('characters', editing.id, record);
    } else {
      await adminApi.create('characters', { ...record, world_id: world.id });
    }
    await fetchCharacters();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await adminApi.delete('characters', deleteId);
      await fetchCharacters();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
    setDeleteId(null);
  };

  const handleToggleActive = async (char: CharacterRow) => {
    setError('');
    try {
      await adminApi.update('characters', char.id, { is_active: !char.is_active });
      await fetchCharacters();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-lg font-bold text-white">
          Characters in <span className="text-yume-300">{world.name}</span>
        </h2>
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
      ) : characters.length === 0 ? (
        <EmptyState message="No characters yet. Create your first character." />
      ) : (
        <div className="space-y-2">
          {characters.map((char) => (
            <div
              key={char.id}
              className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-white truncate">{char.name}</span>
                  <StatusBadge active={char.is_active} />
                </div>
                <span className="text-sm text-graphite-500">/{char.slug}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleToggleActive(char)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-graphite-300 hover:text-white hover:bg-white/5 transition-colors"
                >
                  {char.is_active ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  onClick={() => onSelectCharacter(char)}
                  className="p-2 rounded-lg text-graphite-400 hover:text-yume-300 hover:bg-white/5 transition-colors"
                  title="Manage images & products"
                >
                  <ArrowRight size={16} />
                </button>
                <button
                  onClick={() => {
                    setEditing(char);
                    setShowModal(true);
                  }}
                  className="p-2 rounded-lg text-graphite-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  <Pencil size={16} />
                </button>
                <button
                  onClick={() => setDeleteId(char.id)}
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
          title={editing ? 'Edit Character' : 'New Character'}
          fields={characterFields}
          initial={editing ? (editing as unknown as Record<string, unknown>) : undefined}
          onSave={handleSave}
          onClose={() => setShowModal(false)}
        />
      )}

      {deleteId && (
        <ConfirmDelete
          message="Delete this character? All images and products will also be deleted."
          onConfirm={handleDelete}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  );
}
