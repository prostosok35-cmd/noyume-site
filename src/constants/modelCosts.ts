/**
 * Себестоимость моделей у провайдера — сколько сайт платит за одну платную
 * единицу. Отсюда считается price_y в каталоге: `priceForCost(cost.usd)`.
 *
 * Почему отдельным файлом, а не в админке: это факт из прайса провайдера, а
 * не решение о наценке. Меняется вместе с прайсом — и тогда видно, у какой
 * модели цена стала убыточной. Цену (price_y) владелец по-прежнему правит в
 * админке; здесь только нижняя граница «в минус не продаём».
 *
 * Источники: GET /models у Venice (окт 2026) и прайс vibecode.moe (со слов
 * владельца, scripts/update-models-20261017.sql). Для quote-моделей (видео,
 * звук по секундам) себестоимость приходит живьём из /video/quote и
 * /audio/quote, поэтому здесь она нужна только для справки.
 *
 * Чат: провайдеры берут деньги за токены, поэтому в таблице — оценка одного
 * сообщения (~1K промпта с историей + ~500 токенов ответа).
 */

export type CostUnit =
  | 'image'
  | 'edit'
  | 'message'
  | 'voice-200-chars'
  | 'music-gen'
  | 'video'
  | 'audio-quote';

export interface ModelCost {
  /** USD за одну единицу (см. `unit`). */
  usd: number;
  unit: CostUnit;
  /** Откуда цифра — чтобы через полгода не гадать. */
  source: string;
}

/** Ключ — `provider:api_id` (как в ai_models). */
export const MODEL_COSTS: Record<string, ModelCost> = {
  // ── vibecode.moe: картинки ────────────────────────────────────────────
  'vibecode:gpt-image-2': { usd: 0.013, unit: 'image', source: 'прайс vibecode, окт 2026' },
  'vibecode:gpt-image-2.5': { usd: 0.02, unit: 'image', source: 'прайс vibecode, окт 2026' },
  'vibecode:gpt-image-2.5-flare': { usd: 0.049, unit: 'image', source: 'прайс vibecode, окт 2026' },
  'vibecode:gpt-image-2.5-sunburst': { usd: 0.049, unit: 'image', source: 'прайс vibecode, окт 2026' },
  'vibecode:gpt-image-2-vip': { usd: 0.043, unit: 'image', source: 'прайс vibecode, окт 2026 (4K)' },
  'vibecode:nano-banana-2.1': { usd: 0.059, unit: 'image', source: 'прайс vibecode, окт 2026' },

  // ── vibecode.moe: чат ─────────────────────────────────────────────────
  // $0.098 / $0.30 за 1M токенов входа/выхода → ≈$0.0003 за сообщение.
  'vibecode:grok-4-6': { usd: 0.0003, unit: 'message', source: 'прайс vibecode, оценка за сообщение' },
  'vibecode:grok-4-7': { usd: 0.0003, unit: 'message', source: 'прайс vibecode, оценка за сообщение' },

  // ── Venice: картинки ──────────────────────────────────────────────────
  'venice:seedream-v4': { usd: 0.05, unit: 'image', source: 'venice.ai /models, окт 2026' },
  'venice:qwen-edit-uncensored': { usd: 0.04, unit: 'edit', source: 'venice.ai /models, окт 2026' },

  // ── Venice: чат ───────────────────────────────────────────────────────
  // $0.20 / $0.90 за 1M токенов → ≈$0.0005 за сообщение.
  'venice:venice-uncensored-1-2': { usd: 0.0005, unit: 'message', source: 'venice.ai /models, окт 2026' },
  'venice:e2ee-gemma-4-26b-a4b-uncensored-p': { usd: 0.0006, unit: 'message', source: 'venice.ai /models, оценка' },
  'venice:aion-labs-aion-3-5-mini': { usd: 0.0014, unit: 'message', source: 'venice.ai /models ($0.875/$1.75 за 1M)' },

  // ── Venice: озвучка (за 200 символов, как в price_unit) ───────────────
  'venice:tts-inworld-1-5-max': { usd: 0.0025, unit: 'voice-200-chars', source: 'venice.ai /models ($12.5/1M симв.)' },
  'venice:tts-minimax-speech-02-hd': { usd: 0.025, unit: 'voice-200-chars', source: 'venice.ai /models ($125/1M симв.)' },
  'venice:elevenlabs-tts-v4': { usd: 0.0184, unit: 'voice-200-chars', source: 'venice.ai /models ($92/1M симв.)' },

  // ── Venice: музыка и звуки ────────────────────────────────────────────
  'venice:lyria-3-pro': { usd: 0.1, unit: 'music-gen', source: 'venice.ai /models, окт 2026' },
  // По секундам — точная цена приходит из /audio/quote.
  'venice:sonilo-v1-1-sound-effects': { usd: 0.00207, unit: 'audio-quote', source: 'venice.ai /models ($0.0021/сек)' },
  'venice:seed-audio-1-0': { usd: 0.00288, unit: 'audio-quote', source: 'venice.ai /models ($0.0029/сек)' },
};

/** Себестоимость модели; null — прайса нет (тогда цену ставим на глаз). */
export function modelCost(provider: string, apiId: string): ModelCost | null {
  return MODEL_COSTS[`${provider}:${apiId}`] ?? MODEL_COSTS[apiId] ?? null;
}

/** Себестоимость по строке каталога (ai_models / StudioModel). */
export function modelCostFor(model: { provider: string; api_id: string }): ModelCost | null {
  return modelCost(model.provider, model.api_id);
}
