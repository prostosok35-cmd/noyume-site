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
  // ── Чат ────────────────────────────────────────────────────────────────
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
