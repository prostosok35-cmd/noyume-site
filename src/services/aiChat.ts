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

// Серверная синхронизация: тот же staged-api, что и ниже, но в фоне.
import {
  pushConversation,
  flushConversation,
  deleteServerConversation,
  listServerConversations,
  getServerConversation,
  getDeviceKey,
} from '@/services/chatStore';

/** Как паюлод сохранённого чата выглядит для серверного стора. */
function toServerPayload(conv: StoredChat) {
  return {
    title: typeof conv.title === 'string' ? conv.title : '',
    lastMessage: Array.isArray(conv.messages) && conv.messages.length > 0
      ? String(conv.messages[conv.messages.length - 1].content ?? '').slice(0, 200)
      : '',
    messages: Array.isArray(conv.messages) ? conv.messages : [],
    modelId: typeof conv.modelId === 'string' ? conv.modelId : '',
    draft: typeof conv.draft === 'string' ? conv.draft : undefined,
  };
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export function proxyUrl(): string | null {
  if (!SUPABASE_URL) return null;
  return `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/ai-proxy`;
}

/**
 * ai-proxy сам списывает сообщение и присылает свежий снимок кошелька в том
 * же ответе. Событие обновляет шапку/панель Y без лишнего GET wallet-api.
 */
function publishWallet(wallet: unknown): void {
  if (!wallet || typeof wallet !== 'object' || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('yume:wallet', { detail: wallet }));
}

/** Платёж не прошёл: Y-бюджет и старый пакет кончились, а Y не хватает. */
export class ChatPaymentError extends Error {
  readonly need: number;

  constructor(message: string, need: number) {
    super(message);
    this.name = 'ChatPaymentError';
    this.need = need;
  }
}

/** AI считается подключённым, если конфиг Supabase есть (прокси сам скажет 503). */
export function isAiConfigured(): boolean {
  return Boolean(proxyUrl() && SUPABASE_ANON_KEY);
}

function headers(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    ...(SUPABASE_ANON_KEY ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
    // Паспорт устройства: прокси считает по нему суточную квоту, чтобы
    // публичным anon-ключом нельзя было бесконечно жечь ключи провайдера.
    'x-device-key': getDeviceKey(),
  };
}

// --- Разрешённые модели (белый список задаёт админ) ---

/**
 * Запись белого списка: "realId" или "realId|Показанное имя" или
 * "realId|Показанное имя|18+" или "realId|Показанное имя|18+|ЦенаY".
 * Пример: "grok-4-6|NoYume 1.0|18+|5" — видна как NoYume 1.0, доступна
 * только при режиме 18+ и стоит 5 Y за сообщение.
 */
export interface AllowedModel {
  /** Реальный id модели у провайдера — уходит в ai-proxy. */
  id: string;
  /** Что видит пользователь; без алиаса = реальный id. */
  label: string;
  /** Взрослая (uncensored) модель — гейтится режимом 18+. */
  adult: boolean;
  /** Цена за сообщение в Y (null = не задана, fallback на дефолт). */
  costY: number | null;
  /** Фон-проверка ai-health: null = ещё не проверялась или улучшена. */
  health?: 'ok' | 'down' | 'unknown' | null;
}

function parseModelEntries(raw: unknown, healthMap?: Record<string, string>): AllowedModel[] {
  if (!Array.isArray(raw)) return [];
  const out: AllowedModel[] = [];
  for (const e of raw) {
    if (typeof e !== 'string' || !e.trim()) continue;
    const parts = e.split('|').map((p) => p.trim());
    const realId = parts[0];
    if (!realId) continue;
    const costRaw = Number(parts[3]);
    const healthRaw = healthMap?.[realId];
    out.push({
      id: realId,
      label: parts[1] || realId,
      adult: parts[2]?.toLowerCase() === '18+',
      costY: Number.isFinite(costRaw) && costRaw > 0 ? Math.floor(costRaw) : null,
      health:
        healthRaw === 'ok' || healthRaw === 'down' || healthRaw === 'unknown' ? healthRaw : null,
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
  const data = (await res.json()) as { models?: unknown; health?: Record<string, string> };
  return parseModelEntries(data.models, data.health);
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
  opts: {
    modelId: string;
    characterId?: string;
    systemId?: string;
    maxTokens?: number;
    temperature?: number;
    /** Пароль админки: служебные вызовы не должны тратить кошелёк устройства. */
    adminPassword?: string;
  },
): Promise<string> {
  const url = proxyUrl();
  if (!url) throw new Error('AI ещё не подключён — нужен Supabase-проект.');

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: opts.adminPassword
        ? { ...headers(), Authorization: `Bearer ${opts.adminPassword}` }
        : headers(),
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

  const data = (await res.json().catch(() => null)) as {
    content?: string;
    error?: string;
    code?: string;
    need?: number;
    wallet?: unknown;
  } | null;

  if (!res.ok) {
    // Даже при ошибке прокси мог прислать снимок после возврата квоты.
    if (data?.wallet) publishWallet(data.wallet);
    if (res.status === 402 || data?.code === 'insufficient_funds') {
      throw new ChatPaymentError(
        data?.error || 'Не хватает Y для этой модели.',
        Number(data?.need) || 0,
      );
    }
    throw new Error(data?.error || `Прокси вернул ${res.status}`);
  }

  if (data?.wallet) publishWallet(data.wallet);
  if (!data?.content) throw new Error('Пустой ответ от модели.');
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
  /** Недописанный черновик — свой у каждого диалога (AnyChars, часть 3). */
  draft?: string;
  /** Мета диалога: автозаголовок/переименование, хранится рядом с сообщениями. */
  title?: string;
}

/**
 * Реестр диалогов: у каждого разговора свой ключ в LS_CHATS, кроме того
 * хранится человекочитаемый заголовок и время последнего сообщения —
 * так работают сайдбары «мои чаты» (как в ChatGPT).
 */
export interface ConversationMeta {
  key: string;
  title: string;
  /** Последнее сообщение — для предпросмотра. */
  lastMessage: string;
  updatedAt: string; // ISO
  count: number;
}

function readStore(): Record<string, StoredChat & { title?: string }> {
  try {
    const raw = window.localStorage.getItem(LS_CHATS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredChat & { title?: string }>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Список сохранённых диалогов, свежие сверху.
 * Мержит localStorage-кэш и сервер: серверные чаты, которых нет в кэше
 * (например, с другого устройства или после чистки браузера), тоже видны. */
export function listConversations(): ConversationMeta[] {
  const store = readStore();
  return Object.entries(store)
    .map(([key, conv]) => ({
      key,
      title: (typeof conv.title === 'string' && conv.title) || '',
      lastMessage: conv.messages.at(-1)?.content.slice(0, 80) ?? '',
      updatedAt: conv.messages.at(-1)?.at ?? '',
      count: conv.messages.length,
    }))
    .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
}

/** Серверный список чатов — со свежими метами даже если кэш пуст.
 * Асинхронный: сайдбары вызывают его сами (или polling по интервалу). */
export async function listConversationsRemote(): Promise<ConversationMeta[]> {
  const rows = await listServerConversations();
  return rows.map((r) => ({
    key: r.key,
    title: r.title || '',
    lastMessage: (r.last_message ?? '').slice(0, 80),
    updatedAt: r.updated_at,
    count: r.message_count,
  }));
}

/** Заголовок диалога (для сайдбара). */
export function getConversationTitle(convKey: string): string | null {
  const conv = readStore()[convKey];
  return conv?.title ?? null;
}

/** Задать заголовок (переименование) — и в кэше, и на сервере сразу. */
export function renameConversation(convKey: string, title: string): void {
  let updated: (StoredChat & { title?: string }) | null = null;
  try {
    const store = readStore();
    if (!store[convKey]) return;
    store[convKey].title = title.trim().slice(0, 60);
    window.localStorage.setItem(LS_CHATS, JSON.stringify(store));
    updated = store[convKey];
  } catch {
    /* ignore */
  }
  if (updated) flushConversation(convKey, toServerPayload(updated));
}

/** Удалить диалог целиком (и в кэше, и на сервере). */
export function deleteConversation(convKey: string): void {
  try {
    const store = readStore();
    delete store[convKey];
    window.localStorage.setItem(LS_CHATS, JSON.stringify(store));
  } catch {
    /* ignore */
  }
  void deleteServerConversation(convKey);
}

/**
 * Диалог с персонажем — несколько параллельных разговоров с ОДНИМ
 * персонажем (как разные треды в ChatGPT). Ключи: c:<charId>:<uuid>,
 * активный диалог персонажа — в LS_CHAR_ACTIVE (карта charId → convKey).
 * Старый одиночный ключ c:<charId> остаётся совместим: если активный
 * не выбран, он используется как есть.
 */
export const CHAR_PREFIX = 'c:';
const LS_CHAR_ACTIVE = 'yume:char-active';

function charActiveMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(LS_CHAR_ACTIVE);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Активный диалог персонажа: выбранный или легаси c:<id>, или null. */
export function getActiveCharKey(charId: string): string | null {
  const chosen = charActiveMap()[charId];
  if (chosen && readStore()[chosen]) return chosen;
  const legacy = `${CHAR_PREFIX}${charId}`;
  if (readStore()[legacy]) return legacy; // диалог, начатый до многодиалоговости
  return null;
}

function setCharActive(charId: string, convKey: string): void {
  try {
    const map = charActiveMap();
    map[charId] = convKey;
    window.localStorage.setItem(LS_CHAR_ACTIVE, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

/** Все диалоги этого персонажа, свежие сверху. */
export function listCharacterConversations(charId: string): ConversationMeta[] {
  const prefix = `${CHAR_PREFIX}${charId}`;
  return listConversations().filter((c) => c.key === prefix || c.key.startsWith(`${prefix}:`));
}

/** Новый диалог с персонажем (и сразу активный). */
export function createCharacterConversation(charId: string): string {
  const key = `${CHAR_PREFIX}${charId}:${crypto.randomUUID()}`;
  setCharActive(charId, key);
  saveConversation(key, { messages: [], modelId: '' });
  return key;
}

export function switchCharacterConversation(charId: string, convKey: string): void {
  setCharActive(charId, convKey);
}

/** У персонажа есть хотя бы один сохранённый диалог (для бейджа на карточке). */
export function hasCharacterConversations(charId: string): boolean {
  return listCharacterConversations(charId).length > 0;
}

/**
 * Свободный чат Студии (без персонажа) — несколько параллельных чатов:
 * активный ключ живёт в LS_FREE_ACTIVE, сами чаты под ключами studio:<uuid>.
 */
export const FREE_STUDIO_PREFIX = 'studio:';
const LS_FREE_ACTIVE = 'yume:studio-active';

/** Активный ключ свободного чата (или null — ещё не создан). */
export function getActiveFreeKey(): string | null {
  const k = window.localStorage.getItem(LS_FREE_ACTIVE);
  return k && k.startsWith(FREE_STUDIO_PREFIX) ? k : null;
}

export function setActiveFreeKey(convKey: string): void {
  window.localStorage.setItem(LS_FREE_ACTIVE, convKey);
}

/** Новый (и сразу активный) свободный чат. */
export function createFreeConversation(): string {
  const key = `${FREE_STUDIO_PREFIX}${crypto.randomUUID()}`;
  setActiveFreeKey(key);
  saveConversation(key, { messages: [], modelId: '' });
  return key;
}

export function loadFreeConversation(): StoredChat {
  const key = getActiveFreeKey();
  return key ? loadConversation(key) : { messages: [], modelId: '' };
}

export function saveFreeConversation(chat: StoredChat): void {
  const key = getActiveFreeKey();
  if (key) saveConversation(key, chat);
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
        draft: typeof conv.draft === 'string' ? conv.draft : '',
      };
    }
    return { messages: [], modelId: '' };
  } catch {
    return { messages: [], modelId: '' };
  }
}

/** Асинхронная загрузка: сервер > localStorage-кэш > пустой чат.
 * Сайдбары вызывают её при открытии диалога; если сервер вернул более
 * свежую версию (например, с другого устройства), кэш обновляется. */
export async function loadConversationRemote(convKey: string): Promise<StoredChat> {
  const local = loadConversation(convKey);
  const remote = await getServerConversation(convKey);
  if (!remote) return local;
  const remoteChat: StoredChat = {
    messages: (Array.isArray(remote.messages) ? remote.messages : []).filter(
      (m): m is StoredChat['messages'][number] =>
        m &&
        typeof m === 'object' &&
        typeof (m as { id?: unknown }).id === 'string' &&
        typeof m.content === 'string' &&
        typeof m.at === 'string' &&
        (m.role === 'user' || m.role === 'assistant'),
    ),
    modelId: typeof remote.model_id === 'string' ? remote.model_id : '',
    draft: typeof remote.draft === 'string' ? remote.draft : '',
  };
  const remoteUpdatedAt = remote.updated_at ? new Date(remote.updated_at).getTime() : 0;
  const localUpdatedAt = local.messages.at(-1)?.at
    ? new Date(local.messages.at(-1)!.at).getTime()
    : 0;
  // Сервер свежее — обновляем кэш, чтобы сайдбар и последующие рендеры
  // использовали одну и ту же версию.
  if (remoteUpdatedAt >= localUpdatedAt) {
    try {
      const store = readStore();
      store[convKey] = { ...remoteChat, title: remote.title ?? undefined };
      window.localStorage.setItem(LS_CHATS, JSON.stringify(store));
    } catch {
      /* ignore */
    }
    return remoteChat;
  }
  // Кэш свежее — серверу есть что отдать, но локальная версия новее;
  // вернём локальную, сервер подтянется при следующем push.
  return local;
}

/** Сохранить только черновик диалога, не трогая сообщения. */
export function saveDraft(convKey: string, draft: string): void {
  try {
    const store = readStore();
    if (!store[convKey]) return; // диалог ещё не создан — сохранится вместе с первым сообщением
    store[convKey] = { ...store[convKey], draft };
    window.localStorage.setItem(LS_CHATS, JSON.stringify(store));
    pushConversation(convKey, toServerPayload(store[convKey]));
  } catch {
    /* переполнение квоты не критично */
  }
}

export function saveConversation(convKey: string, chat: StoredChat, maxConversations = 50): void {
  let merged: StoredChat & { title?: string } = chat;
  try {
    const store = readStore();
    // Авто-заголовок: первым сообщением пользователя (реплейсится переименованием).
    if (typeof store[convKey]?.title !== 'string' || !store[convKey].title) {
      const firstUser = chat.messages.find((m) => m.role === 'user');
      if (firstUser) chat.title = firstUser.content.trim().slice(0, 50) || chat.title;
    }
    // Черновик не затираем: если в вызове не передан новый draft,
    // сохраняем тот, что лежит в сторе (мог быть обновлён saveDraft).
    const prev = store[convKey];
    merged = chat.draft === undefined && prev && typeof prev.draft === 'string'
      ? { ...chat, draft: prev.draft }
      : chat;
    store[convKey] = merged;
    // LRU-кэш теперь щедрее (50): сервер держит все, кэш только ускоряет рендер.
    const keys = Object.keys(store);
    if (keys.length > maxConversations) {
      for (const k of keys.slice(0, keys.length - maxConversations)) delete store[k];
    }
    window.localStorage.setItem(LS_CHATS, JSON.stringify(store));
  } catch {
    /* переполнение квоты не критично */
  }
  // Серверная синхронизация (debounce 500 мс) — не блокирует UI.
  pushConversation(convKey, toServerPayload(merged));
}

// --- Админка: чтение/запись настроек через админ-пароль ---

export interface AiSettings {
  configured: boolean;
  /** Статус серверных ключей по провайдерам (значения ключей не приходят). */
  providers: { ofox: boolean; problembo: boolean };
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
    providers?: { ofox?: boolean; problembo?: boolean };
    systemPrompt?: string;
    allowedModels?: unknown;
  };
  return {
    configured: Boolean(data.configured),
    providers: {
      ofox: Boolean(data.providers?.ofox),
      problembo: Boolean(data.providers?.problembo),
    },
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
