import { useMemo, useState } from 'react';
import { Cpu, Boxes, Sparkles, Wand2, Lock, Check, AlertTriangle, Layers } from 'lucide-react';
import {
  priceForModel,
  providerRank,
  studioModelLabel,
  type StudioKind,
  type StudioModel,
} from '@/services/aiModels';
import { useLang } from '@/context/LanguageContext';
import { useAdultMode } from '@/context/AdultModeContext';
import {
  PLANS,
  discountPercent,
  isModelAllowed,
  type ModelTier,
  type PlanId,
} from '@/constants/economy';
import { modelNote } from '@/constants/modelNotes';

/**
 * Модели Студии одной компактной панелью:
 *   сверху ряд иконок провайдеров (без имён — просто «Провайдер 1/2/…»),
 *   ниже — модели ВЫБРАННОГО провайдера, сгруппированные по инструментам.
 * Ничего не надо листать каруселью: один клик по иконке — и перед тобой его
 * модели, цены и то, что закрыто тарифом.
 */

const PROVIDER_ICONS = [Cpu, Boxes, Sparkles, Wand2];

interface Props {
  /** Модели, доступные на текущем тарифе. */
  models: StudioModel[];
  /** Модели выше тарифа — показываем закрытыми, чтобы было видно, что есть. */
  locked: StudioModel[];
  value: string;
  onChange: (id: string) => void;
  plan: PlanId;
  /** Меняется при смене инструмента — сбрасывает выбранного провайдера. */
  toolKey?: string;
}

/** Цена строки: фиксированная (со скидкой тарифа) или «по квоте». */
function PriceTag({ model, plan }: { model: StudioModel; plan: PlanId }) {
  const { t } = useLang();
  const isQuote = model.price_unit === 'video-quote' || model.price_unit === 'audio-quote';
  if (isQuote) {
    return <span className="text-[11px] text-graphite-400 whitespace-nowrap">{t.gen.byQuote}</span>;
  }
  const discounted = priceForModel(model, plan);
  const hasDiscount = discounted < model.price_y;
  return (
    <span className="text-xs whitespace-nowrap">
      {hasDiscount && <span className="text-graphite-500 line-through mr-1">{model.price_y}</span>}
      <span className="text-yume-300 font-semibold">◆ {discounted} Y</span>
    </span>
  );
}

export default function ProviderBoard({ models, locked, value, onChange, plan, toolKey }: Props) {
  const { t, lang } = useLang();
  const { adult } = useAdultMode();
  const [picked, setPicked] = useState<string | null>(null);

  /** Группировка по провайдеру (порядок — первый вход в список). */
  const providers = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, StudioModel[]>();
    for (const m of [...models, ...locked]) {
      if (!map.has(m.provider)) {
        map.set(m.provider, []);
        order.push(m.provider);
      }
      map.get(m.provider)!.push(m);
    }
    return order
      .slice()
      .sort((a, b) => providerRank(a) - providerRank(b))
      .map((key, i) => {
      const list = map.get(key)!;
      const byKind = new Map<StudioKind, StudioModel[]>();
      for (const m of list) {
        if (!byKind.has(m.kind)) byKind.set(m.kind, []);
        byKind.get(m.kind)!.push(m);
      }
      return {
        key,
        index: i,
        label: `${t.gen.providerN} ${i + 1}`,
        list,
        kinds: [...byKind.entries()],
        alive: list.filter((m) => m.health_status !== 'down').length,
        unlocked: list.filter((m) => isModelAllowed(m.tier, plan)).length,
      };
    });
  }, [models, locked, plan, t.gen.providerN]);

  // Выбранный провайдер сбрасывается при смене инструмента.
  const activeKey = useMemo(() => {
    void toolKey;
    if (picked && providers.some((p) => p.key === picked)) return picked;
    return providers[0]?.key ?? null;
  }, [picked, providers, toolKey]);

  const active = providers.find((p) => p.key === activeKey) ?? null;

  const kindLabel = (kind: StudioKind): string =>
    kind === 'chat'
      ? t.gen.kindChat
      : kind === 'image'
        ? t.gen.tabImage
        : kind === 'image-edit'
          ? t.gen.kindEdit
          : kind === 'video'
            ? t.gen.tabVideo
            : kind === 'tts'
              ? t.gen.kindVoice
              : kind === 'music'
                ? t.gen.kindMusic
                : t.gen.kindFx;

  const tierPlanName = (tier: ModelTier): string =>
    tier === 'yumePro' ? t.plans.items.pro.name : t.plans.items.yume.name;

  if (providers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-white/15 p-6 text-sm text-graphite-500">
        {t.gen.noModels}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-graphite-900/60 overflow-hidden">
      {/* Ряд провайдеров — только иконки, без имён */}
      <div className="scroll-rail flex items-center gap-2 p-2 border-b border-white/5">
        {providers.map((p) => {
          const Icon = PROVIDER_ICONS[p.index % PROVIDER_ICONS.length];
          const isActive = p.key === activeKey;
          const down = p.alive === 0;
          return (
            <button
              key={p.key}
              onClick={() => {
                setPicked(p.key);
                // Модель прошлого провайдера больше не видна — сразу берём
                // первую рабочую из открытого, чтобы цена и кнопка не врали.
                // Если у провайдера всё лежит — всё равно переключаемся на его
                // модель: ценник справа должен относиться к тому, что видно.
                if (!p.list.some((m) => m.id === value)) {
                  const allowed = p.list.filter((m) => isModelAllowed(m.tier, plan));
                  const usable = allowed.find((m) => m.health_status !== 'down') ?? allowed[0];
                  if (usable) onChange(usable.id);
                }
              }}
              title={p.label}
              aria-label={p.label}
              className={`relative shrink-0 w-11 h-11 rounded-xl flex items-center justify-center border transition-all duration-300 ${
                isActive
                  ? 'border-yume-400/60 bg-yume-500/15 text-yume-100 scale-105 shadow-lg shadow-yume-500/20'
                  : 'border-white/10 bg-graphite-950/40 text-graphite-400 hover:text-white hover:border-white/25'
              }`}
            >
              <Icon size={17} />
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-graphite-800 border border-white/10 text-[9px] font-bold text-graphite-300 flex items-center justify-center">
                {p.list.length}
              </span>
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-graphite-900 ${
                  down ? 'bg-red-500' : 'bg-emerald-400'
                }`}
              />
            </button>
          );
        })}
        <span className="ml-auto pr-1 text-[11px] text-graphite-500 whitespace-nowrap">
          {active?.label}
        </span>
      </div>

      {/* Модели выбранного провайдера: анимация смены через key */}
      {active && (
        <div key={`${active.key}-${toolKey ?? ''}`} className="studio-sheet-enter divide-y divide-white/5">
          {active.kinds.map(([kind, list]) => (
            <div key={kind} className="px-3 py-2.5">
              <div className="flex items-center gap-1.5 mb-1.5">
                <Layers size={10} className="text-graphite-500" />
                <span className="text-[10px] font-bold uppercase tracking-wide text-graphite-500">
                  {kindLabel(kind)}
                </span>
                <span className="text-[10px] text-graphite-600">{list.length}</span>
              </div>
              <div className="space-y-0.5">
                {list
                  .filter((m) => m.rating === 'sfw' || adult)
                  .map((m, i) => {
                    const available = isModelAllowed(m.tier, plan);
                    const selected = m.id === value;
                    const isDown = m.health_status === 'down';
                    return (
                      <button
                        key={m.id}
                        onClick={() => available && !isDown && onChange(m.id)}
                        disabled={!available || isDown}
                        style={{ animationDelay: `${i * 28}ms` }}
                        title={
                          !available
                            ? `${t.gen.lockedBy} ${tierPlanName(m.tier)}`
                            : isDown
                              ? t.gen.providerDown
                              : studioModelLabel(m)
                        }
                        className={`studio-row-enter w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-all duration-200 ${
                          selected
                            ? 'bg-yume-500/15 ring-1 ring-yume-400/40'
                            : !available || isDown
                              ? 'opacity-55'
                              : 'hover:bg-white/5'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isDown
                              ? 'bg-red-500'
                              : m.health_status === 'ok'
                                ? 'bg-emerald-400'
                                : 'bg-graphite-600'
                          }`}
                        />
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-[13px] text-white">
                            {studioModelLabel(m)}
                          </span>
                          {/* Зачем эта модель: короткая подпись под названием */}
                          {modelNote(m.api_id, lang) && (
                            <span className="block truncate text-[10px] text-graphite-500">
                              {modelNote(m.api_id, lang)}
                            </span>
                          )}
                        </span>
                        {m.rating === 'adult' && (
                          <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-red-500/80 text-white shrink-0">
                            18+
                          </span>
                        )}
                        {!available ? (
                          <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-300 shrink-0">
                            <Lock size={10} />
                            {tierPlanName(m.tier)}
                          </span>
                        ) : (
                          <PriceTag model={m} plan={plan} />
                        )}
                        {selected && <Check size={13} className="text-yume-300 shrink-0" />}
                      </button>
                    );
                  })}
                {list.some((m) => m.rating === 'adult') && !adult && (
                  <p className="px-2.5 pt-1 text-[11px] text-graphite-600">
                    {t.gen.adultSection} — {t.age.enable}
                  </p>
                )}
                {list.every((m) => m.health_status === 'down') && (
                  <p className="px-2.5 pt-1 flex items-center gap-1 text-[11px] text-amber-400/90">
                    <AlertTriangle size={11} /> {t.gen.providerDownHint}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {PLANS[plan].discount > 0 && (
        <p className="px-3 py-2 border-t border-white/5 text-[11px] text-graphite-500">
          {t.gen.discountNote(discountPercent(plan))}
        </p>
      )}
    </div>
  );
}
