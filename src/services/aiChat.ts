/**
 * Клиент AI-прокси (Supabase edge-function `ai-proxy`).
 *
 * Архитектура монетизации: ключ провайдера и системный промпт живут ТОЛЬКО
 * на сервере (Secrets + таблица ai_settings). Пользователь сайта не настраивает
 * провайдера и не видит ключ — он платит Y за сообщение, хозяин сайта платит
 * провайдеру. В Настройках браузера — только выбор модели из разрешённого
 * списка, который задаёт админ.
 *
 * До подключения Supabase (нет VITE_SUPABASE_URL) все функции честно
 * сообщают, что AI ещё не подключён.
 */

const LS_CHATS = 'yume:chat';
const LS_CHAT_MODEL = 'noyume:chat-model';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export function proxyUrl(): string | null {
  if (!SUPABASE_URL) return null;
  return `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/ai-proxy`;
}

/** AI считается подключённым, если конфиг Supabase есть (прокси сам скажет 503). */
export function isAiConfigured(): boolean {
  return Boolean(proxyUrl() && SUPABASE_ANON_KEY);
}

function headers(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    ...(SUPABASE_ANON_KEY ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
  };
}

// --- Разрешённые модели (белый список задаёт админ) ---

/**
 * Запись белого списка: "realId" или "realId|Показанное имя" или
 * "realId|Показанное имя|18+" (третий сегмент — флаг взрослой модели).
 * Пример: "grok-4-6|NoYume 1.0|18+" — видна как NoYume 1.0, доступна
 * только при включённом режиме 18+ (uncensored-модель).
 */
export interface AllowedModel {
  /** Реальный id модели у провайдера — уходит в ai-proxy. */
  id: string;
  /** Что видит пользователь; без алиаса = реальный id. */
  label: string;
  /** Взрослая (uncensored) модель — гейтится режимом 18+. */
  adult: boolean;
}

function parseModelEntries(raw: unknown): AllowedModel[] {
  if (!Array.isArray(raw)) return [];
  const out: AllowedModel[] = [];
  for (const e of raw) {
    if (typeof e !== 'string' || !e.trim()) continue;
    const parts = e.split('|').map((p) => p.trim());
    const realId = parts[0];
    if (!realId) continue;
    out.push({
      id: realId,
      label: parts[1] || realId,
      adult: parts[2]?.toLowerCase() === '18+',
    });
  }
  return out;
}

export async function fetchAllowedModels(): Promise<AllowedModel[]> {
  const url = proxyUrl();
  if (!url) throw new Error('AI ещё не подключён — нужен Supabase-проект.');
  const res = await fetch(url, {
    method: 'GET',
    headers: headers(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`ai-proxy вернул ${res.status}: ${text.slice(0, 160)}`);
  }
  const data = (await res.json()) as { models?: unknown };
  return parseModelEntries(data.models);
}

// --- Вызов провайдера через прокси ---

export interface ChatTurnMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Бросает Error с понятным текстом; UI показывает его как есть.
 * История — только user/assistant: системный промпт добавляется НА СЕРВЕРЕ.
 * Если нужен не чат-промпт, а именованный серверный (например, ассистент
 * фасовки) — передай systemId.
 */
export async function chatCompletion(
  messages: ChatTurnMessage[],
  opts: { modelId: string; characterId?: string; systemId?: string; maxTokens?: number; temperature?: number },
): Promise<string> {
  const url = proxyUrl();
  if (!url) throw new Error('AI ещё не подключён — нужен Supabase-проект.');

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        modelId: opts.modelId,
        messages,
        characterId: opts.characterId,
        systemId: opts.systemId,
        maxTokens: opts.maxTokens ?? 600,
        temperature: opts.temperature ?? 0.9,
      }),
    });
  } catch {
    throw new Error('Прокси недоступен: сеть или CORS.');
  }

  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || `Прокси вернул ${res.status}`);
  }

  const data = (await res.json()) as { content?: string };
  if (!data.content) throw new Error('Пустой ответ от модели.');
  return data.content.trim();
}

// --- Выбор модели чата (персистится отдельно) ---

export function getChatModel(): string | null {
  return window.localStorage.getItem(LS_CHAT_MODEL);
}

export function setChatModel(modelId: string): void {
  window.localStorage.setItem(LS_CHAT_MODEL, modelId);
}

// --- Персист диалогов (единый ключ «очистить чаты» в Настройках) ---

export interface StoredChat {
  messages: { id: string; role: 'user' | 'assistant'; content: string; at: string }[];
  modelId: string;
}

/**
 * Свободный чат Студии (без персонажа) — персистится отдельно,
 * чтобы «очистить чаты» в Настройках чистил и его.
 */
export const FREE_STUDIO_CONV_KEY = 'studio:free';

export function loadFreeConversation(): StoredChat {
  return loadConversation(FREE_STUDIO_CONV_KEY);
}

export function saveFreeConversation(chat: StoredChat): void {
  saveConversation(FREE_STUDIO_CONV_KEY, chat);
}

export function loadConversation(convKey: string): StoredChat {
  try {
    const raw = window.localStorage.getItem(LS_CHATS);
    if (!raw) return { messages: [], modelId: '' };
    const parsed = JSON.parse(raw) as Record<string, StoredChat>;
    const conv = parsed[convKey];
    if (conv && Array.isArray(conv.messages)) {
      return {
        messages: conv.messages,
        modelId: typeof conv.modelId === 'string' ? conv.modelId : '',
      };
    }
    return { messages: [], modelId: '' };
  } catch {
    return { messages: [], modelId: '' };
  }
}

export function saveConversation(convKey: string, chat: StoredChat, maxConversations = 10): void {
  try {
    const raw = window.localStorage.getItem(LS_CHATS);
    const store = raw ? (JSON.parse(raw) as Record<string, StoredChat>) : {};
    store[convKey] = chat;
    // LRU: держим не более maxConversations последних диалогов
    const keys = Object.keys(store);
    if (keys.length > maxConversations) {
      for (const k of keys.slice(0, keys.length - maxConversations)) delete store[k];
    }
    window.localStorage.setItem(LS_CHATS, JSON.stringify(store));
  } catch {
    /* переполнение квоты не критично */
  }
}

// --- Админка: чтение/запись настроек через админ-пароль ---

export interface AiSettings {
  configured: boolean;
  systemPrompt: string;
  allowedModels: string[];
}

export async function fetchAiSettings(adminPassword: string): Promise<AiSettings> {
  const url = proxyUrl();
  if (!url) throw new Error('Конфиг Supabase отсутствует (.env).');
  const res = await fetch(url, {
    method: 'GET',
    headers: { ...headers(), Authorization: `Bearer ${adminPassword}` },
  });
  if (!res.ok) throw new Error(`ai-proxy status вернул ${res.status}`);
  const data = (await res.json()) as {
    configured?: boolean;
    systemPrompt?: string;
    allowedModels?: unknown;
  };
  return {
    configured: Boolean(data.configured),
    systemPrompt: typeof data.systemPrompt === 'string' ? data.systemPrompt : '',
    allowedModels: Array.isArray(data.allowedModels)
      ? data.allowedModels.filter((m): m is string => typeof m === 'string')
      : [],
  };
}

export async function saveAiSettings(
  adminPassword: string,
  settings: { systemPrompt: string; allowedModels: string[] }
): Promise<void> {
  const url = proxyUrl();
  if (!url) throw new Error('Конфиг Supabase отсутствует (.env).');
  const res = await fetch(url, {
    method: 'PUT',
    headers: { ...headers(), Authorization: `Bearer ${adminPassword}` },
    body: JSON.stringify(settings),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || `ai-proxy PUT вернул ${res.status}`);
  }
}
