/**
 * Слой генерации — единственная точка, где фронтенд «просит» картинку/текст/
 * голос. Пока ключей нет: MOCK-реализация отдаёт заглушки и СЧИТАЕТ цену
 * по каталогу — так UI (шаг 4 плана 9.4) строится сразу на реальной экономике.
 *
 * Адаптеры под Venice/OpenRouter/Gemini добавляются ТОЛЬКО здесь, не в UI.
 * Ключи провайдеров читает сервер/Sites Secret — не клиент.
 */

import {
  findModel,
  getPriceY,
  type ModelEntry,
  type ModelTier,
} from '@/constants/modelCatalog';

/** Брошено, когда модель недоступна данному пользователю (лимит/подписка/нет активации). */
export class ModelUnavailableError extends Error {
  constructor(
    public readonly modelId: string,
    reason: string,
  ) {
    super(`Model "${modelId}" unavailable: ${reason}`);
    this.name = 'ModelUnavailableError';
  }
}

const UNAVAILABLE_REASONS = {
  inactive: 'провайдер не подключен',
  tier: 'нужна подписка яруса выше',
  unknown: 'нет в каталоге',
} as const;

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatTurnRequest {
  modelId: string;
  /** Развёрнутая карточка персонажа (характер, речь, ситуация, правила). */
  characterCard: string;
  history: readonly ChatMessage[];
  userMessage: string;
  /** Пользователь в adult-режиме — влияет только на выбор из каталога. */
  adultMode?: boolean;
}

export interface ImageRequest {
  modelId: string;
  prompt: string;
  negativePrompt?: string;
  seed?: number;
  width: number;
  height: number;
  /** Референс — обязателен для image-edit моделей. */
  referenceUrl?: string;
  adultMode?: boolean;
}

export interface TtsRequest {
  modelId: string;
  text: string;
  /** Встроенный voice id (tts-xai: 26 голосов; gradium: 12). */
  voiceId: string;
}

export interface VideoQuoteRequest {
  modelId: string;
  prompt: string;
  /** Секунды и разрешение — множители цены /video/quote. */
  durationSeconds: number;
  resolution: '480p' | '720p' | '1080p';
}

/** Что вернул провайдер — результат уже копируемого в наше хранилище медиа. */
export interface MediaResult {
  url: string; // в моке — data-URI; в реале — ПОСТОЯННЫЙ URL нашего хранилища
  chargedY: number; // списанное в Yume-токенах (0 для quote)
  usedModelId: string;
}

export interface VideoQuote {
  modelId: string;
  /** Цена провайдера в долларах за конфигурацию. */
  providerUsd: number;
  /** Цена пользователю в Y после стандартной наценки x1.5. */
  chargedY: number;
}

export interface GenerationService {
  /** ceil(длительность) ответа 1:1 на ход пользователя. */
  chatTurn(request: ChatTurnRequest): Promise<MediaResult>;
  generateImage(request: ImageRequest): Promise<MediaResult>;
  generateVoice(request: TtsRequest): Promise<MediaResult>;
  /** Цена БЕЗ запуска генерации — показываем до подтверждения (5.5.4). */
  quoteVideo(request: VideoQuoteRequest): Promise<VideoQuote>;
}

// ——— выбор модели и валидация доступа ————————————————————————————————

interface AccessContext {
  tier: ModelTier;
  adultMode: boolean;
}

/** Adult-модели видны только в adult-режиме; SFW-линейка видна всем. */
export function isModelVisibleWithRating(model: ModelEntry, adultMode: boolean): boolean {
  return adultMode || model.rating === 'sfw';
}

function assertUsable(model: ModelEntry | undefined, ctx: AccessContext): ModelEntry {
  if (!model) throw new ModelUnavailableError('—', UNAVAILABLE_REASONS.unknown);
  if (!model.active) throw new ModelUnavailableError(model.id, UNAVAILABLE_REASONS.inactive);
  if (model.tier === 'yumePro' && ctx.tier !== 'yumePro')
    throw new ModelUnavailableError(model.id, UNAVAILABLE_REASONS.tier);
  if (model.tier === 'yume' && ctx.tier === 'free')
    throw new ModelUnavailableError(model.id, UNAVAILABLE_REASONS.tier);
  if (model.rating === 'adult' && !ctx.adultMode)
    throw new ModelUnavailableError(model.id, 'включите adult-режим в настройках');
  return model;
}

function chargedYFor(model: ModelEntry): number {
  const price = getPriceY(model.id);
  if (price === null || price === undefined) {
    throw new Error(`No price for "${model.id}" (video must be quoted, not charged directly)`);
  }
  return price;
}

// ——— MOCK-движок ————————————————————————————————————————————————————————

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function placeholderImage(prompt: string, width: number, height: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <rect width="100%" height="100%" fill="#1f2437"/>
  <text x="50%" y="46%" fill="#8b93b5" font-family="sans-serif" font-size="16" text-anchor="middle">MOCK · ${width}×${height}</text>
  <text x="50%" y="58%" fill="#5b6285" font-family="sans-serif" font-size="11" text-anchor="middle">${prompt.slice(0, 48)}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * MOCK-сервис: та же цена и те же проверки доступа, что будут у реального
 * Провайдер-адаптера — UI можно писать без ключей (шаг 4 плана 9.4).
 */
export function createMockGenerationService(ctx: AccessContext): GenerationService {
  return {
    async chatTurn(request) {
      const model = assertUsable(
        findModel(request.modelId) ?? findModel('venice-uncensored-1-2'),
        ctx,
      );
      if (model.kind !== 'chat') throw new ModelUnavailableError(model.id, 'не текстовая');
      await sleep(400);
      return { url: 'mock://chat-turn', chargedY: chargedYFor(model), usedModelId: model.id };
    },

    async generateImage(request) {
      const model = assertUsable(findModel(request.modelId), ctx);
      if (model.kind !== 'image' && model.kind !== 'image-edit')
        throw new ModelUnavailableError(model.id, 'не картинка');
      if (model.kind === 'image-edit' && !request.referenceUrl)
        throw new ModelUnavailableError(model.id, 'инструмент требует referenceUrl');
      await sleep(600);
      return {
        url: placeholderImage(request.prompt, request.width, request.height),
        chargedY: chargedYFor(model),
        usedModelId: model.id,
      };
    },

    async generateVoice(request) {
      const model = assertUsable(findModel(request.modelId), ctx);
      if (model.kind !== 'tts') throw new ModelUnavailableError(model.id, 'не TTS');
      await sleep(300);
      return {
        url: 'mock://audio/placeholder.wav',
        chargedY: chargedYFor(model) * Math.max(1, Math.ceil(request.text.length / 200)),
        usedModelId: model.id,
      };
    },

    async quoteVideo(request) {
      const model = assertUsable(findModel(request.modelId), ctx);
      if (model.kind !== 'video') throw new ModelUnavailableError(model.id, 'не видео');
      if (model.priceUnit !== 'video-quote')
        throw new ModelUnavailableError(model.id, 'модель не ценится через quote');
      // MOCK-математика вместо POST /video/quote: реальный адаптер подменяет её.
      const resolutionFactor = { '480p': 1, '720p': 2.2, '1080p': 4.5 }[request.resolution];
      const providerUsd = 0.25 * resolutionFactor * (request.durationSeconds / 5);
      return { modelId: model.id, providerUsd, chargedY: Math.ceil(providerUsd / 0.002 * 1.5) };
    },
  };
}

// ——— Экспорт для UI: доступ модели по рейтингу без ошибок ———————————————————

/** Селектор дефолта чата; менять дефолт — только здесь (9.2–9.3 документа). */
export function resolveChatModelId(adultMode: boolean): string | null {
  // 9.3: дефолт Free-чата — venice-uncensored-1-2 (OpenRouter не подтверждён);
  // SFW-линейка не назначена до теста DeepSeek — null = показываем каталог без дефолта.
  return adultMode ? 'venice-uncensored-1-2' : null;
}

export const MODEL_UNAVAILABLE_REASONS = UNAVAILABLE_REASONS;
