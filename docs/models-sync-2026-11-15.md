# Синхронизация каталога моделей — 2026-11-15

Проверка только читает каталоги и `ai_models`; прод не меняется.

## Сводка

| Источник | Всего | Нет в ai_models |
| --- | --- | --- |
| Ofox | 125 | 99 |
| Problembo | 44 | 23 |
| ai_models (активных) | 47 | — |


- Ofox по видам: video 12, chat 88, tts 6, image 19.
- Problembo по видам: image 21, image-edit 11, video 12.
- Пропущено по видам: video 15, chat 73, image 21, tts 4, image-edit 9.
- Пропало у Ofox, но активно у нас: 0.
- Цена ниже безубыточной: 0.

## Новые модели Ofox (свежие сверху)

Цена Y — предложение по формуле: 10K входа + 1.2K выхода, маржа 15%.

| Релиз | api_id | Вид | Вход $/1M | Выход $/1M | Себестоимость | Y |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-11-12 | `google/gemini-4-hydrogen` | chat | $1.50 | $7.50 | $0.02 | 2 |
| 2026-11-09 | `anthropic/claude-fable-5.2` | chat | $8.00 | $40.00 | $0.13 | 7 |
| 2026-10-24 | `moonshotai/kimi-k3.1-pro` | chat | $2.00 | $11.00 | $0.03 | 2 |
| 2026-10-13 | `google/gemini-4-argon` | chat | $4.00 | $20.00 | $0.06 | 4 |
| 2026-10-08 | `elevenlabs/scribe_v2` | chat | $0 | $0 | $0 | — |
| 2026-09-23 | `typesafe/jev-latest` | chat | $0.04 | $0 | $0.0004 | 1 |
| 2026-09-22 | `openai/gpt-6-sol` | chat | $2.00 | $10.00 | $0.03 | 2 |
| 2026-09-04 | `openai/gpt-6-astra` | chat | $10.00 | $50.00 | $0.16 | 9 |
| 2026-09-02 | `qwen/qwen3.8-max-0902` | chat | $1.71 | $5.14 | $0.02 | 2 |
| 2026-08-26 | `z-ai/glm-5.3-flashx` | chat | $0.37 | $1.25 | $0.0052 | 1 |
| 2026-08-19 | `qwen/qwen3.8-27b` | chat | $0.50 | $1.71 | $0.0071 | 1 |
| 2026-08-19 | `z-ai/glm-5.3` | chat | $1.40 | $4.40 | $0.02 | 2 |
| 2026-08-13 | `deepseek/deepseek-v4-pro-0813` | chat | $1.32 | $3.96 | $0.02 | 1 |
| 2026-08-13 | `google/gemini-3.7-flash` | chat | $1.50 | $7.50 | $0.02 | 2 |
| 2026-07-31 | `deepseek/deepseek-v4-flash-0731` | chat | $0.44 | $1.32 | $0.0060 | 1 |
| 2026-07-28 | `openai/gpt-transcribe` | chat | $0 | $0 | $0 | — |
| 2026-07-21 | `google/gemini-3.5-flash-lite` | chat | $0.30 | $2.50 | $0.0060 | 1 |
| 2026-07-16 | `moonshotai/kimi-k3` | chat | $3.00 | $15.00 | $0.05 | 3 |
| 2026-07-09 | `openai/gpt-5.6-luna` | chat | $0.20 | $1.20 | $0.0034 | 1 |
| 2026-07-09 | `openai/gpt-5.6-sol` | chat | $4.00 | $20.00 | $0.06 | 4 |
| 2026-07-09 | `openai/gpt-5.6-terra` | chat | $2.00 | $12.00 | $0.03 | 2 |
| 2026-07-08 | `x-ai/grok-4.5` | chat | $2.00 | $6.00 | $0.03 | 2 |
| 2026-06-23 | `volcengine/doubao-seed-2.1-pro` | chat | $0.88 | $4.42 | $0.01 | 1 |
| 2026-06-23 | `volcengine/doubao-seed-2.1-turbo` | chat | $0.44 | $2.21 | $0.0071 | 1 |
| 2026-06-23 | `volcengine/doubao-seed-evolving` | chat | $0.88 | $4.42 | $0.01 | 1 |
| 2026-06-16 | `z-ai/glm-5.2` | chat | $1.40 | $4.40 | $0.02 | 2 |
| 2026-06-12 | `moonshotai/kimi-k2.7-code` | chat | $0.95 | $4.00 | $0.01 | 1 |
| 2026-06-12 | `moonshotai/kimi-k2.7-code-highspeed` | chat | $1.90 | $8.00 | $0.03 | 2 |
| 2026-06-01 | `qwen/qwen3.7-plus` | chat | $0.40 | $1.60 | $0.0059 | 1 |
| 2026-05-21 | `qwen/qwen3.7-max` | chat | $1.71 | $5.14 | $0.02 | 2 |
| 2026-05-20 | `google/gemini-3.5-flash` | chat | $1.50 | $9.00 | $0.03 | 2 |
| 2026-05-07 | `google/gemini-3.1-flash-lite` | chat | $0.25 | $1.50 | $0.0043 | 1 |
| 2026-04-30 | `x-ai/grok-4.3` | chat | $1.25 | $2.50 | $0.02 | 1 |
| 2026-04-24 | `openai/gpt-5.5` | chat | $5.00 | $30.00 | $0.09 | 5 |
| 2026-04-23 | `deepseek/deepseek-v4-flash-0423` | chat | $0.19 | $0.51 | $0.0025 | 1 |
| 2026-04-23 | `deepseek/deepseek-v4-pro-0423` | chat | $1.74 | $3.48 | $0.02 | 2 |
| 2026-04-21 | `moonshotai/kimi-k2.6` | chat | $0.95 | $4.00 | $0.01 | 1 |
| 2026-04-16 | `qwen/qwen3.6-flash` | chat | $0.25 | $1.50 | $0.0043 | 1 |
| 2026-04-01 | `z-ai/glm-5v-turbo` | chat | $1.20 | $4.00 | $0.02 | 1 |
| 2026-03-27 | `z-ai/glm-5.1` | chat | $1.40 | $4.40 | $0.02 | 2 |


## Пропали у Ofox (в каталоге активны)

_нет_


## Цена ниже безубыточной

_нет_


## Все отсутствующие (по видам)

### chat — 73

- `anthropic/claude-fable-5.2` (ofox) · 2026-11-09
- `anthropic/claude-sonnet-4.6` (ofox) · 2026-02-17
- `deepseek/deepseek-v4-flash-0423` (ofox) · 2026-04-23
- `deepseek/deepseek-v4-flash-0731` (ofox) · 2026-07-31
- `deepseek/deepseek-v4-pro-0423` (ofox) · 2026-04-23
- `deepseek/deepseek-v4-pro-0813` (ofox) · 2026-08-13
- `elevenlabs/scribe_v2` (ofox) · 2026-10-08
- `google/gemini-2.5-flash` (ofox) · 2025-06-17
- `google/gemini-2.5-flash-lite` (ofox) · 2025-07-22
- `google/gemini-2.5-pro` (ofox) · 2025-06-17
- `google/gemini-3-flash-preview` (ofox) · 2025-12-17
- `google/gemini-3.1-flash-lite` (ofox) · 2026-05-07
- `google/gemini-3.1-pro-preview` (ofox) · 2026-02-19
- `google/gemini-3.5-flash` (ofox) · 2026-05-20
- `google/gemini-3.5-flash-lite` (ofox) · 2026-07-21
- `google/gemini-3.7-flash` (ofox) · 2026-08-13
- `google/gemini-4-argon` (ofox) · 2026-10-13
- `google/gemini-4-hydrogen` (ofox) · 2026-11-12
- `minimax/minimax-m2.5` (ofox) · 2026-02-12
- `minimax/minimax-m2.7` (ofox) · 2026-03-18
- `moonshotai/kimi-k2.6` (ofox) · 2026-04-21
- `moonshotai/kimi-k2.7-code` (ofox) · 2026-06-12
- `moonshotai/kimi-k2.7-code-highspeed` (ofox) · 2026-06-12
- `moonshotai/kimi-k3` (ofox) · 2026-07-16
- `moonshotai/kimi-k3.1-pro` (ofox) · 2026-10-24
- `openai/gpt-4o` (ofox) · 2024-05-13
- `openai/gpt-4o-mini-transcribe` (ofox) · 2025-12-15
- `openai/gpt-4o-transcribe-diarize` (ofox) · 2025-10-15
- `openai/gpt-5` (ofox) · 2025-08-07
- `openai/gpt-5-mini` (ofox) · 2025-08-07
- `openai/gpt-5-nano` (ofox) · 2025-08-07
- `openai/gpt-5.1` (ofox) · 2025-11-13
- `openai/gpt-5.2` (ofox) · 2025-12-11
- `openai/gpt-5.3-codex` (ofox) · 2026-02-25
- `openai/gpt-5.4` (ofox) · 2026-03-05
- `openai/gpt-5.4-mini` (ofox) · 2026-03-17
- `openai/gpt-5.4-nano` (ofox) · 2026-03-17
- `openai/gpt-5.4-pro` (ofox) · 2026-03-05
- `openai/gpt-5.5` (ofox) · 2026-04-24
- `openai/gpt-5.6-luna` (ofox) · 2026-07-09
- `openai/gpt-5.6-sol` (ofox) · 2026-07-09
- `openai/gpt-5.6-terra` (ofox) · 2026-07-09
- `openai/gpt-6-astra` (ofox) · 2026-09-04
- `openai/gpt-6-sol` (ofox) · 2026-09-22
- `openai/gpt-transcribe` (ofox) · 2026-07-28
- `openai/text-embedding-3-large` (ofox) · 2025-10-30
- `openai/text-embedding-3-small` (ofox) · 2025-10-30
- `qwen/qwen-flash` (ofox) · 2025-07-28
- `qwen/qwen-plus` (ofox) · 2025-12-01
- `qwen/qwen3.5-flash` (ofox) · 2026-02-23
- `qwen/qwen3.6-flash` (ofox) · 2026-04-16
- `qwen/qwen3.7-max` (ofox) · 2026-05-21
- `qwen/qwen3.7-plus` (ofox) · 2026-06-01
- `qwen/qwen3.8-27b` (ofox) · 2026-08-19
- `qwen/qwen3.8-max-0902` (ofox) · 2026-09-02
- `qwen/text-embedding-v4` (ofox) · 2025-01-01
- `typesafe/jev-latest` (ofox) · 2026-09-23
- `volcengine/doubao-seed-2.0-code` (ofox) · 2026-02-14
- `volcengine/doubao-seed-2.0-pro` (ofox) · 2026-02-14
- `volcengine/doubao-seed-2.1-pro` (ofox) · 2026-06-23
- `volcengine/doubao-seed-2.1-turbo` (ofox) · 2026-06-23
- `volcengine/doubao-seed-evolving` (ofox) · 2026-06-23
- `x-ai/grok-4.3` (ofox) · 2026-04-30
- `x-ai/grok-4.5` (ofox) · 2026-07-08
- `z-ai/glm-4.7` (ofox) · 2025-12-23
- `z-ai/glm-4.7-flashx` (ofox) · 2026-01-19
- `z-ai/glm-5` (ofox) · 2026-02-11
- `z-ai/glm-5-turbo` (ofox) · 2026-03-16
- `z-ai/glm-5.1` (ofox) · 2026-03-27
- `z-ai/glm-5.2` (ofox) · 2026-06-16
- `z-ai/glm-5.3` (ofox) · 2026-08-19
- `z-ai/glm-5.3-flashx` (ofox) · 2026-08-26
- `z-ai/glm-5v-turbo` (ofox) · 2026-04-01

### image — 21

- `google/gemini-2.5-flash-image` (ofox) · 2025-10-02
- `google/gemini-3-pro-image` (ofox) · 2026-06-18
- `google/gemini-3.1-flash-image` (ofox) · 2026-06-18
- `google/gemini-3.1-flash-lite-image` (ofox) · 2026-06-30
- `microsoft/mai-image-2.5` (ofox) · 2026-06-02
- `microsoft/mai-image-2.5-flash` (ofox) · 2026-06-02
- `microsoft/mai-image-2.5-pro` (ofox) · 2026-06-19
- `openai/gpt-image-1.5` (ofox) · 2025-12-16
- `openai/gpt-image-2.5-sunburst` (ofox) · 2026-09-09
- `openai/gpt-image-2.6-flare` (ofox) · 2026-11-04
- `openai/gpt-image-2.6-sunburst` (ofox) · 2026-11-04
- `volcengine/doubao-seedream-5.0-flash` (ofox) · 2026-09-15
- `volcengine/doubao-seedream-5.0-pro` (ofox) · 2026-07-08
- `volcengine/doubao-seedream-5.5` (ofox) · 2026-11-09
- `studio-vision-3.6` (problembo)
- `mj8-2` (problembo)
- `rev` (problembo)
- `ps-v3-ultra` (problembo)
- `epi-2.5` (problembo)
- `mj8-1` (problembo)
- `mj7` (problembo)

### image-edit — 9

- `image-gpt-v3.6` (problembo)
- `image-gpt-v3.5` (problembo)
- `image-gpt-v3` (problembo)
- `gpt-image-nsfw` (problembo)
- `nano-banana-2-edit` (problembo)
- `grok-imagine-image-edit` (problembo)
- `openai-gpt-image-2-edit` (problembo)
- `gpt-image` (problembo)
- `ps-inpaint` (problembo)

### video — 15

- `alibaba/happyhorse-1.0` (ofox) · 2026-06-24
- `alibaba/happyhorse-1.1` (ofox) · 2026-06-24
- `alibaba/wan-2.6` (ofox) · 2026-03-27
- `alibaba/wan-2.7` (ofox) · 2026-04-14
- `bytedance/seedance-2.0` (ofox) · 2026-04-14
- `bytedance/seedance-2.0-mini` (ofox) · 2026-06-15
- `minimax/hailuo-3` (ofox) · 2026-07-31
- `minimax/hailuo-3-max` (ofox) · 2026-07-31
- `wildclips_v4.5` (problembo)
- `momentflow_v5.2` (problembo)
- `wildclips_v4.6_long` (problembo)
- `wildclips_v4.4` (problembo)
- `wildclips_v4.3` (problembo)
- `framy_nsfw_v1.5` (problembo)
- `momentflow_v5_fast` (problembo)

### tts — 4

- `google/gemini-2.5-flash-lite-preview-tts` (ofox) · 2026-10-08
- `google/gemini-2.5-flash-tts` (ofox) · 2026-10-08
- `google/gemini-2.5-pro-tts` (ofox) · 2026-10-08
- `google/gemini-3.8-flash-lite-tts` (ofox) · 2026-10-08
