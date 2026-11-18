/**
 * Себестоимость моделей у провайдера — сколько сайт платит за одну платную
 * единицу. Отсюда считается price_y в каталоге: `priceForCost(cost.usd)`.
 *
 * Почему отдельным файлом, а не в админке: это факт из прайса провайдера, а
 * не решение о наценке. Меняется вместе с прайсом — и тогда видно, у какой
 * модели цена стала убыточной. Цену (price_y) владелец по-прежнему правит в
 * админке; здесь только нижняя граница «в минус не продаём».
 *
 * Источники (ноябрь 2026):
 *   • Ofox — GET https://api.ofox.ai/v1/models (pricing в USD за токен/сек/шт);
 *   • Problembo — каталоги /api/v1/image-gen и /api/v1/video-gen + прайс услуг.
 *
 * Чат: провайдеры берут деньги за токены. Для chat-моделей `usd` — это
 * стоимость одного сообщения в ХУДШЕМ сценарии нового контекста
 * (10K входа + 1.2K выхода), а не «1K + 500». Так `priceForCost` и админка
 * сразу показывают цену, которая не уходит в минус на длинной истории.
 */

import { VIBECODE_COSTS } from './vibecodeCosts.ts';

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
  /**
   * Для текстовых моделей — ставки провайдера за 1M токенов. `usd` выше —
   * оценка одного сообщения в худшем сценарии (10K входа + 1.2K выхода) для
   * каталога и админки; эти поля нужны, чтобы считать фактическую стоимость
   * запроса по `usage.prompt_tokens` / `usage.completion_tokens`.
   */
  inputUsdPer1m?: number;
  outputUsdPer1m?: number;
  /** Откуда цифра — чтобы через полгода не гадать. */
  source: string;
}

/** Ключ — `provider:api_id` (как в ai_models). */
export const MODEL_COSTS: Record<string, ModelCost> = {
  // ── Vibecode: весь актуальный каталог (текст + картинки) ───────────────
  ...VIBECODE_COSTS,

  // ── Ofox: чат ──────────────────────────────────────────────────────────
  // `usd` — 10K входа + 1.2K выхода по ставкам за 1M из /v1/models.
  // Ставки проверены живым GET https://api.ofox.ai/v1/models 14.11.2026.
  'ofox:openai/gpt-6.1-terra': { usd: 0.016, unit: 'message', inputUsdPer1m: 1.00, outputUsdPer1m: 5.00, source: 'ofox.ai $1.00/$5.00; 10K in + 1.2K out' },
  'ofox:openai/gpt-6.1-sol': { usd: 0.032, unit: 'message', inputUsdPer1m: 2.00, outputUsdPer1m: 10.00, source: 'ofox.ai $2.00/$10.00; 10K in + 1.2K out' },
  'ofox:anthropic/claude-sonnet-5.5': { usd: 0.032, unit: 'message', inputUsdPer1m: 2.00, outputUsdPer1m: 10.00, source: 'ofox.ai $2.00/$10.00; 10K in + 1.2K out' },
  'ofox:google/gemini-3.8-flash': { usd: 0.024, unit: 'message', inputUsdPer1m: 1.50, outputUsdPer1m: 7.50, source: 'ofox.ai $1.50/$7.50; 10K in + 1.2K out' },
  'ofox:qwen/qwen3.8-flash': { usd: 0.001568, unit: 'message', inputUsdPer1m: 0.11, outputUsdPer1m: 0.39, source: 'ofox.ai $0.11/$0.39; 10K in + 1.2K out' },
  'ofox:qwen/qwen3.8-max': { usd: 0.02327, unit: 'message', inputUsdPer1m: 1.71, outputUsdPer1m: 5.14, source: 'ofox.ai $1.71/$5.14; 10K in + 1.2K out' },
  'ofox:z-ai/glm-5.3-flash': { usd: 0.0021, unit: 'message', inputUsdPer1m: 0.15, outputUsdPer1m: 0.50, source: 'ofox.ai $0.15/$0.50; 10K in + 1.2K out' },
  'ofox:volcengine/doubao-seed-character': { usd: 0.00283, unit: 'message', inputUsdPer1m: 0.177, outputUsdPer1m: 0.884, source: 'ofox.ai $0.177/$0.884; 10K in + 1.2K out' },
  'ofox:deepseek/deepseek-v4.1-flash': { usd: 0.00444, unit: 'message', inputUsdPer1m: 0.30, outputUsdPer1m: 1.20, source: 'ofox.ai $0.30/$1.20; 10K in + 1.2K out' },
  // Релиз 17.10.2026; ставки совпадают с базовой V4.1 Flash (проверено
  // публичным GET /v1/models 15.11.2026).
  'ofox:deepseek/deepseek-v4.1-flash-1017': { usd: 0.00444, unit: 'message', inputUsdPer1m: 0.30, outputUsdPer1m: 1.20, source: 'ofox.ai $0.30/$1.20; 10K in + 1.2K out' },
  'ofox:minimax/minimax-m3': { usd: 0.00888, unit: 'message', inputUsdPer1m: 0.60, outputUsdPer1m: 2.40, source: 'ofox.ai $0.60/$2.40; 10K in + 1.2K out' },
  'ofox:x-ai/grok-4.1-fast': { usd: 0.0026, unit: 'message', inputUsdPer1m: 0.20, outputUsdPer1m: 0.50, source: 'ofox.ai $0.20/$0.50; 10K in + 1.2K out' },
  'ofox:x-ai/grok-4.7': { usd: 0.0272, unit: 'message', inputUsdPer1m: 2.00, outputUsdPer1m: 6.00, source: 'ofox.ai $2.00/$6.00; 10K in + 1.2K out' },

  // Архивные id: оставлены, чтобы старые строки ai_request_log и история
  // генераций считали себестоимость, даже если модель уже выключена.
  'ofox:openai/gpt-6-luna': { usd: 0.0016, unit: 'message', inputUsdPer1m: 0.10, outputUsdPer1m: 0.50, source: 'ofox.ai $0.10/$0.50; архив' },
  'ofox:anthropic/claude-haiku-5.5': { usd: 0.0016, unit: 'message', inputUsdPer1m: 0.10, outputUsdPer1m: 0.50, source: 'снята с каталога Ofox 14.11.2026' },
  'ofox:x-ai/grok-4.6': { usd: 0.0272, unit: 'message', inputUsdPer1m: 2.00, outputUsdPer1m: 6.00, source: 'ofox.ai $2.00/$6.00; архив' },

  // ── Ofox: картинки ────────────────────────────────────────────────────
  'ofox:openai/gpt-image-2': { usd: 0.053, unit: 'image', source: 'ofox.ai, medium ≈$0.053' },
  'ofox:openai/gpt-image-2.6-flare': { usd: 0.06, unit: 'image', source: 'ofox.ai, оценка по output_image' },
  'ofox:volcengine/doubao-seedream-5.0-flash': { usd: 0.02, unit: 'image', source: 'ofox.ai $0.02/картинка' },
  'ofox:volcengine/doubao-seedream-5.0-pro': { usd: 0.05, unit: 'image', source: 'ofox.ai $0.05/картинка' },
  'ofox:openai/gpt-image-2.5-flare': { usd: 0.06, unit: 'image', source: 'ofox.ai, оценка по токенам' },
  'ofox:google/gemini-nano-banana-2.1': { usd: 0.03, unit: 'image', source: 'ofox.ai output_image' },
  'ofox:qwen/qwen-image-3.0': { usd: 0.03, unit: 'image', source: 'ofox.ai $0.03/картинка' },
  'ofox:qwen/qwen-image-3.0-pro': { usd: 0.07, unit: 'image', source: 'ofox.ai $0.07/картинка' },

  // ── Ofox: видео (за секунду, 1080p) ───────────────────────────────────
  'ofox:alibaba/wan-3.0': { usd: 0.054, unit: 'video', source: 'ofox.ai $0.054/сек' },
  'ofox:alibaba/wan-3.0-prime': { usd: 0.064, unit: 'video', source: 'ofox.ai $0.064/сек' },
  'ofox:bytedance/seedance-2.0-fast': { usd: 0.06, unit: 'video', source: 'ofox.ai $0.06/сек' },
  'ofox:bytedance/seedance-2.5': { usd: 0.11, unit: 'video', source: 'ofox.ai $0.11/сек' },

  // ── Ofox: озвучка (за 200 символов) ───────────────────────────────────
  'ofox:elevenlabs/eleven_v4': { usd: 0.016, unit: 'voice-200-chars', source: 'ofox.ai $0.00008/символ' },
  'ofox:google/gemini-3.8-flash-tts': { usd: 0.005, unit: 'voice-200-chars', source: 'ofox.ai, оценка' },

  // ── Problembo: картинки ───────────────────────────────────────────────
  'problembo:image-gpt-v3.7': { usd: 0.05, unit: 'edit', source: 'problembo.com, $0.05/шт' },
  'problembo:gpt-image-nsfw-2.7': { usd: 0.06, unit: 'edit', source: 'problembo.com, $0.06/шт' },
  'problembo:velvet-render-v5': { usd: 0.05, unit: 'image', source: 'problembo.com, $0.05/шт' },
  'problembo:studio-vision-3.8': { usd: 0.04, unit: 'image', source: 'problembo.com, $0.04/шт' },
  'problembo:openai-gpt-image-2-generate': { usd: 0.05, unit: 'image', source: 'problembo.com, $0.05/шт' },
  'problembo:grok-imagine-image-generate': { usd: 0.04, unit: 'image', source: 'problembo.com, ориентир $0.04/шт' },
  'problembo:waifu-studio-2.6': { usd: 0.04, unit: 'image', source: 'problembo.com, $0.04/шт' },
  'problembo:xl-anime-9': { usd: 0.04, unit: 'image', source: 'problembo.com, $0.04/шт' },
  'problembo:animake-v1.1': { usd: 0.025, unit: 'image', source: 'problembo.com, $0.025/шт' },
  'problembo:animake-v1.2': { usd: 0.05, unit: 'image', source: 'problembo.com, $0.05/шт' },
  'problembo:animake-v1.3': { usd: 0.05, unit: 'image', source: 'problembo.com, оценка' },
  'problembo:velvet-render-v5-anime': { usd: 0.05, unit: 'image', source: 'problembo.com, $0.05/шт' },
  'problembo:image-gpt-v3-generate': { usd: 0.05, unit: 'image', source: 'problembo.com, оценка' },
  'problembo:ps-v5': { usd: 0.05, unit: 'image', source: 'problembo.com, оценка' },
  'problembo:Manga Master v4': { usd: 0.04, unit: 'image', source: 'problembo.com, $0.04/шт' },
  'problembo:nano-banana-2-generate': { usd: 0.05, unit: 'image', source: 'problembo.com, оценка' },

  // ── Problembo: видео (за секунду) ─────────────────────────────────────
  'problembo:wildclips_v4.6': { usd: 0.08, unit: 'video', source: 'problembo.com, ориентир' },
  'problembo:framy_nsfw_v1.7': { usd: 0.09, unit: 'video', source: 'problembo.com, ориентир' },
  'problembo:framy_nsfw_v1.8': { usd: 0.09, unit: 'video', source: 'problembo.com, ориентир' },
  'problembo:framy_v2.0': { usd: 0.09, unit: 'video', source: 'problembo.com, ориентир' },
  'problembo:grok-imagine-video-1.5': { usd: 0.07, unit: 'video', source: 'problembo.com, ориентир' },

  // ── Problembo: музыка ─────────────────────────────────────────────────
  'problembo:suno-5.5': { usd: 0.08, unit: 'music-gen', source: 'problembo.com, ориентир за трек' },
};

/** Себестоимость модели; null — прайса нет (тогда цену ставим на глаз). */
export function modelCost(provider: string, apiId: string): ModelCost | null {
  return MODEL_COSTS[`${provider}:${apiId}`] ?? MODEL_COSTS[apiId] ?? null;
}

/** Себестоимость по строке каталога (ai_models / StudioModel). */
export function modelCostFor(model: { provider: string; api_id: string }): ModelCost | null {
  return modelCost(model.provider, model.api_id);
}
