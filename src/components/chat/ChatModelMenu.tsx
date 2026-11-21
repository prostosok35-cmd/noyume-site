import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, AlertTriangle, Lock, Search, X } from 'lucide-react';
import { chatMessageKopecks, studioModelLabel, type StudioModel } from '@/services/aiModels';
import { isModelAllowed, type ModelTier, type PlanId } from '@/constants/economy';
import { modelNote } from '@/constants/modelNotes';
import { useLang } from '@/context/LanguageContext';

/**
 * Выбор модели чата — один аккуратный список без фильтров-нагромождений.
 *
 * Модели сгруппированы по компании (OpenAI, Anthropic, Google…), а копии
 * одной модели у разных провайдеров схлопываются в одну строку: пользователю
 * важен сам GPT/Claude, а не то, через какой реселлер он подключён.
 *
 * Панель рендерится порталом в body и позиционируется по кнопке: на десктопе
 * открывается вниз (а если места мало — вверх), на телефоне — bottom-sheet.
 * Все цвета — токены темы (graphite/yume), поэтому XP и Y2K не выпадают из
 * палитры и не «светят» чёрным прямоугольником.
 */

const VENDOR_LABELS: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  'x-ai': 'xAI',
  deepseek: 'DeepSeek',
  kimi: 'Kimi',
  'z-ai': 'Zhipu AI',
  jev: 'Jev',
  qwen: 'Qwen',
  minimax: 'MiniMax',
  volcengine: 'ByteDance',
  problembo: 'Problembo',
  vibecode: 'Vibecode',
  ofox: 'Ofox',
};

/** Теги каталога несут компанию: gpt → OpenAI, claude → Anthropic… */
const TAG_VENDOR: Record<string, string> = {
  gpt: 'openai',
  claude: 'anthropic',
  gemini: 'google',
  grok: 'x-ai',
  deepseek: 'deepseek',
  kimi: 'kimi',
  glm: 'z-ai',
  jev: 'jev',
  qwen: 'qwen',
  minimax: 'minimax',
  'nano-banana': 'google',
};

/** Компания: сначала тег каталога, потом префикс api_id (`openai/…`). */
function vendorKeyOf(model: StudioModel): string {
  for (const tag of model.tags ?? []) {
    const key = TAG_VENDOR[tag.toLowerCase()];
    if (key) return key;
  }
  const slash = model.api_id.indexOf('/');
  if (slash > 0) return model.api_id.slice(0, slash).toLowerCase();
  return (model.provider || 'other').toLowerCase();
}

function vendorLabel(key: string): string {
  return VENDOR_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

const TIER_RANK: Record<Exclude<ModelTier, null>, number> = { free: 0, yume: 1, yumePro: 2 };

function tierRank(tier: ModelTier | null): number {
  return tier ? TIER_RANK[tier] : 0;
}

/**
 * Ключ «та же самая модель у другого провайдера»: убираем префикс вендора
 * и всю пунктуацию. `openai/gpt-6.1-sol` и `gpt-6.1-sol` дают один ключ,
 * а `gpt-6-sol` и `gpt-6.1-sol` — разные.
 */
function sameModelKey(model: StudioModel): string {
  return model.api_id
    .toLowerCase()
    .replace(/^[^/]+\//, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Из копий одной модели оставляем лучшую для пользователя: выбранную сейчас,
 * доступную на его тарифе, живую, с младшим тарифом и меньшей ценой.
 */
function pickPreferred(list: StudioModel[], plan: PlanId, selectedId: string): StudioModel {
  const score = (model: StudioModel): number[] => [
    model.id === selectedId ? 0 : 1,
    isModelAllowed(model.tier, plan) ? 0 : 1,
    model.health_status === 'down' ? 1 : 0,
    tierRank(model.tier),
    chatMessageKopecks(model),
  ];
  return list.reduce((best, model) => {
    const a = score(model);
    const b = score(best);
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return a[i] < b[i] ? model : best;
    }
    return best;
  });
}

interface VendorGroup {
  key: string;
  label: string;
  list: StudioModel[];
}

/**
 * Один список: убрать дубли реселлеров, собрать компании, внутри компании —
 * сначала дешёвые, потом средние, потом флагманы.
 */
function buildGroups(models: StudioModel[], plan: PlanId, selectedId: string): VendorGroup[] {
  const buckets = new Map<string, StudioModel[]>();
  for (const model of models) {
    const key = sameModelKey(model);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(model);
    else buckets.set(key, [model]);
  }

  const groups = new Map<string, VendorGroup>();
  for (const bucket of buckets.values()) {
    const model = pickPreferred(bucket, plan, selectedId);
    const key = vendorKeyOf(model);
    const group = groups.get(key);
    if (group) group.list.push(model);
    else groups.set(key, { key, label: vendorLabel(key), list: [model] });
  }

  for (const group of groups.values()) {
    group.list.sort(
      (a, b) =>
        tierRank(a.tier) - tierRank(b.tier) ||
        chatMessageKopecks(a) - chatMessageKopecks(b) ||
        studioModelLabel(a).localeCompare(studioModelLabel(b)),
    );
  }

  // Порядок компаний — как в каталоге: сильные и популярные выше.
  return [...groups.values()];
}

interface Anchor {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  mobile: boolean;
}

interface Props {
  models: StudioModel[];
  value: string;
  onChange: (id: string) => void;
  plan: PlanId;
  disabled?: boolean;
  /** Оставлено для совместимости: дневного бюджета чата больше нет. */
  freeLeft?: number;
  /** Оставлено для совместимости: дневного бюджета чата больше нет. */
  freeTotal?: number;
  /** Накопленный запас Y чата — единственный источник оплаты реплик. */
  chatBalance?: number;
  /** Сколько 18+ моделей скрыто без взрослого режима — чтобы не казалось, что их нет. */
  hiddenAdult?: number;
}

export default function ChatModelMenu({
  models,
  value,
  onChange,
  plan,
  disabled,
  chatBalance = 0,
  hiddenAdult = 0,
}: Props) {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);
  /** Панель уже закрывается, но ещё доигрывает анимацию. */
  const [exiting, setExiting] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [query, setQuery] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const exitTimer = useRef<number | null>(null);

  const shown = open || exiting;
  const selected = models.find((m) => m.id === value);

  const measure = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw < 640) {
      setAnchor({ top: 0, left: 0, width: 0, maxHeight: 0, mobile: true });
      return;
    }
    // Неширокая колонка читается спокойнее, чем список во всю ширину экрана.
    const width = Math.min(440, vw - 24);
    const left = Math.min(Math.max(12, rect.right - width), vw - width - 12);
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    // Вниз — как в ChatGPT; вверх только если снизу совсем нет места.
    const openAbove = spaceBelow < 300 && spaceAbove > spaceBelow;
    // Не даём панели уйти за нижний край в альбомной ориентации телефона:
    // ширина там уже десктопная, а высота маленькая.
    const maxHeight = Math.min(620, vh - 24, Math.max(220, openAbove ? spaceAbove : spaceBelow));
    const top = Math.max(
      12,
      Math.min(openAbove ? rect.top - maxHeight - 8 : rect.bottom + 8, vh - 12 - maxHeight),
    );
    setAnchor({ top, left, width, maxHeight, mobile: false });
  }, []);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setExiting(true);
    if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
    exitTimer.current = window.setTimeout(() => {
      setExiting(false);
      exitTimer.current = null;
    }, 170);
  }, []);

  const openMenu = () => {
    if (disabled) return;
    if (exitTimer.current !== null) {
      window.clearTimeout(exitTimer.current);
      exitTimer.current = null;
    }
    setExiting(false);
    measure();
    setOpen(true);
  };

  const choose = (id: string) => {
    onChange(id);
    closeMenu();
    window.requestAnimationFrame(() => buttonRef.current?.focus());
  };

  // Позиция пересчитывается при ресайзе и скролле: панель не уезжает от кнопки.
  useEffect(() => {
    if (!open) return;
    measure();
    const onScroll = () => measure();
    window.addEventListener('resize', onScroll);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, measure]);

  // Клик вне панели и Esc. Кнопка живёт в rootRef, панель — в портале.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (rootRef.current?.contains(target)) return;
      closeMenu();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeMenu();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, closeMenu]);

  // На телефоне под панелью не скроллим страницу.
  useEffect(() => {
    if (!open || !anchor?.mobile) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, anchor?.mobile]);

  // Автофокус в поиск на десктопе: сразу можно печатать название модели.
  useEffect(() => {
    if (!open || anchor?.mobile) return;
    const id = window.setTimeout(() => searchRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [open, anchor?.mobile]);

  useEffect(
    () => () => {
      if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
    },
    [],
  );

  const groups = useMemo(() => buildGroups(models, plan, value), [models, plan, value]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((group) => {
        const matchesCompany = group.label.toLowerCase().includes(q);
        const list = matchesCompany
          ? group.list
          : group.list.filter((model) => {
              const haystack = `${studioModelLabel(model)} ${model.api_id} ${(model.tags ?? []).join(
                ' ',
              )} ${modelNote(model.api_id, lang) ?? ''}`.toLowerCase();
              return haystack.includes(q);
            });
        return { ...group, list };
      })
      .filter((group) => group.list.length > 0);
  }, [groups, query, lang]);

  if (models.length === 0) {
    return <span className="text-xs text-graphite-500">{t.chat.notConnected}</span>;
  }

  const planNameForTier = (tier: ModelTier): string =>
    tier === 'yumePro' ? t.plans.items.pro.name : t.plans.items.yume.name;

  return (
    <div className="relative" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? closeMenu() : openMenu())}
        disabled={disabled}
        className="flex max-w-full items-center gap-2 rounded-xl border border-white/10 bg-graphite-900/60 px-3 py-2 text-xs text-white transition-all hover:border-white/25 disabled:opacity-50 sm:py-1.5"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t.chat.model}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            selected?.health_status === 'down'
              ? 'bg-red-500'
              : selected?.health_status === 'ok'
                ? 'bg-emerald-400'
                : 'bg-graphite-600'
          }`}
        />
        <span className="truncate">{selected ? studioModelLabel(selected) : t.chat.model}</span>
        <ChevronDown
          size={13}
          className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {shown &&
        anchor &&
        createPortal(
          <>
            {anchor.mobile && (
              <div
                className="chat-menu-overlay fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px]"
                onMouseDown={closeMenu}
                aria-hidden
              />
            )}
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-label={t.chat.model}
              className={`chat-model-panel fixed z-[71] flex flex-col overflow-hidden border border-white/10 bg-graphite-900/95 text-white shadow-2xl shadow-black/50 backdrop-blur-2xl ${
                anchor.mobile
                  ? 'inset-x-2 bottom-2 max-h-[85dvh] rounded-3xl'
                  : 'rounded-2xl'
              } ${exiting ? 'chat-menu-exit' : 'chat-menu-enter'}`}
              style={
                anchor.mobile
                  ? undefined
                  : {
                      top: anchor.top,
                      left: anchor.left,
                      width: anchor.width,
                      maxHeight: anchor.maxHeight,
                    }
              }
            >
              {anchor.mobile && (
                <div className="flex shrink-0 justify-center pt-2" aria-hidden>
                  <span className="h-1 w-10 rounded-full bg-white/20" />
                </div>
              )}

              <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-graphite-500">
                  {t.chat.model}
                </p>
                <button
                  type="button"
                  onClick={closeMenu}
                  aria-label={t.chat.closeMenu}
                  className="rounded-lg p-1.5 text-graphite-400 transition-colors hover:bg-white/5 hover:text-white"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="shrink-0 px-3 pb-2 pt-2">
                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-graphite-950/60 px-2.5 py-2 transition-colors focus-within:border-yume-400/50">
                  <Search size={14} className="shrink-0 text-graphite-500" />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t.chat.searchModels}
                    className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-graphite-600 focus:outline-none"
                    aria-label={t.chat.searchModels}
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label={t.chat.closeMenu}
                      className="rounded p-0.5 text-graphite-500 transition-colors hover:text-white"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              {hiddenAdult > 0 && (
                <p className="shrink-0 border-b border-white/5 px-3 pb-2 text-[10px] leading-relaxed text-amber-300/90">
                  {t.chat.adultHidden(hiddenAdult)}
                </p>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 py-1">
                {filteredGroups.length === 0 ? (
                  <p className="px-3 py-8 text-center text-xs text-graphite-500">
                    {t.chat.noModelsFound}
                  </p>
                ) : (
                  filteredGroups.map((group) => (
                    <div key={group.key} className="pb-1">
                      <p className="sticky top-0 z-10 flex items-baseline justify-between gap-2 bg-graphite-900/95 px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-graphite-400 backdrop-blur">
                        <span>{group.label}</span>
                        <span className="font-normal text-graphite-600">{group.list.length}</span>
                      </p>
                      {group.list.map((model) => {
                        const isDown = model.health_status === 'down';
                        const allowed = isModelAllowed(model.tier, plan);
                        const priceKopecks = chatMessageKopecks(model);
                        const note =
                          modelNote(model.api_id, lang) ??
                          (model.tags ?? []).slice(0, 3).join(' · ');
                        return (
                          <button
                            key={model.id}
                            type="button"
                            disabled={!allowed}
                            onClick={() => {
                              if (allowed) choose(model.id);
                            }}
                            title={
                              !allowed
                                ? `${t.gen.lockedBy} ${planNameForTier(model.tier)}`
                                : studioModelLabel(model)
                            }
                            className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors ${
                              model.id === value
                                ? 'bg-yume-500/15 ring-1 ring-inset ring-yume-400/25'
                                : !allowed
                                  ? 'cursor-not-allowed opacity-55'
                                  : isDown
                                    ? 'opacity-75 hover:bg-white/[0.06]'
                                    : 'hover:bg-white/[0.06]'
                            }`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate text-[13px] text-white">
                                  {studioModelLabel(model)}
                                </span>
                                {model.rating === 'adult' && (
                                  <span className="shrink-0 rounded bg-red-500/80 px-1 py-0.5 text-[9px] font-bold text-white">
                                    18+
                                  </span>
                                )}
                                {isDown && (
                                  <AlertTriangle
                                    size={11}
                                    className="shrink-0 text-amber-400/90"
                                    aria-label={t.gen.providerDown}
                                  />
                                )}
                              </span>
                              <span className="mt-0.5 block truncate text-[10px] text-graphite-500">
                                {note}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {allowed ? (
                                <span
                                  className="whitespace-nowrap text-[11px] text-yume-300"
                                  title={t.chat.freeRepliesLine(priceKopecks, 0, 0, chatBalance)}
                                >
                                  ≈{priceKopecks} {t.chat.kopecksUnit}
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 whitespace-nowrap text-[10px] font-semibold text-amber-300">
                                  <Lock size={10} />
                                  {planNameForTier(model.tier)}
                                </span>
                              )}
                              <span className="w-3">
                                {model.id === value && (
                                  <Check size={12} className="text-yume-300" />
                                )}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>

              <p className="shrink-0 border-t border-white/5 px-3 py-2 text-[10px] text-graphite-600">
                {chatBalance > 0
                  ? t.chat.chatWalletLine(chatBalance)
                  : t.chat.quotaRenews}
              </p>
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
