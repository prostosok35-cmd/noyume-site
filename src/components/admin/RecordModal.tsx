import { useState, useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface Field {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'checkbox' | 'select';
  options?: { value: string; label: string }[];
  placeholder?: string;
}

interface RecordModalProps {
  title: string;
  fields: Field[];
  initial?: Record<string, unknown>;
  onSave: (record: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}

export default function RecordModal({ title, fields, initial, onSave, onClose }: RecordModalProps) {
  const [record, setRecord] = useState<Record<string, unknown>>(initial || {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const defaults: Record<string, unknown> = {};
    for (const f of fields) {
      if (initial && initial[f.key] !== undefined) {
        defaults[f.key] = initial[f.key];
      } else if (f.type === 'checkbox') {
        defaults[f.key] = false;
      } else if (f.type === 'number') {
        defaults[f.key] = 0;
      } else if (f.type === 'select' && f.options && f.options.length > 0) {
        defaults[f.key] = f.options[0].value;
      } else {
        defaults[f.key] = '';
      }
    }
    setRecord({ ...defaults, ...(initial || {}) });
  }, [initial, fields]);

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const cleaned: Record<string, unknown> = {};
      for (const f of fields) {
        const val = record[f.key];
        if (f.type === 'number') {
          cleaned[f.key] = val === '' || val === null ? 0 : Number(val);
        } else if (f.type === 'checkbox') {
          cleaned[f.key] = Boolean(val);
        } else {
          cleaned[f.key] = val === '' ? null : val;
        }
      }
      await onSave(cleaned);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto card p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg font-bold text-white">{title}</h2>
          <button onClick={onClose} className="text-graphite-400 hover:text-white transition-colors">
            <X size={20} />
          </button>
        </div>
        <div className="space-y-4">
          {fields.map((f) => (
            <div key={f.key}>
              <label className="block text-sm font-medium text-graphite-300 mb-1.5">{f.label}</label>
              {f.type === 'textarea' ? (
                <textarea
                  value={(record[f.key] as string) || ''}
                  onChange={(e) => setRecord({ ...record, [f.key]: e.target.value })}
                  placeholder={f.placeholder}
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg bg-graphite-900 border border-white/10 text-white placeholder-graphite-500 focus:outline-none focus:border-yume-400/60 transition-colors text-sm"
                />
              ) : f.type === 'checkbox' ? (
                <button
                  onClick={() => setRecord({ ...record, [f.key]: !record[f.key] })}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    record[f.key] ? 'bg-yume-500' : 'bg-graphite-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      record[f.key] ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              ) : f.type === 'select' ? (
                <select
                  value={(record[f.key] as string) || ''}
                  onChange={(e) => setRecord({ ...record, [f.key]: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-graphite-900 border border-white/10 text-white focus:outline-none focus:border-yume-400/60 transition-colors text-sm"
                >
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={f.type === 'number' ? 'number' : 'text'}
                  value={(record[f.key] as string | number) ?? ''}
                  onChange={(e) => setRecord({ ...record, [f.key]: e.target.value })}
                  placeholder={f.placeholder}
                  className="w-full px-3 py-2 rounded-lg bg-graphite-900 border border-white/10 text-white placeholder-graphite-500 focus:outline-none focus:border-yume-400/60 transition-colors text-sm"
                />
              )}
            </div>
          ))}
        </div>
        {error && <p className="text-sm text-red-400 mt-3">{error}</p>}
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="btn-outline flex-1">
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving} className="btn-primary flex-1 disabled:opacity-50">
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDelete({
  message,
  onConfirm,
  onCancel,
}: {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm card p-6">
        <p className="text-graphite-200 mb-4">{message}</p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="btn-outline flex-1">
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-red-500/40 bg-red-500/20 text-sm font-medium text-red-200 transition-all duration-300 hover:bg-red-500/30 hover:text-white active:scale-95"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

export function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`badge ${
        active ? 'bg-green-500/20 text-green-300' : 'bg-graphite-700 text-graphite-400'
      }`}
    >
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}

export function LoadingSpinner() {
  return (
    <div className="flex items-center justify-center py-12">
      <div className="w-8 h-8 border-2 border-yume-400/30 border-t-yume-400 rounded-full animate-spin" />
    </div>
  );
}

export function ErrorDisplay({ message }: { message: string }) {
  return <p className="text-sm text-red-400 py-4">{message}</p>;
}

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="text-center py-12">
      <p className="text-graphite-400 mb-4">{message}</p>
      {action}
    </div>
  );
}
