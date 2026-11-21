import { useState, useEffect, type ReactNode } from 'react';
import { ImagePlus, Loader2, Plus, Trash2, X } from 'lucide-react';
import type { ProductAttribute } from '@/data/content';
import { adminApi } from '@/utils/admin';
import { mediaUrl } from '@/utils/media';

interface Field {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'checkbox' | 'select' | 'image' | 'list' | 'attributes';
  options?: { value: string; label: string }[];
  placeholder?: string;
  /** Для type === 'image': к какому разделу относится файл (R2, ключ covers/...). */
  mediaFolder?: string;
  /** Для type === 'image': длинная сторона после сжатия (арты — 2560). */
  imageMaxSide?: number;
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
  /** Загрузка обложки: спиннер на конкретном поле. */
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  /** Выбор файла → admin-api.upload-media → URL в поле записи. */
  const handleUpload = async (field: Field, file: File) => {
    setError('');
    setUploadingKey(field.key);
    try {
      const url = await adminApi.uploadMedia(file, { maxSide: field.imageMaxSide });
      setRecord((cur) => ({ ...cur, [field.key]: url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingKey(null);
    }
  };

  useEffect(() => {
    const defaults: Record<string, unknown> = {};
    for (const f of fields) {
      if (initial && initial[f.key] !== undefined) {
        defaults[f.key] = initial[f.key];
      } else if (f.type === 'checkbox') {
        defaults[f.key] = false;
      } else if (f.type === 'list' || f.type === 'attributes') {
        defaults[f.key] = [];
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
        if (f.type === 'list') {
          // Массив строк: в редакторе — текст, элементы разделены пустой строкой.
          const text = Array.isArray(val) ? (val as unknown[]).map(String).join('\n\n') : String(val ?? '');
          cleaned[f.key] = text
            .split(/\n\s*\n/)
            .map((s) => s.trim())
            .filter(Boolean);
        } else if (f.type === 'attributes') {
          // Только заполненные пары: пустая строка в админке не должна
          // превращаться в пустую характеристику на витрине.
          const list = Array.isArray(val) ? (val as ProductAttribute[]) : [];
          cleaned[f.key] = list
            .map((item) => ({
              label: String(item?.label ?? '').trim(),
              value: String(item?.value ?? '').trim(),
            }))
            .filter((item) => item.label && item.value);
        } else if (f.type === 'number') {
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

  /** Пары характеристик: значения хранятся массивом, а не строкой. */
  const getAttributes = (key: string): ProductAttribute[] =>
    Array.isArray(record[key]) ? (record[key] as ProductAttribute[]) : [];

  const setAttribute = (
    key: string,
    index: number,
    patch: Partial<ProductAttribute>,
  ) => {
    const list = [...getAttributes(key)];
    list[index] = { ...list[index], ...patch };
    setRecord({ ...record, [key]: list });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-black/60 p-4 backdrop-blur-sm">
      <div className="card my-auto max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto p-6">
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
              {f.type === 'image' ? (
                <div className="space-y-2">
                  {/* Превью текущего значения: видно, ЧТО стоит до и после */}
                  {typeof record[f.key] === 'string' && record[f.key] ? (
                    <img
                      src={mediaUrl(record[f.key] as string)}
                      alt={f.label}
                      className="h-28 w-full rounded-lg border border-white/10 object-cover"
                    />
                  ) : (
                    <div className="flex h-20 flex-col items-center justify-center rounded-lg border border-dashed border-white/15 text-xs text-graphite-500 px-3 text-center">
                      <span>Файл не выбран</span>
                      <span className="text-[10px] mt-1 text-graphite-600">
                        «Загрузить файл» — картинка уйдёт в Cloudflare R2, ссылка подставится сама. Готовый URL тоже можно вставить.
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <label className="btn-outline cursor-pointer text-xs py-2 px-3 inline-flex items-center gap-1.5">
                      {uploadingKey === f.key ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <ImagePlus size={13} />
                      )}
                      {uploadingKey === f.key ? 'Загрузка…' : 'Загрузить файл'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUpload(f, file);
                          e.target.value = ''; // повторный выбор того же файла работает
                        }}
                      />
                    </label>
                    <input
                      type="text"
                      value={(record[f.key] as string) ?? ''}
                      onChange={(e) => setRecord({ ...record, [f.key]: e.target.value })}
                      placeholder="https://... (или загрузи файл слева)"
                      className="flex-1 px-3 py-2 rounded-lg bg-graphite-900 border border-white/10 text-white placeholder-graphite-500 focus:outline-none focus:border-yume-400/60 transition-colors text-xs"
                    />
                    {record[f.key] ? (
                      <button
                        onClick={() => setRecord({ ...record, [f.key]: '' })}
                        className="text-graphite-400 hover:text-red-300"
                        title="Убрать обложку"
                      >
                        <X size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : f.type === 'attributes' ? (
                <div className="space-y-2">
                  {getAttributes(f.key).map((attr, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <input
                        type="text"
                        value={attr.label}
                        onChange={(e) => setAttribute(f.key, idx, { label: e.target.value })}
                        placeholder="Например: Формат"
                        className="w-2/5 px-3 py-2 rounded-lg bg-graphite-900 border border-white/10 text-white placeholder-graphite-500 focus:outline-none focus:border-yume-400/60 transition-colors text-sm"
                      />
                      <input
                        type="text"
                        value={attr.value}
                        onChange={(e) => setAttribute(f.key, idx, { value: e.target.value })}
                        placeholder="Например: PNG"
                        className="min-w-0 flex-1 px-3 py-2 rounded-lg bg-graphite-900 border border-white/10 text-white placeholder-graphite-500 focus:outline-none focus:border-yume-400/60 transition-colors text-sm"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRecord({
                            ...record,
                            [f.key]: getAttributes(f.key).filter((_, i) => i !== idx),
                          })
                        }
                        className="mt-1.5 p-1.5 rounded-lg text-graphite-400 hover:text-red-300 hover:bg-white/5 transition-colors"
                        title="Удалить характеристику"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setRecord({
                        ...record,
                        [f.key]: [...getAttributes(f.key), { label: '', value: '' }],
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-white/10 text-graphite-300 hover:text-white hover:border-white/25 transition-colors"
                  >
                    <Plus size={13} /> Добавить характеристику
                  </button>
                </div>
              ) : f.type === 'list' ? (
                <textarea                  value={Array.isArray(record[f.key]) ? (record[f.key] as unknown[]).map(String).join('\n\n') : ((record[f.key] as string) || '')}
                  onChange={(e) => setRecord({ ...record, [f.key]: e.target.value })}
                  placeholder={f.placeholder ?? 'Каждый элемент — абзац: элементы разделяются пустой строкой'}
                  rows={4}
                  className="w-full px-3 py-2 rounded-lg bg-graphite-900 border border-white/10 text-white placeholder-graphite-500 focus:outline-none focus:border-yume-400/60 transition-colors text-sm"
                />
              ) : f.type === 'textarea' ? (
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
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-black/60 p-4 backdrop-blur-sm">
      <div className="card my-auto w-full max-w-sm p-6">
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
