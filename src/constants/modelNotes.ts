/**
 * Зачем выбирать эту модель — короткая подпись под названием.
 * Ключ — api_id модели (как в ai_models/api_id), не отображаемое имя.
 * Задача подписи: ответить на «что это вообще и почему мне её взять»,
 * без маркетинга и без сравнения с конкурентами.
 */

export interface ModelNote {
  ru: string;
  en: string;
}

export const MODEL_NOTES: Record<string, ModelNote> = {
  // ── Ofox: чат ─────────────────────────────────────────────────────────
  'openai/gpt-6.1-terra': {
    ru: 'Новый дешёвый универсал: быстро, ровно и хорошо держит персонажа',
    en: 'New budget all-rounder: fast, steady and stays in character',
  },
  'openai/gpt-6.1-sol': {
    ru: 'Старший GPT-6.1: сложные сцены и длинная логика',
    en: 'Bigger GPT-6.1: complex scenes and long reasoning',
  },
  'anthropic/claude-sonnet-5.5': {
    ru: 'Живая речь и аккуратные эмоции, миллион токенов контекста',
    en: 'Natural voice and careful emotion, 1M context',
  },
  'google/gemini-3.8-flash': {
    ru: 'Быстрый и очень длинный контекст — удобно для долгих RP',
    en: 'Fast with a very long context — good for long RP',
  },
  'qwen/qwen3.8-flash': {
    ru: 'Самый дешёвый в каталоге, годится для быстрых реплик',
    en: 'Cheapest in the catalog, fine for quick replies',
  },
  'qwen/qwen3.8-max': {
    ru: 'Флагман Qwen: сложные диалоги и длинная память',
    en: 'Qwen flagship: complex dialogue and long memory',
  },
  'z-ai/glm-5.3-flash': {
    ru: 'Ровный RP-стиль и хороший русский за копейки',
    en: 'Steady RP style and good Russian for pennies',
  },
  'volcengine/doubao-seed-character': {
    ru: 'Заточен под персонажей: характер, интонации, импровизация',
    en: 'Built for characters: personality, tone, improvisation',
  },
  'deepseek/deepseek-v4.1-flash': {
    ru: 'Умнее базовых, любит рассуждать — хорош для сложных сцен',
    en: 'Smarter than the basics, likes to reason — good for complex scenes',
  },
  'deepseek/deepseek-v4.1-flash-1017': {
    ru: 'Свежая версия V4.1 Flash: та же цена, лучше держит длинную сцену',
    en: 'Fresh V4.1 Flash build: same price, steadier over long scenes',
  },
  'minimax/minimax-m3': {
    ru: 'Флагман для сложных сцен и длинной памяти',
    en: 'Flagship for complex scenes and long memory',
  },
  'x-ai/grok-4.1-fast': {
    ru: 'Базовая Grok: 2M контекста, быстрая и дешёвая',
    en: 'Base Grok: 2M context, fast and cheap',
  },
  'x-ai/grok-4.6': {
    ru: 'Предыдущий флагман xAI: сильная логика, характер и длинный контекст',
    en: 'Previous xAI flagship: strong reasoning, character and long context',
  },
  'x-ai/grok-4.7': {
    ru: 'Флагман xAI: сильная логика и следование персонажу',
    en: 'xAI flagship: strong reasoning and character adherence',
  },

  // ── Ofox: картинки и видео ────────────────────────────────────────────
  'openai/gpt-image-2': {
    ru: 'Понимает длинный промпт и рисует текст на картинке',
    en: 'Follows long prompts and renders text in images',
  },
  'openai/gpt-image-2.5-flare': {
    ru: 'Художественный стиль: свет, цвет и «вкус» кадра',
    en: 'Artistic look: light, colour and overall taste',
  },
  'google/gemini-nano-banana-2.1': {
    ru: 'Лучше всех держит аниме-стиль и надписи',
    en: 'Best at anime style and lettering',
  },
  'qwen/qwen-image-3.0': {
    ru: 'Аниме за 3 цента: аккуратная линия и фон',
    en: 'Anime for 3 cents: clean linework and background',
  },
  'qwen/qwen-image-3.0-pro': {
    ru: 'Больше деталей и лучше композиция, чем у обычной 3.0',
    en: 'More detail and better composition than the base 3.0',
  },
  'alibaba/wan-3.0': {
    ru: 'Текст в видео со звуком, 3–15 секунд, 1080p',
    en: 'Text-to-video with audio, 3–15 seconds, 1080p',
  },
  'alibaba/wan-3.0-prime': {
    ru: 'Старшая Wan: стабильнее движение и лица',
    en: 'Bigger Wan: steadier motion and faces',
  },
  'bytedance/seedance-2.0-fast': {
    ru: 'Быстрые черновики видео со звуком',
    en: 'Fast video drafts with audio',
  },
  'bytedance/seedance-2.5': {
    ru: 'Киношная картинка и синхронный звук — самое дорогое видео',
    en: 'Cinematic look and synced audio — the priciest video',
  },

  // ── Vibecode: видео и музыка ──────────────────────────────────────────
  'seedance-2.0-mini': {
    ru: 'Самое дешёвое видео Vibecode: 480p, 4–15 секунд, со звуком',
    en: 'Cheapest Vibecode video: 480p, 4–15 seconds, with sound',
  },
  'seedance-2.0-fast': {
    ru: 'Быстрый Seedance: черновик со звуком за пару минут',
    en: 'Fast Seedance: a sound-ready draft in a couple of minutes',
  },
  'seedance-2.0': {
    ru: 'Баланс деталей и цены, до 1080p и 15 секунд',
    en: 'Balanced detail and price, up to 1080p and 15 seconds',
  },
  'seedance-2.5': {
    ru: 'Киношная картинка и звук, клипы до 30 секунд',
    en: 'Cinematic look and sound, clips up to 30 seconds',
  },
  'minimax-h3': {
    ru: 'Плавная камера и 2K, длины 4–15 секунд',
    en: 'Smooth camera and 2K, 4–15 second clips',
  },
  'happyhorse-1.1': {
    ru: 'Живая мимика и движение, до 1080p',
    en: 'Lively faces and motion, up to 1080p',
  },
  'happyhorse-1.0': {
    ru: 'Предыдущая HappyHorse: 720p/1080p, только текст в видео',
    en: 'Previous HappyHorse: 720p/1080p, text-to-video only',
  },
  'wan-3.0': {
    ru: 'Универсальное видео Wan: 480p–1080p, 5–15 секунд',
    en: 'All-round Wan video: 480p–1080p, 5–15 seconds',
  },
  'wan-3.0-prime': {
    ru: 'Старшая Wan: стабильнее лица и сложное движение',
    en: 'Bigger Wan: steadier faces and complex motion',
  },
  'kling-3.0': {
    ru: 'Кинематографичный Kling: режимы std/pro, 5–15 секунд',
    en: 'Cinematic Kling: std/pro modes, 5–15 seconds',
  },
  'suno-v4.5': {
    ru: 'Трек по описанию: слова, стиль и настроение',
    en: 'A song from a prompt: lyrics, style and mood',
  },
  'suno-v6': {
    ru: 'Новее и чище v4.5: вокал, аранжировка и микс',
    en: 'Newer and cleaner than v4.5: vocals, arrangement and mix',
  },

  // ── Problembo: 18+ картинки и видео ───────────────────────────────────
  'waifu-studio-2.6': {
    ru: 'Главная вайфу-модель: аниме, 18+, до 12 вариантов за раз',
    en: 'Main waifu model: anime, 18+, up to 12 variants',
  },
  'xl-anime-9': {
    ru: 'Anime XL: чистые линии и предсказуемая композиция',
    en: 'Anime XL: clean lines and predictable composition',
  },
  'animake-v1.1': {
    ru: 'Дешёвый аниме-черновик, 1K или 2K',
    en: 'Cheap anime draft, 1K or 2K',
  },
  'animake-v1.2': {
    ru: 'Точнее в деталях и позе, чем 1.1',
    en: 'More precise detail and pose than 1.1',
  },
  'animake-v1.3': {
    ru: 'С seed и двумя режимами качества',
    en: 'Supports seed and two quality modes',
  },
  'velvet-render-v5-anime': {
    ru: 'Мягкий свет и «дорогая» аниме-подача',
    en: 'Soft light and a premium anime look',
  },
  'velvet-render-v5': {
    ru: 'Фотореализм с живой кожей и светом — 3 единицы',
    en: 'Photoreal skin and light — 3 units',
  },
  'image-gpt-v3.7': {
    ru: 'Новее 3.6: сложные правки и до 7 референсов',
    en: 'Newer than 3.6: complex edits and up to 7 references',
  },
  'gpt-image-nsfw-2.7': {
    ru: '18+ редактор: сложные инструкции, до 2 референсов',
    en: '18+ editor: complex instructions, up to 2 references',
  },
  'studio-vision-3.8': {
    ru: 'Новее 3.6: естественный свет и точное следование промпту',
    en: 'Newer than 3.6: natural light and precise prompt following',
  },
  'openai-gpt-image-2-generate': {
    ru: 'OpenAI Image 2.5: аккуратные детали и текст на картинке',
    en: 'OpenAI Image 2.5: clean details and text in images',
  },
  'grok-imagine-image-generate': {
    ru: 'Grok Imagine 2: фотореализм и точный текст, 1K/2K',
    en: 'Grok Imagine 2: photorealism and accurate text, 1K/2K',
  },
  'framy_v2.0': {
    ru: 'Видео из текста или кадра до 30 секунд, 1080p',
    en: 'Text or image to video up to 30 seconds, 1080p',
  },
  'image-gpt-v3-generate': {
    ru: 'Без цензуры: 18+ без обходов и эвфемизмов',
    en: 'Uncensored: 18+ without workarounds',
  },
  'ps-v5': {
    ru: 'Фотореализм, есть стиль nude-plus для 18+',
    en: 'Photorealism, with a nude-plus style for 18+',
  },
  'Manga Master v4': {
    ru: 'Манга-панели и комиксный штрих',
    en: 'Manga panels and comic linework',
  },
  'nano-banana-2-generate': {
    ru: 'Nano Banana на стороне Problembo, до 4K',
    en: 'Nano Banana via Problembo, up to 4K',
  },
  'wildclips_v4.6': {
    ru: '18+ видео из текста, 5 секунд',
    en: '18+ text-to-video, 5 seconds',
  },
  'framy_nsfw_v1.7': {
    ru: '18+ видео: живая камера и движение',
    en: '18+ video: lively camera and motion',
  },
  'framy_nsfw_v1.8': {
    ru: 'Новее и стабильнее 1.7, только платный баланс',
    en: 'Newer and steadier than 1.7, paid balance only',
  },
  'grok-imagine-video-1.5': {
    ru: 'SFW-видео из текста, быстро и без 18+',
    en: 'SFW text-to-video, fast',
  },
  'suno-5.5': {
    ru: 'Трек со словами или инструментал по описанию',
    en: 'A song with vocals or an instrumental from a prompt',
  },

  // ── Старые провайдеры (модели выключены каталогом) ─────────────────────
  'venice-uncensored-1-2': {
    ru: 'Рабочая лошадка для RP без фильтров: быстро и дёшево',
    en: 'Workhorse for unfiltered RP: fast and cheap',
  },
  'e2ee-gemma-4-26b-a4b-uncensored-p': {
    ru: 'Приватный режим (E2EE) и лёгкие ответы для долгих диалогов',
    en: 'Private mode (E2EE) and light replies for long chats',
  },
  'aion-labs-aion-3-5-mini': {
    ru: 'Живой сторителлинг, хорошо держит характер персонажа',
    en: 'Lively storytelling, keeps the character in character',
  },
  'grok-4-6': {
    ru: 'Сильный общий чат: факты, логика, код — дешевле старшей модели',
    en: 'Strong general chat: facts, logic, code — cheaper than the big one',
  },
  'grok-4-7': {
    ru: 'Умнее и аккуратнее в сложных сценах, лучше держит длинный контекст',
    en: 'Smarter in complex scenes, holds long context better',
  },

  // ── Vibecode: uncensored-чат ──────────────────────────────────────────
  'glm-5.3-flash-abliterated': {
    ru: 'Быстрый uncensored-чат без фильтров: хорош для RP и коротких реплик',
    en: 'Fast uncensored chat without filters: good for RP and short replies',
  },
  'deepseek-v4.1-flash-abliterated': {
    ru: 'Uncensored DeepSeek: рассуждает и держит длинную сцену',
    en: 'Uncensored DeepSeek: reasons well and holds a long scene',
  },
  'kimi-k3.1-pro-uncensored': {
    ru: 'Флагман Kimi без цензуры; если провайдер временно лежит — попробуй позже',
    en: 'Kimi flagship without censorship; if the provider is down, try again later',
  },

  // ── Картинки ──────────────────────────────────────────────────────────
  'seedream-v4': {
    ru: 'Универсал: и аниме, и реализм, до 4K, держит композицию — бери, если не знаешь, что выбрать',
    en: 'All-rounder: anime and realism, up to 4K, keeps composition — pick it if unsure',
  },
  'gpt-image-2': {
    ru: 'Понимает длинный промпт и рисует текст на картинке, быстро',
    en: 'Follows long prompts and renders text in images, fast',
  },
  'gpt-image-2.5': {
    ru: 'Точнее следует инструкциям и аккуратнее в деталях',
    en: 'Follows instructions more precisely, cleaner details',
  },
  'gpt-image-2-vip': {
    ru: 'Максимум деталей и апскейл до 4K — для обложек и печати',
    en: 'Max detail and 4K upscale — for covers and print',
  },
  'gpt-image-2.5-flare': {
    ru: 'Художественный стиль: свет, цвет и «вкус» картинки',
    en: 'Artistic look: light, colour and overall taste',
  },
  'gpt-image-2.5-sunburst': {
    ru: 'Яркие насыщенные цвета, постерная подача',
    en: 'Vivid saturated colour, poster-like feel',
  },
  'nano-banana-2.1': {
    ru: 'Лучше всех рисует надписи и держит аниме-стиль',
    en: 'Best at lettering and keeping anime style',
  },

  // ── Правка картинок ───────────────────────────────────────────────────
  'qwen-edit-uncensored': {
    ru: 'Меняет детали по референсу: цвет, одежду, фон — без фильтра',
    en: 'Edits details from a reference: colour, clothes, background — unfiltered',
  },

  // ── Видео ─────────────────────────────────────────────────────────────
  'minimax-h3-image-to-video': {
    ru: 'Оживляет готовую картинку: движение камеры и лёгкая анимация',
    en: 'Brings a still to life: camera move and light animation',
  },
  'wan-2-7-enhanced-text-to-video': {
    ru: 'Дешёвле флагманов, стабильная камера для простых сцен',
    en: 'Cheaper than flagships, stable camera for simple scenes',
  },
  'wan-2-7-enhanced-image-to-video': {
    ru: 'Оживляет кадр дешевле MiniMax — для черновиков движения',
    en: 'Animates a frame cheaper than MiniMax — good for motion drafts',
  },
  'minimax-h3-enhanced-text-to-video': {
    ru: 'Лучшая физика и движение — для ключевых кадров, стоит дорого',
    en: 'Best physics and motion — for hero shots, priced high',
  },
  'minimax-h3-enhanced-reference-to-video': {
    ru: 'Держит стиль референса весь клип, а не только первый кадр',
    en: 'Holds the reference style for the whole clip, not just the first frame',
  },

  // ── Озвучка ───────────────────────────────────────────────────────────
  'tts-inworld-1-5-max': {
    ru: 'Самый дешёвый голос, естественные паузы — для длинных текстов',
    en: 'Cheapest voice, natural pauses — good for long texts',
  },
  'tts-minimax-speech-02-hd': {
    ru: 'HD-голос с выразительной дикцией — для озвучки роликов',
    en: 'HD voice with expressive diction — for narrated clips',
  },
  'elevenlabs-tts-v4': {
    ru: 'Живые эмоции и интонации, ближе всего к настоящей речи',
    en: 'Real emotion and intonation, closest to human speech',
  },

  // ── Музыка и звуки ────────────────────────────────────────────────────
  'lyria-3-pro': {
    ru: 'Музыкальная подложка под сцену: настроение, темп, инструменты',
    en: 'Music bed for a scene: mood, tempo, instruments',
  },
  'sonilo-v1-1-sound-effects': {
    ru: 'Короткие эффекты: шаги, удары, атмосфера — дёшево за штуку',
    en: 'Short effects: steps, hits, ambience — cheap per sound',
  },
  'seed-audio-1-0': {
    ru: 'Звуки и шумы по описанию, но дороже за секунду',
    en: 'Sounds and noise from text, but pricier per second',
  },
};

/** Подпись модели по api_id; null — если для неё ещё не написали. */
export function modelNote(apiId: string, lang: 'ru' | 'en'): string | null {
  const note = MODEL_NOTES[apiId];
  return note ? note[lang] : null;
}
