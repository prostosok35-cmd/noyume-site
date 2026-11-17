import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Check, AlertTriangle, Lock } from 'lucide-react';
import { priceForModel, studioModelLabel, type StudioModel } from '@/services/aiModels';
import { PLANS, isModelAllowed, type ModelTier, type PlanId } from '@/constants/economy';
import { modelNote } from '@/constants/modelNotes';
import { useLang } from '@/context/LanguageContext';

/**
 * Выпадающий выбор модели чата. Два уровня: сначала провайдер (Ofox/Problembo),
 * затем компания внутри него (OpenAI, Anthropic, Google, xAI, Qwen…). Так
 * список из десятка моделей не превращается в простыню: выбрал производителя —
 * видишь только его модели.
 *
 * Модели выше тарифа не прячем: они видны с замком и названием подписки,
 * чтобы было понятно, что откроется после оплаты. Grok остаётся на Free,
 * дорогие не-Grok модели закрыты тарифом Yume.
 */

const PROVIDER_NAMES: Record<string, string> = {
  ofox: 'Ofox',
  problembo: 'Problembo',
};

interface VendorMeta {
  label: string;
  short: string;
  tone: string;
}

const VENDOR_META: Record<string, VendorMeta> = {
  openai: {
    label: 'OpenAI',
    short: 'GPT',
    tone: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
  },
  anthropic: {
    label: 'Anthropic',
    short: 'Claude',
    tone: 'border-orange-400/30 bg-orange-500/15 text-orange-200',
  },
  google: {
    label: 'Google',
    short: 'Gemini',
    tone: 'border-sky-400/30 bg-sky-500/15 text-sky-200',
  },
  'x-ai': {
    label: 'xAI',
    short: 'Grok',
    tone: 'border-slate-300/30 bg-slate-300/10 text-slate-100',
  },
  qwen: {
    label: 'Alibaba Qwen',
    short: 'Qwen',
    tone: 'border-violet-400/30 bg-violet-500/15 text-violet-200',
  },
  deepseek: {
    label: 'DeepSeek',
    short: 'DS',
    tone: 'border-blue-400/30 bg-blue-500/15 text-blue-200',
  },
  minimax: {
    label: 'MiniMax',
    short: 'MM',
    tone: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  },
  'z-ai': {
    label: 'Zhipu AI',
    short: 'GLM',
    tone: 'border-teal-400/30 bg-teal-500/15 text-teal-200',
  },
  volcengine: {
    label: 'ByteDance',
    short: 'DB',
    tone: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
  },
  problembo: {
    label: 'Problembo',
    short: 'PBO',
    tone: 'border-fuchsia-400/30 bg-fuchsia-500/15 text-fuchsia-200',
  },
};

const FALLBACK_VENDOR: VendorMeta = {
  label: 'Other',
  short: 'AI',
  tone: 'border-white/15 bg-white/5 text-graphite-200',
};

function providerLabel(key: string): string {
  return PROVIDER_NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

/** Компания из api_id (`openai/gpt-6.1-terra` → openai); без слэша — провайдер. */
function vendorKeyOf(model: StudioModel): string {
  const slash = model.api_id.indexOf('/');
  if (slash > 0) return model.api_id.slice(0, slash).toLowerCase();
  return (model.provider || 'other').toLowerCase();
}

function vendorMeta(key: string): VendorMeta {
  return VENDOR_META[key] ?? { ...FALLBACK_VENDOR, label: key, short: key.slice(0, 3).toUpperCase() };
}

interface VendorGroup {
  key: string;
  meta: VendorMeta;
  list: StudioModel[];
}

interface ProviderGroup {
  key: string;
  vendors: VendorGroup[];
}

interface Props {
  models: StudioModel[];
  value: string;
  onChange: (id: string) => void;
  plan: PlanId;
  disabled?: boolean;
  /** Остаток недельного Y-бюджета чата — вместо цены в подвале. */
  freeLeft?: number;
  /** Весь недельный Y-бюджет тарифа (для «X из Y»). */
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
  /** Провайдер выбран явно: «Все» / Ofox / Problembo. */
  const [providerFilter, setProviderFilter] = useState<string>('all');
  /** Компания внутри выбранного провайдера: «Все» / openai / anthropic… */
  const [vendorFilter, setVendorFilter] = useState<string>('all');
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

  const providers = useMemo<ProviderGroup[]>(() => {
    const order: string[] = [];
    const map = new Map<string, StudioModel[]>();
    for (const m of models) {
      if (!map.has(m.provider)) {
        map.set(m.provider, []);
        order.push(m.provider);
      }
      map.get(m.provider)!.push(m);
    }

    return order.map((key) => {
      const list = map.get(key)!;
      const vendorOrder: string[] = [];
      const vendorMap = new Map<string, StudioModel[]>();
      for (const m of list) {
        const vk = vendorKeyOf(m);
        if (!vendorMap.has(vk)) {
          vendorMap.set(vk, []);
          vendorOrder.push(vk);
        }
        vendorMap.get(vk)!.push(m);
      }
      return {
        key,
        vendors: vendorOrder.map((vk) => ({
          key: vk,
          meta: vendorMeta(vk),
          list: vendorMap.get(vk)!,
        })),
      };
    });
  }, [models]);

  /** Компании в текущем срезе провайдера — для второго ряда иконок. */
  const vendorOptions = useMemo(() => {
    const out: { key: string; meta: VendorMeta; count: number }[] = [];
    const index = new Map<string, number>();
    for (const p of providers) {
      if (providerFilter !== 'all' && p.key !== providerFilter) continue;
      for (const v of p.vendors) {
        const at = index.get(v.key);
        if (at === undefined) {
          index.set(v.key, out.length);
          out.push({ key: v.key, meta: v.meta, count: v.list.length });
        } else {
          out[at] = { ...out[at], count: out[at].count + v.list.length };
        }
      }
    }
    return out;
  }, [providers, providerFilter]);

  // Сменили провайдера — компания из старого среза больше не существует.
  const activeVendor =
    vendorFilter !== 'all' && vendorOptions.some((v) => v.key === vendorFilter)
      ? vendorFilter
      : 'all';

  const visibleProviders = useMemo(
    () =>
      providers
        .filter((p) => providerFilter === 'all' || p.key === providerFilter)
        .map((p) => ({
          ...p,
          vendors: p.vendors.filter((v) => activeVendor === 'all' || v.key === activeVendor),
        }))
        .filter((p) => p.vendors.length > 0),
    [providers, providerFilter, activeVendor],
  );

  if (models.length === 0) {
    return <span className="text-xs text-graphite-500">{t.chat.notConnected}</span>;
  }

  const planNameForTier = (tier: ModelTier): string =>
    tier === 'yumePro' ? t.plans.items.pro.name : t.plans.items.yume.name;

  const countIn = (p: ProviderGroup): number =>
    p.vendors.reduce((sum, v) => sum + v.list.length, 0);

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
        <div className="fixed inset-x-2 bottom-2 z-50 max-h-[80dvh] overflow-y-auto rounded-2xl border border-white/10 bg-graphite-900/95 shadow-2xl shadow-black/40 backdrop-blur-xl studio-sheet-enter sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-none sm:w-[360px] sm:max-w-[92vw] sm:overflow-hidden">
          {hiddenAdult > 0 && (
            <p className="px-3 py-2 text-[10px] leading-relaxed text-amber-300/90 border-b border-white/5">
              {t.chat.adultHidden(hiddenAdult)}
            </p>
          )}

          {/* Уровень 1: провайдер. */}
          <div className="flex items-center gap-1.5 px-2.5 pt-2 pb-1 overflow-x-auto scrollbar-hide border-b border-white/5">
            <button
              type="button"
              onClick={() => {
                setProviderFilter('all');
                setVendorFilter('all');
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors ${
                providerFilter === 'all'
                  ? 'bg-yume-500/20 text-yume-200 border border-yume-400/30'
                  : 'text-graphite-400 border border-white/10 hover:text-white'
              }`}
            >
              {t.chat.filterAll} · {models.length}
            </button>
            {providers.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setProviderFilter(p.key);
                  setVendorFilter('all');
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors ${
                  providerFilter === p.key
                    ? 'bg-yume-500/20 text-yume-200 border border-yume-400/30'
                    : 'text-graphite-400 border border-white/10 hover:text-white'
                }`}
              >
                {providerLabel(p.key)} · {countIn(p)}
              </button>
            ))}
          </div>

          {/* Уровень 2: компания внутри провайдера. */}
          {vendorOptions.length > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 overflow-x-auto scrollbar-hide border-b border-white/5">
              <button
                type="button"
                onClick={() => setVendorFilter('all')}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors ${
                  activeVendor === 'all'
                    ? 'border-yume-400/30 bg-yume-500/20 text-yume-200'
                    : 'border-white/10 text-graphite-400 hover:text-white'
                }`}
              >
                {t.chat.allCompanies}
              </button>
              {vendorOptions.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => setVendorFilter(v.key)}
                  title={`${v.meta.label} · ${v.count}`}
                  className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-2 py-1 text-[10px] font-medium whitespace-nowrap transition-colors ${
                    activeVendor === v.key
                      ? 'border-yume-400/40 bg-yume-500/15 text-white'
                      : 'border-white/10 text-graphite-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span
                    className={`flex h-5 min-w-5 items-center justify-center rounded-md border px-1 text-[8px] font-bold ${v.meta.tone}`}
                  >
                    {v.meta.short}
                  </span>
                  {v.meta.label}
                  <span className="text-[9px] text-graphite-500">{v.count}</span>
                </button>
              ))}
            </div>
          )}

          <div className="max-h-[46dvh] overflow-y-auto p-1.5 sm:max-h-80">
            {visibleProviders.map((p) => (
              <div key={p.key}>
                <p className="px-2.5 pt-2 pb-1 text-[10px] uppercase tracking-wider text-graphite-500">
                  {providerLabel(p.key)} · {countIn(p)}
                </p>
                {p.vendors.map((v) => (
                  <div key={v.key}>
                    <p className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-semibold text-graphite-400">
                      {v.meta.label}
                    </p>
                    {v.list.map((m, i) => {
                      const isDown = m.health_status === 'down';
                      const allowed = isModelAllowed(m.tier, plan);
                      const cost = priceForModel(m, plan);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={!allowed}
                          // Фон-проверка бывает ложной (старый health-крон или
                          // временный сбой каталога), поэтому в чате модель можно
                          // выбрать вручную: ошибка честно вернёт Y.
                          onClick={() => {
                            if (!allowed) return;
                            onChange(m.id);
                            setOpen(false);
                          }}
                          title={!allowed ? `${t.gen.lockedBy} ${planNameForTier(m.tier)}` : studioModelLabel(m)}
                          style={{ animationDelay: `${i * 25}ms` }}
                          className={`studio-row-enter w-full text-left px-2.5 py-2 rounded-lg transition-colors ${
                            m.id === value
                              ? 'bg-yume-500/15'
                              : !allowed
                                ? 'opacity-55 cursor-not-allowed'
                                : isDown
                                  ? 'opacity-75 hover:bg-white/5'
                                  : 'hover:bg-white/5'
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
                            {!allowed ? (
                              <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-300 whitespace-nowrap">
                                <Lock size={10} />
                                {planNameForTier(m.tier)}
                              </span>
                            ) : (
                              <span className="text-[11px] text-yume-300 whitespace-nowrap">◆ {cost} Y</span>
                            )}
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
            ))}
          </div>

          <p className="px-3 py-2 text-[10px] text-graphite-600 border-t border-white/5">
            {freeLeft && freeLeft > 0
              ? t.chat.freeLeft(freeLeft, freeTotal ?? PLANS[plan].weeklyChatY)
              : t.chat.costPerMessage(selected ? priceForModel(selected, plan) : 1)}
          </p>
        </div>
      )}
    </div>
  );
}
