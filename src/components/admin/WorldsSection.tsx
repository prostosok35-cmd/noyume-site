import { useState } from 'react';
import { Plus, Pencil, Trash2, ArrowRight } from 'lucide-react';
import { adminApi, type WorldRow } from '@/utils/admin';
import RecordModal, { ConfirmDelete, StatusBadge, LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';

interface WorldsSectionProps {
  worlds: WorldRow[];
  onRefresh: () => Promise<void>;
  onSelectWorld: (world: WorldRow) => void;
}

const worldFields = [
  { key: 'name', label: 'Name', type: 'text' as const, placeholder: 'Genshin Impact' },
  { key: 'slug', label: 'Slug', type: 'text' as const, placeholder: 'genshin-impact' },
  { key: 'cover_url', label: 'Cover', type: 'image' as const, mediaFolder: 'worlds', placeholder: '/media/worlds/moyo-nazvanie.png' },
  { key: 'description', label: 'Description', type: 'textarea' as const },
  { key: 'sort_order', label: 'Sort Order', type: 'number' as const },
  { key: 'is_active', label: 'Active', type: 'checkbox' as const },
];

export default function WorldsSection({ worlds, onRefresh, onSelectWorld }: WorldsSectionProps) {
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<WorldRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = () => {
    setEditing(null);
    setShowModal(true);
  };

  const handleEdit = (world: WorldRow) => {
    setEditing(world);
    setShowModal(true);
  };

  const handleSave = async (record: Record<string, unknown>) => {
    setError('');
    if (editing) {
      await adminApi.update('worlds', editing.id, record);
    } else {
      await adminApi.create('worlds', record);
    }
    await onRefresh();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setLoading(true);
    setError('');
    try {
      await adminApi.delete('worlds', deleteId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setLoading(false);
      setDeleteId(null);
    }
  };

  const handleToggleActive = async (world: WorldRow) => {
    setError('');
    try {
      await adminApi.update('worlds', world.id, { is_active: !world.is_active });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-lg font-bold text-white">Worlds</h2>
        <button onClick={handleCreate} className="btn-primary text-sm">
          <Plus size={16} />
          New World
        </button>
      </div>

      {error && <ErrorDisplay message={error} />}

      {worlds.length === 0 ? (
        <EmptyState message="No worlds yet. Create your first world." />
      ) : (
        <div className="space-y-2">
          {worlds.map((world) => (
            <div
              key={world.id}
              className="flex items-center gap-3 p-3 rounded-xl bg-graphite-900/50 border border-white/5 hover:border-white/10 transition-colors"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-white truncate">{world.name}</span>
                  <StatusBadge active={world.is_active} />
                </div>
                <span className="text-sm text-graphite-500">/{world.slug}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleToggleActive(world)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-graphite-300 hover:text-white hover:bg-white/5 transition-colors"
                >
                  {world.is_active ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  onClick={() => onSelectWorld(world)}
                  className="p-2 rounded-lg text-graphite-400 hover:text-yume-300 hover:bg-white/5 transition-colors"
                  title="View characters"
                >
                  <ArrowRight size={16} />
                </button>
                <button
                  onClick={() => handleEdit(world)}
                  className="p-2 rounded-lg text-graphite-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  <Pencil size={16} />
                </button>
                <button
                  onClick={() => setDeleteId(world.id)}
                  className="p-2 rounded-lg text-graphite-400 hover:text-red-400 hover:bg-white/5 transition-colors"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {loading && <LoadingSpinner />}

      {showModal && (
        <RecordModal
          title={editing ? 'Edit World' : 'New World'}
          fields={worldFields}
          initial={editing ? (editing as unknown as Record<string, unknown>) : undefined}
          onSave={handleSave}
          onClose={() => setShowModal(false)}
        />
      )}

      {deleteId && (
        <ConfirmDelete
          message="Delete this world? All characters, images, and products in it will also be deleted."
          onConfirm={handleDelete}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  );
}
