import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Check, AlertTriangle } from 'lucide-react';
import {
  priceForModel,
  studioModelLabel,
  type StudioModel,
} from '@/services/aiModels';
import { PLANS, type PlanId } from '@/constants/economy';
import { modelNote } from '@/constants/modelNotes';
import { useLang } from '@/context/LanguageContext';

/**
 * Выпадающий выбор модели чата. Раньше провайдеры прятались за иконками без
 * имён: Venice жил во второй вкладке, и казалось, что «моделей нет». Теперь
 * все провайдеры идут одним списком с заголовками — ничего не спрятано.
 */

const PROVIDER_NAMES: Record<string, string> = {
  vibecode: 'Vibecode',
  venice: 'Venice',
  openrouter: 'OpenRouter',
  lokal: 'Lokal',
};

function providerLabel(key: string): string {
  return PROVIDER_NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

interface Props {
  models: StudioModel[];
  value: string;
  onChange: (id: string) => void;
  plan: PlanId;
  disabled?: boolean;
  /** Остаток бесплатных единиц (неделя + купленное) — вместо цены в подвале. */
  freeLeft?: number;
  /** Сколько всего единиц доступно без денег (для «X из Y»). */
  freeTotal?: number;
  /** Сколько 18+ моделей скрыто без взрослого режима — чтобы не казалось, что их нет. */
  hiddenAdult?: number;
}

export default function ChatModelMenu({
  models,
  value,
  onChange,
  plan,
  disabled,
  freeLeft,
  freeTotal,
  hiddenAdult = 0,
}: Props) {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = models.find((m) => m.id === value);

  // Закрытие по клику вне меню и по Esc — как у обычного выпадающего списка.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const providers = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, StudioModel[]>();
    for (const m of models) {
      if (!map.has(m.provider)) {
        map.set(m.provider, []);
        order.push(m.provider);
      }
      map.get(m.provider)!.push(m);
    }
    return order.map((key) => ({ key, list: map.get(key)! }));
  }, [models]);

  if (models.length === 0) {
    return <span className="text-xs text-graphite-500">{t.chat.notConnected}</span>;
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => !disabled && setOpen((v) => !v)}
        disabled={disabled}
        className="flex items-center gap-2 max-w-full px-3 py-1.5 rounded-xl border border-white/10 bg-graphite-900/60 text-xs text-white hover:border-white/25 transition-all disabled:opacity-50"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t.chat.model}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            selected?.health_status === 'down'
              ? 'bg-red-500'
              : selected?.health_status === 'ok'
                ? 'bg-emerald-400'
                : 'bg-graphite-600'
          }`}
        />
        <span className="truncate">{selected ? studioModelLabel(selected) : t.chat.model}</span>
        <ChevronDown size={13} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-40 mt-2 right-0 w-[320px] max-w-[90vw] rounded-2xl border border-white/10 bg-graphite-900/95 backdrop-blur-xl shadow-2xl shadow-black/40 studio-sheet-enter overflow-hidden">
          {hiddenAdult > 0 && (
            <p className="px-3 py-2 text-[10px] leading-relaxed text-amber-300/90 border-b border-white/5">
              {t.chat.adultHidden(hiddenAdult)}
            </p>
          )}

          <div className="max-h-80 overflow-y-auto p-1.5">
            {providers.map((p) => (
              <div key={p.key}>
                <p className="px-2.5 pt-2 pb-1 text-[10px] uppercase tracking-wider text-graphite-500">
                  {providerLabel(p.key)} · {p.list.length}
                </p>
                {p.list.map((m, i) => {
                  const isDown = m.health_status === 'down';
                  const cost = priceForModel(m, plan);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={isDown}
                      onClick={() => {
                        onChange(m.id);
                        setOpen(false);
                      }}
                      style={{ animationDelay: `${i * 25}ms` }}
                      className={`studio-row-enter w-full text-left px-2.5 py-2 rounded-lg transition-colors ${
                        m.id === value ? 'bg-yume-500/15' : isDown ? 'opacity-55' : 'hover:bg-white/5'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="flex-1 min-w-0 truncate text-[13px] text-white">
                          {studioModelLabel(m)}
                        </span>
                        {m.rating === 'adult' && (
                          <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-red-500/80 text-white">
                            18+
                          </span>
                        )}
                        <span className="text-[11px] text-yume-300 whitespace-nowrap">◆ {cost} Y</span>
                        {m.id === value && <Check size={12} className="text-yume-300" />}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="flex-1 min-w-0 block text-[10px] text-graphite-500 truncate">
                          {modelNote(m.api_id, lang) ?? ''}
                        </span>
                        {isDown && (
                          <span className="inline-flex items-center gap-1 text-[9px] text-amber-400/90 whitespace-nowrap">
                            <AlertTriangle size={9} /> {t.gen.providerDown}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <p className="px-3 py-2 text-[10px] text-graphite-600 border-t border-white/5">
            {freeLeft && freeLeft > 0
              ? t.chat.freeLeft(freeLeft, freeTotal ?? PLANS[plan].weeklyMessages)
              : t.chat.costPerMessage(selected ? priceForModel(selected, plan) : 1)}
          </p>
        </div>
      )}
    </div>
  );
}
