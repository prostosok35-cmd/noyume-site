import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, AlertTriangle, Lock, Search, X } from 'lucide-react';
import {
  baseChatMessages,
  chatMessageKopecks,
  chatMessagesForBudget,
  providerRank,
  studioModelLabel,
  type StudioModel,
} from '@/services/aiModels';
import { dailyChatKopecks, isModelAllowed, type ModelTier, type PlanId } from '@/constants/economy';
import { modelNote } from '@/constants/modelNotes';
import { useLang } from '@/context/LanguageContext';

/**
 * Выбор модели чата — поповер в стиле ChatGPT/Claude: поиск, фильтры
 * «провайдер → компания → цензура» и список, который не обрезается
 * родительским `overflow-hidden`.
 *
 * Панель рендерится порталом в body и позиционируется по кнопке: на десктопе
 * открывается вниз (а если места мало — вверх), на телефоне — bottom-sheet.
 * Все цвета — токены темы (graphite/yume), поэтому XP и Y2K не выпадают из
 * палитры и не «светят» чёрным прямоугольником.
 */

const PROVIDER_NAMES: Record<string, string> = {
  vibecode: 'Vibecode',
  problembo: 'Problembo',
  ofox: 'Ofox',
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
  deepseek: {
    label: 'DeepSeek',
    short: 'DS',
    tone: 'border-blue-400/30 bg-blue-500/15 text-blue-200',
  },
  kimi: {
    label: 'Kimi',
    short: 'Kimi',
    tone: 'border-cyan-400/30 bg-cyan-500/15 text-cyan-200',
  },
  'z-ai': {
    label: 'Zhipu AI',
    short: 'GLM',
    tone: 'border-teal-400/30 bg-teal-500/15 text-teal-200',
  },
  jev: {
    label: 'Jev',
    short: 'Jev',
    tone: 'border-fuchsia-400/30 bg-fuchsia-500/15 text-fuchsia-200',
  },
  qwen: {
    label: 'Alibaba Qwen',
    short: 'Qwen',
    tone: 'border-violet-400/30 bg-violet-500/15 text-violet-200',
  },
  minimax: {
    label: 'MiniMax',
    short: 'MM',
    tone: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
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

/** Теги каталога Vibecode несут компанию: gpt → OpenAI, claude → Anthropic… */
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

/** Порядок компаний внутри провайдера — как в каталоге, не алфавитный. */
const VENDOR_ORDER = [
  'openai',
  'anthropic',
  'google',
  'x-ai',
  'kimi',
  'deepseek',
  'z-ai',
  'jev',
  'qwen',
  'minimax',
  'volcengine',
  'problembo',
];

function vendorRank(key: string): number {
  const index = VENDOR_ORDER.indexOf(key);
  return index === -1 ? VENDOR_ORDER.length : index;
}

function providerLabel(key: string): string {
  return PROVIDER_NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

function vendorMeta(key: string): VendorMeta {
  return VENDOR_META[key] ?? { ...FALLBACK_VENDOR, label: key, short: key.slice(0, 3).toUpperCase() };
}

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

function isUncensored(model: StudioModel): boolean {
  return (model.tags ?? []).some((tag) => tag.toLowerCase() === 'uncensored');
}

type ContentFilter = 'all' | 'censored' | 'uncensored';

interface Anchor {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  mobile: boolean;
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
  /** Остаток дневного бюджета в копейках себестоимости. */
  freeLeft?: number;
  /** Весь дневной бюджет в копейках. */
  freeTotal?: number;
  /** Купленный Y чата: показывается рядом с бесплатным лимитом. */
  chatBalance?: number;
  /** Сколько 18+ моделей скрыто без взрослого режима — чтобы не казалось, что их нет. */
  hiddenAdult?: number;
}

/** Группировка отфильтрованного списка: провайдер → компания. */
function groupModels(list: StudioModel[]): ProviderGroup[] {
  const out: ProviderGroup[] = [];
  const providerIndex = new Map<string, ProviderGroup>();
  for (const model of list) {
    let provider = providerIndex.get(model.provider);
    if (!provider) {
      provider = { key: model.provider, vendors: [] };
      providerIndex.set(model.provider, provider);
      out.push(provider);
    }
    const key = vendorKeyOf(model);
    let vendor = provider.vendors.find((v) => v.key === key);
    if (!vendor) {
      vendor = { key, meta: vendorMeta(key), list: [] };
      provider.vendors.push(vendor);
    }
    vendor.list.push(model);
  }
  for (const provider of out) {
    provider.vendors.sort(
      (a, b) => vendorRank(a.key) - vendorRank(b.key) || a.meta.label.localeCompare(b.meta.label),
    );
  }
  return out.sort((a, b) => providerRank(a.key) - providerRank(b.key));
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors ${
        active
          ? 'border-yume-400/40 bg-yume-500/20 text-yume-100'
          : 'border-white/10 text-graphite-400 hover:border-white/25 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

export default function ChatModelMenu({
  models,
  value,
  onChange,
  plan,
  disabled,
  freeLeft,
  freeTotal,
  chatBalance = 0,
  hiddenAdult = 0,
}: Props) {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);
  /** Панель уже закрывается, но ещё доигрывает анимацию. */
  const [exiting, setExiting] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [query, setQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [contentFilter, setContentFilter] = useState<ContentFilter>('all');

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
    // Шире, чем прежние 430 px: чипы компаний должны раскладываться в
    // несколько строк, а не уезжать за правый край без возможности скролла.
    const width = Math.min(540, vw - 24);
    const left = Math.min(Math.max(12, rect.right - width), vw - width - 12);
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    // Вниз — как в ChatGPT; вверх только если снизу совсем нет места.
    const openAbove = spaceBelow < 300 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(260, Math.min(640, openAbove ? spaceAbove : spaceBelow));
    const top = openAbove ? Math.max(12, rect.top - maxHeight - 8) : rect.bottom + 8;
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

  /** Полный список провайдеров — чипы не исчезают, пока идёт поиск. */
  const providers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const model of models) counts.set(model.provider, (counts.get(model.provider) ?? 0) + 1);
    return [...counts.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => providerRank(a.key) - providerRank(b.key));
  }, [models]);

  const vendorOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const model of models) {
      if (providerFilter !== 'all' && model.provider !== providerFilter) continue;
      const key = vendorKeyOf(model);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([key, count]) => ({ key, count, meta: vendorMeta(key) }))
      .sort(
        (a, b) => vendorRank(a.key) - vendorRank(b.key) || a.meta.label.localeCompare(b.meta.label),
      );
  }, [models, providerFilter]);

  // Сменили провайдера — компания из старого среза больше не существует.
  const activeVendor =
    vendorFilter !== 'all' && vendorOptions.some((v) => v.key === vendorFilter)
      ? vendorFilter
      : 'all';

  const scope = useMemo(
    () =>
      models.filter(
        (model) =>
          (providerFilter === 'all' || model.provider === providerFilter) &&
          (activeVendor === 'all' || vendorKeyOf(model) === activeVendor),
      ),
    [models, providerFilter, activeVendor],
  );
  const uncensoredCount = scope.filter(isUncensored).length;
  const censoredCount = scope.length - uncensoredCount;

  // Провайдер/компания сменились и в новом срезе нет выбранного класса —
  // возвращаемся к «Все», иначе список остаётся пустым без видимого выхода.
  useEffect(() => {
    if (contentFilter === 'uncensored' && uncensoredCount === 0) setContentFilter('all');
    if (contentFilter === 'censored' && censoredCount === 0) setContentFilter('all');
  }, [contentFilter, uncensoredCount, censoredCount]);

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scope.filter((model) => {
      if (contentFilter === 'uncensored' && !isUncensored(model)) return false;
      if (contentFilter === 'censored' && isUncensored(model)) return false;
      if (!q) return true;
      const haystack = `${studioModelLabel(model)} ${model.api_id} ${(model.tags ?? []).join(
        ' ',
      )} ${modelNote(model.api_id, lang) ?? ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [scope, contentFilter, query, lang]);

  const groups = useMemo(() => groupModels(filteredModels), [filteredModels]);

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
        className="flex max-w-full items-center gap-2 rounded-xl border border-white/10 bg-graphite-900/60 px-3 py-1.5 text-xs text-white transition-all hover:border-white/25 disabled:opacity-50"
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
                  ? 'inset-x-2 bottom-2 max-h-[82dvh] rounded-3xl'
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
                  <X size={14} />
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
                <p className="shrink-0 border-b border-white/5 px-3 py-2 text-[10px] leading-relaxed text-amber-300/90">
                  {t.chat.adultHidden(hiddenAdult)}
                </p>
              )}

              {providers.length > 1 && (
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/5 px-3 pb-2">
                  <FilterChip
                    active={providerFilter === 'all'}
                    onClick={() => {
                      setProviderFilter('all');
                      setVendorFilter('all');
                    }}
                  >
                    {t.chat.filterAll} · {models.length}
                  </FilterChip>
                  {providers.map((provider) => (
                    <FilterChip
                      key={provider.key}
                      active={providerFilter === provider.key}
                      onClick={() => {
                        setProviderFilter(provider.key);
                        setVendorFilter('all');
                      }}
                    >
                      {providerLabel(provider.key)} · {provider.count}
                    </FilterChip>
                  ))}
                </div>
              )}

              {vendorOptions.length > 1 && (
                <div className="flex shrink-0 items-center gap-2 border-b border-white/5 px-3 pb-2 sm:hidden">
                  <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-graphite-500">
                    {t.chat.allCompanies}
                  </span>
                  <select
                    value={activeVendor}
                    onChange={(event) => setVendorFilter(event.target.value)}
                    aria-label={t.chat.allCompanies}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-graphite-950 px-2.5 py-1.5 text-xs text-white focus:border-yume-400/50 focus:outline-none"
                  >
                    <option value="all">{t.chat.allCompanies} · {scope.length}</option>
                    {vendorOptions.map((vendor) => (
                      <option key={vendor.key} value={vendor.key}>
                        {vendor.meta.label} · {vendor.count}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {vendorOptions.length > 1 && (
                <div className="hidden shrink-0 flex-wrap items-center gap-1.5 border-b border-white/5 px-3 pb-2 sm:flex">
                  <FilterChip active={activeVendor === 'all'} onClick={() => setVendorFilter('all')}>
                    {t.chat.allCompanies}
                  </FilterChip>
                  {vendorOptions.map((vendor) => (
                    <button
                      key={vendor.key}
                      type="button"
                      onClick={() => setVendorFilter(vendor.key)}
                      title={`${vendor.meta.label} · ${vendor.count}`}
                      className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-2 py-1 text-[10px] font-medium whitespace-nowrap transition-colors ${
                        activeVendor === vendor.key
                          ? 'border-yume-400/40 bg-yume-500/15 text-white'
                          : 'border-white/10 text-graphite-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <span
                        className={`flex h-5 min-w-5 items-center justify-center rounded-md border px-1 text-[8px] font-bold ${vendor.meta.tone}`}
                      >
                        {vendor.meta.short}
                      </span>
                      {vendor.meta.label}
                      <span className="text-[9px] text-graphite-500">{vendor.count}</span>
                    </button>
                  ))}
                </div>
              )}

              {uncensoredCount > 0 && (
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/5 px-3 pb-2">
                  <FilterChip
                    active={contentFilter === 'all'}
                    onClick={() => setContentFilter('all')}
                  >
                    {t.chat.filterAll} · {scope.length}
                  </FilterChip>
                  <FilterChip
                    active={contentFilter === 'censored'}
                    onClick={() => setContentFilter('censored')}
                  >
                    {t.chat.filterCensored} · {censoredCount}
                  </FilterChip>
                  <FilterChip
                    active={contentFilter === 'uncensored'}
                    onClick={() => setContentFilter('uncensored')}
                  >
                    {t.chat.filterUncensored} · {uncensoredCount}
                  </FilterChip>
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 py-1">
                {groups.length === 0 ? (
                  <p className="px-3 py-8 text-center text-xs text-graphite-500">
                    {t.chat.noModelsFound}
                  </p>
                ) : (
                  groups.map((provider) => {
                    const count = provider.vendors.reduce((sum, v) => sum + v.list.length, 0);
                    return (
                      <div key={provider.key}>
                        <p className="sticky top-0 z-10 bg-graphite-900/95 px-2.5 py-1.5 text-[10px] uppercase tracking-wider text-graphite-500 backdrop-blur">
                          {providerLabel(provider.key)} · {count}
                        </p>
                        {provider.vendors.map((vendor) => (
                          <div key={vendor.key}>
                            <p className="px-2.5 pb-0.5 pt-1 text-[10px] font-semibold text-graphite-400">
                              {vendor.meta.label}
                            </p>
                            {vendor.list.map((model) => {
                              const isDown = model.health_status === 'down';
                              const allowed = isModelAllowed(model.tier, plan);
                              const cost = chatMessagesForBudget(freeLeft ?? 0, model);
                              const uncensored = isUncensored(model);
                              const note =
                                modelNote(model.api_id, lang) ??
                                (model.tags ?? [])
                                  .filter((tag) => tag.toLowerCase() !== 'uncensored')
                                  .slice(0, 3)
                                  .join(' · ');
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
                                  className={`w-full rounded-xl px-2.5 py-2 text-left transition-colors ${
                                    model.id === value
                                      ? 'bg-yume-500/15 ring-1 ring-inset ring-yume-400/25'
                                      : !allowed
                                        ? 'cursor-not-allowed opacity-55'
                                        : isDown
                                          ? 'opacity-75 hover:bg-white/[0.06]'
                                          : 'hover:bg-white/[0.06]'
                                  }`}
                                >
                                  <span className="flex items-center gap-2">
                                    <span className="min-w-0 flex-1 truncate text-[13px] text-white">
                                      {studioModelLabel(model)}
                                    </span>
                                    {uncensored && (
                                      <span className="shrink-0 rounded bg-fuchsia-500/15 px-1 py-0.5 text-[8px] font-bold uppercase tracking-wide text-fuchsia-200">
                                        {t.chat.filterUncensored}
                                      </span>
                                    )}
                                    {model.rating === 'adult' && (
                                      <span className="shrink-0 rounded bg-red-500/80 px-1 py-0.5 text-[9px] font-bold text-white">
                                        18+
                                      </span>
                                    )}
                                    {!allowed ? (
                                      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[10px] font-semibold text-amber-300">
                                        <Lock size={10} />
                                        {planNameForTier(model.tier)}
                                      </span>
                                    ) : (
                                      <span
                                        className="shrink-0 whitespace-nowrap text-[11px] text-yume-300"
                                        title={`≈${chatMessageKopecks(model)} коп. за типичную реплику`}
                                      >
                                        ◆ ≈{cost}
                                      </span>
                                    )}
                                    {model.id === value && (
                                      <Check size={12} className="shrink-0 text-yume-300" />
                                    )}
                                  </span>
                                  <span className="mt-0.5 flex items-center gap-1.5">
                                    <span className="block min-w-0 flex-1 truncate text-[10px] text-graphite-500">
                                      {note}
                                    </span>
                                    {isDown && (
                                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[9px] text-amber-400/90">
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
                    );
                  })
                )}
              </div>

              <p className="shrink-0 border-t border-white/5 px-3 py-2 text-[10px] text-graphite-600">
                {freeLeft && freeLeft > 0
                  ? t.chat.freeLimitNote(
                      baseChatMessages(freeLeft),
                      baseChatMessages(freeTotal ?? dailyChatKopecks(plan)),
                      chatBalance,
                    )
                  : chatBalance > 0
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
