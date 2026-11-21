import { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';

interface AgeConfirmModalProps {
  open: boolean;
  onAccept: () => void;
  onClose: () => void;
}

/**
 * Модал включения 18+ (ТЗ Т-2, спека 5.4/5.6): перечисляет запрещённый контент
 * (несовершеннолетние, чужие лица/голоса) — это и закон, и требования провайдеров.
 * Кнопка «Включить» активна только при поставленной галке.
 */
export default function AgeConfirmModal({ open, onAccept, onClose }: AgeConfirmModalProps) {
  const { t } = useLang();
  const [checked, setChecked] = useState(false);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-graphite-950/80 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      {/* На маленьком экране окно выше телефона — тогда страница прокручивается,
          а не обрезает верх подтверждения. */}
      <div className="flex min-h-full items-center justify-center p-4">
        <div
          className="w-full max-w-md rounded-2xl border border-white/10 bg-graphite-900 p-6 shadow-2xl my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-2 text-red-400">
              <ShieldAlert size={22} />
              <h3 className="font-display text-lg font-bold text-white">{t.age.title}</h3>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-graphite-400 hover:text-white hover:bg-white/5"
              aria-label={t.age.close}
            >
              <X size={18} />
            </button>
          </div>

          <p className="text-sm text-graphite-300 leading-relaxed mb-3">{t.age.intro}</p>

          <ul className="text-sm text-graphite-400 leading-relaxed mb-5 space-y-1.5 list-disc list-inside">
            {t.age.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>

          <label className="flex items-start gap-3 mb-5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-white/20 bg-transparent accent-yume-500"
            />
            <span className="text-sm text-white font-medium">{t.age.confirm}</span>
          </label>

          <div className="flex gap-2 justify-end">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-graphite-300 hover:text-white hover:bg-white/5 transition-all"
            >
              {t.age.cancel}
            </button>
            <button
              onClick={() => onAccept()}
              disabled={!checked}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                checked
                  ? 'bg-yume-500 text-white hover:bg-yume-400'
                  : 'bg-white/5 text-graphite-400 cursor-not-allowed'
              }`}
            >
              {t.age.enable}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
