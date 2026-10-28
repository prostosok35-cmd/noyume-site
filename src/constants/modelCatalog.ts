/**
 * ⚠️ LEGACY (v1). Живой каталог — таблица `ai_models` (цены правятся в
 * админке), себестоимости — `@/constants/modelCosts`, формула —
 * `@/constants/economy` (v3: Y продаётся по 3 ₽, ценник = ceil(cost × 25 × 1.6)
 * в долларовом якоре, что даёт ×1.33 маржи в рублях).
 * Этот файл остался только для мок-сервиса генерации (services/generation.ts,
 * нигде не подключён) и его цены — старой шкалы (1 Y = $0.002): не использовать
 * как источник цен.
 */

export type ModelKind = 'chat' | 'image' | 'image-edit' | 'video' | 'tts';

export type ContentRating = 'sfw' | 'adult';

export type ModelTier = 'free' | 'yume' | 'yumePro';

export type Provider = 'venice' | 'openrouter' | 'gemini' | 'replicate' | 'fal' | 'runware';

/** Деньги/медиа, чем измеряется цена модели. */
export type PriceUnit =
  | 'message' // за сообщение чата
  | 'image' // за картинку
  | 'edit' // за правку референса
  | 'video-quote' // цена динамическая: POST /video/quote (+наценка), priceY игнорируется
  | 'voice-200-chars'; // TTS, за ~200 символов голосового

export interface ModelEntry {
  /** Внутренний id — играет роль ключа везде (UI, бэкенд, eval-скрипты). */
  id: string;
  provider: Provider;
  /** Точный id модели у провайдера (внимание: ≠ отображаемому имени, см. 5.5.2). */
  apiId: string;
  kind: ModelKind;
  rating: ContentRating;
  /**
   * Ярус-гейт: null — доступна любому (платит Y); 'yume'/'yumePro' — модель
   * скрыта в UI без активной подписки соответствующего яруса (видео/TTS, 5.7).
   */
  tier: ModelTier | null;
  /** Цена целыми Y за 1 действие. Для video-quote — 0 (считается через quote). */
  priceY: number;
  priceUnit: PriceUnit;
  /**
   * Если указано — модель является ДЕФОЛТОМ для пары (тип медиа, рейтинг)
   * у яруса tier. Гейт 9.2: дефолт подтверждается только после прохождения
   * model-eval; менять defaultFor только по отчёту eval-скрипта (9.2 документа).
   */
  defaultFor?: {
    tier: ModelTier;
  };
  /** false — провайдер не подключен (обычно из-за оплаты/биллинга, см. 9.3). */
  active: boolean;
  /** Причина неактивности, если active: false. */
  inactiveReason?: string;
  tags: string[];
}

/**
 * Экономика Y — ЖИВЫЕ значения в `@/constants/economy` (шкала v2: 1 Y = $0.04,
 * тарифы, скидки, ярусы). Здесь оставлены только реэкспортированные числа для
 * старых модулей каталога; правки делать в economy.ts, а не тут.
 */
export const YUME_ECONOMY = {
  /** 1 Y = $0.04 → 25 Y = $1. */
  yPerUsd: 25,
  yUsdPrice: 0.04,
  /** Недельный пакет Free-тарифа (живое значение — PLANS.free.weeklyY). */
  dailyBonusY: 2,
  welcomeBonusY: 10,
} as const;

/**  * Каталог (проверено 14.10.2026; цены — первоисточники docs.venice.ai,
 * openrouter.ai, ai.google.dev, replicate.com, fal.ai, docs.bfl.ai).
 * rating 'sfw' у Venice-моделей означает: SFW-вызов идёт с safe_mode=true,
 * adult-режим зовёт ту же модель с safe_mode=false (5.6).
 */
export const MODEL_CATALOG: readonly ModelEntry[] = [
  // ── ЧАТ: 18+ (uncensored) ──────────────────────────────────────────────
  {
    id: 'venice-uncensored-1-2',
    provider: 'venice',
    apiId: 'venice-uncensored-1-2',
    kind: 'chat',
    rating: 'adult',
    tier: null,
    priceY: 1,
    priceUnit: 'message',
    defaultFor: { tier: 'free' },
    active: true,
    tags: ['rp', 'uncensored', 'эконом'],
  },
  {
    id: 'venice-rp',
    provider: 'venice',
    apiId: 'venice-uncensored-role-play',
    kind: 'chat',
    rating: 'adult',
    tier: null,
    priceY: 2,
    priceUnit: 'message',
    active: true,
    tags: ['rp', 'uncensored', 'топ'],
  },
  {
    id: 'aion-3-0-mini',
    provider: 'venice',
    apiId: 'aion-labs-aion-3-0-mini',
    kind: 'chat',
    rating: 'adult',
    tier: null,
    priceY: 1,
    priceUnit: 'message',
    active: true,
    tags: ['rp', 'сторителлинг', 'премиум-мини'],
  },
  {
    id: 'aion-3-5',
    provider: 'venice',
    apiId: 'aion-labs-aion-3-5',
    kind: 'chat',
    rating: 'adult',
    tier: null,
    priceY: 3,
    priceUnit: 'message',
    active: true,
    tags: ['rp', 'сторителлинг', 'флагман', 'beta-quality'],
  },
  {
    id: 'cydonia-24b',
    provider: 'openrouter',
    apiId: 'thedrummer/cydonia-24b-v4.1',
    kind: 'chat',
    rating: 'adult',
    tier: null,
    priceY: 1,
    priceUnit: 'message',
    active: false,
    inactiveReason: 'оплата OpenRouter не подтверждена (9.3); включить после решения биллинга',
    tags: ['rp', 'uncensored', 'эконом'],
  },
  {
    id: 'skyfall-36b',
    provider: 'openrouter',
    apiId: 'thedrummer/skyfall-36b-v2',
    kind: 'chat',
    rating: 'adult',
    tier: null,
    priceY: 2,
    priceUnit: 'message',
    active: false,
    inactiveReason: 'оплата OpenRouter не подтверждена (9.3)',
    tags: ['rp', 'творческий'],
  },

  // ── ЧАТ: SFW (5.6; все требуют OpenRouter — пока неактивны) ────────────
  {
    id: 'deepseek-v3-2',
    provider: 'openrouter',
    apiId: 'deepseek/deepseek-v3.2',
    kind: 'chat',
    rating: 'sfw',
    tier: null,
    priceY: 1,
    priceUnit: 'message',
    active: false,
    inactiveReason: 'bиллинг OpenRouter не подтверждён + русский RP-тест не пройден (9.2)',
    tags: ['sfw', 'эконом'],
  },
  {
    id: 'gemini-2-5-flash',
    provider: 'openrouter',
    apiId: 'google/gemini-2.5-flash',
    kind: 'chat',
    rating: 'sfw',
    tier: null,
    priceY: 1,
    priceUnit: 'message',
    active: false,
    inactiveReason: 'биллинг OpenRouter не подтверждён',
    tags: ['sfw', 'быстрые'],
  },
  {
    id: 'gpt-4-1-mini',
    provider: 'openrouter',
    apiId: 'openai/gpt-4.1-mini',
    kind: 'chat',
    rating: 'sfw',
    tier: null,
    priceY: 1,
    priceUnit: 'message',
    active: false,
    inactiveReason: 'биллинг OpenRouter не подтверждён',
    tags: ['sfw', 'премиум'],
  },

  // ── КАРТИНКИ (Venice) ──────────────────────────────────────────────────
  {
    id: 'anime-wai',
    provider: 'venice',
    apiId: 'venice-anime', // уточнить точный apiId по GET /models перед интеграцией
    kind: 'image',
    rating: 'sfw',
    tier: null,
    priceY: 7,
    priceUnit: 'image',
    defaultFor: { tier: 'free' },
    active: true,
    tags: ['аниме', 'danbooru', 'дефолт'],
  },
  {
    id: 'lustify',
    provider: 'venice',
    apiId: 'venice-lustify', // уточнить точный apiId по GET /models
    kind: 'image',
    rating: 'adult',
    tier: null,
    priceY: 7,
    priceUnit: 'image',
    active: true,
    tags: ['реализм', '18+'],
  },
  {
    id: 'z-image-turbo',
    provider: 'venice',
    apiId: 'venice-z-image-turbo', // уточнить точный apiId по GET /models
    kind: 'image',
    rating: 'sfw',
    tier: null,
    priceY: 5,
    priceUnit: 'image',
    active: true,
    tags: ['быстрые', 'черновики'],
  },
  {
    id: 'flux-2-pro',
    provider: 'venice',
    apiId: 'flux-2-pro', // уточнить точный apiId по GET /models
    kind: 'image',
    rating: 'sfw',
    tier: null,
    priceY: 20,
    priceUnit: 'image',
    active: true,
    tags: ['сложный промпт'],
  },
  {
    id: 'seedream-v4',
    provider: 'venice',
    apiId: 'seedream-v4', // у Venice отображается как "Seedream V4.5", id тот же
    kind: 'image',
    rating: 'sfw',
    tier: null,
    priceY: 35,
    priceUnit: 'image',
    active: true,
    tags: ['премиум', '4K', 'универсал'],
  },
  {
    id: 'qwen-edit-unc',
    provider: 'venice',
    apiId: 'qwen-edit-uncensored',
    kind: 'image-edit',
    rating: 'adult',
    tier: null,
    priceY: 30,
    priceUnit: 'edit',
    active: true,
    tags: ['редактор', 'референс'],
  },

  // ── КАРТИНКИ SFW-премиум вне Venice (5.6, вторая волна) ───────────────
  {
    id: 'nano-banana-2-1',
    provider: 'gemini',
    apiId: 'gemini-nano-banana-2.1',
    kind: 'image',
    rating: 'sfw',
    tier: null,
    priceY: 25,
    priceUnit: 'image',
    active: false,
    inactiveReason: 'второе подключение; нужен аккаунт Gemini API (6.2: safety-threshold явно)',
    tags: ['премиум', 'текст-на-картинке'],
  },
  {
    id: 'seedream-replicate',
    provider: 'replicate',
    apiId: 'bytedance/seedream-4',
    kind: 'image',
    rating: 'sfw',
    tier: null,
    priceY: 25,
    priceUnit: 'image',
    active: false,
    inactiveReason: 'второе подключение; дешевле Venice-нативного (0.03 vs 0.05)',
    tags: ['премиум', '4K'],
  },
  {
    id: 'flux-2-pro-fal',
    provider: 'fal',
    apiId: 'fal-ai/flux-2-pro',
    kind: 'image',
    rating: 'sfw',
    tier: null,
    priceY: 20,
    priceUnit: 'image',
    active: false,
    inactiveReason: 'второе подключение; нужен аккаунт fal/BFL',
    tags: ['фотореализм'],
  },

  // ── ВИДЕО (Venice; ярус-гейт; цена через POST /video/quote, 5.5.4) ───
  {
    id: 'wan-2-7-enhanced',
    provider: 'venice',
    apiId: 'wan-2-7-enhanced-text-to-video',
    kind: 'video',
    rating: 'sfw',
    tier: 'yume',
    priceY: 0,
    priceUnit: 'video-quote',
    active: true,
    tags: ['text-to-video', 'по подписке'],
  },
  {
    id: 'minimax-h3-enhanced',
    provider: 'venice',
    apiId: 'minimax-h3-enhanced-text-to-video',
    kind: 'video',
    rating: 'sfw',
    tier: 'yumePro',
    priceY: 0,
    priceUnit: 'video-quote',
    active: true,
    tags: ['text-to-video', 'по подписке', 'топ'],
  },

  // ── АУДИО / TTS (Venice; 5.5.5) ────────────────────────────────────────
  {
    id: 'tts-xai',
    provider: 'venice',
    apiId: 'tts-xai-v1',
    kind: 'tts',
    rating: 'sfw',
    tier: 'yume',
    priceY: 5,
    priceUnit: 'voice-200-chars',
    active: true,
    tags: ['tts', '26 голосов'],
  },
  {
    id: 'tts-gradium',
    provider: 'venice',
    apiId: 'tts-gradium-v1',
    kind: 'tts',
    rating: 'sfw',
    tier: 'yumePro',
    priceY: 10,
    priceUnit: 'voice-200-chars',
    active: true,
    tags: ['tts', '12 голосов'],
  },
  {
    id: 'tts-chatterbox-hd',
    provider: 'venice',
    apiId: 'tts-chatterbox-hd',
    kind: 'tts',
    rating: 'sfw',
    tier: 'yumePro',
    priceY: 0, // цена не опубликована — уточнить ДО подключения (5.5.5)
    priceUnit: 'voice-200-chars',
    active: false,
    inactiveReason: 'цена не подтверждена; единственная модель с кастомным голосом (клонирование по референсу)',
    tags: ['tts', 'кастом-голос'],
  },
];

/** Все модели, доступные прямо сейчас (billing подтверждён). */
export function getActiveModels(): ModelEntry[] {
  return MODEL_CATALOG.filter((m) => m.active);
}

/** Модели, доступные пользователю яруса tier (учитывает подписку-гейт). */
export function getModelsForTier(tier: ModelTier): ModelEntry[] {
  const tierRank: Record<ModelTier, number> = { free: 0, yume: 1, yumePro: 2 };
  const rank = tierRank[tier];
  return getActiveModels().filter((m) => m.tier === null || tierRank[m.tier] <= rank);
}

/** Дефолтная модель для (kind, rating) на ярусе tier; null — нет активного дефолта. */
export function getDefaultModel(
  kind: ModelKind,
  rating: ContentRating,
  tier: ModelTier,
): ModelEntry | null {
  const candidates = getActiveModels().filter(
    (m) => m.kind === kind && m.rating === rating && m.defaultFor?.tier === tier,
  );
  return candidates[0] ?? null;
}

/** Цена в Y для действия; для video-quote возвращает null (считается через quote). */
export function getPriceY(modelId: string): number | null {
  const model = MODEL_CATALOG.find((m) => m.id === modelId);
  if (!model) return null;
  return model.priceUnit === 'video-quote' ? null : model.priceY;
}

/** Проект проверки существования модели в каталоге (для админки/eval). */
export function findModel(id: string): ModelEntry | undefined {
  return MODEL_CATALOG.find((m) => m.id === id);
}
