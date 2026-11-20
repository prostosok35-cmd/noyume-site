import supabase from '@/utils/supabase';
import type { ProductAttribute } from '@/data/content';
import { prepareImageUpload } from '@/utils/imageFile';
import { CATALOG_CHANGED_EVENT } from '@/context/CatalogContext';

const ADMIN_PASSWORD_KEY = 'noyume_admin_password';

/** Действия, после которых витрине нужно перечитать каталог. */
const WRITE_ACTIONS = new Set(['create', 'update', 'delete', 'replace_links']);

export function getAdminPassword(): string | null {
  return sessionStorage.getItem(ADMIN_PASSWORD_KEY);
}

export function setAdminPassword(password: string): void {
  sessionStorage.setItem(ADMIN_PASSWORD_KEY, password);
}

export function clearAdminPassword(): void {
  sessionStorage.removeItem(ADMIN_PASSWORD_KEY);
}

export const FUNCTION_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-api`;

async function adminCall(action: string, payload: Record<string, unknown> = {}): Promise<unknown> {
  const password = getAdminPassword();
  if (!password) throw new Error('Нет админ-сессии — войди заново.');

  // Без таймаута зависший запрос оставлял кнопку входа в «Checking...»
  // навсегда — fetch не бросает ошибку, пока браузер ждёт ответ.
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  let response: Response;
  try {
    response = await fetch(FUNCTION_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${password}`,
      },
      body: JSON.stringify({ action, ...payload }),
      signal: controller.signal,
    });
  } catch {
    // Раньше любая сетевая ошибка выглядела как «неверный пароль»:
    // fetch бросал, а форма входа ловила всё одним сообщением.
    throw new Error('Нет связи с сервером админки. Проверь интернет и повтори.');
  } finally {
    window.clearTimeout(timeout);
  }

  const raw = await response.text();
  let data: { error?: string } | null = null;
  try {
    data = raw ? (JSON.parse(raw) as { error?: string }) : null;
  } catch {
    // 5xx от прокси/шлюза может прийти HTML — не выдаём его за пароль.
  }

  if (response.status === 401) {
    clearAdminPassword();
    throw new Error('Неверный пароль админки.');
  }
  if (!response.ok) {
    throw new Error(
      data?.error || `Сервер админки ответил ${response.status}. Повтори позже.`,
    );
  }

  // Запись в каталог — говорим витрине перечитать данные без перезагрузки.
  if (WRITE_ACTIONS.has(action)) {
    window.dispatchEvent(new Event(CATALOG_CHANGED_EVENT));
  }
  return data;
}

// --- Types ---

export interface WorldRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CharacterRow {
  id: string;
  world_id: string;
  slug: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ImageRow {
  id: string;
  character_id: string;
  stock_url: string | null;
  full_url: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ProductRow {
  id: string;
  character_id: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  price: number;
  currency: string;
  delivery_quality: 'stock' | '4k';
  is_collection: boolean;
  /** 18+ пак: обложка и превью не показываются без взрослого режима. */
  is_adult: boolean;
  /** Характеристики товара (формируются в админке). */
  attributes: ProductAttribute[] | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ProductImageLink {
  product_id: string;
  image_id: string;
  sort_order: number;
}

export interface ProductIncludeLink {
  parent_product_id: string;
  included_product_id: string;
  sort_order: number;
}

export interface ChatCharacterRow {
  id: string;
  /** Мир персонажа: связывает карточку чата с игрой и миром на сайте. */
  world_id: string | null;
  name: string;
  tagline: string | null;
  avatar_url: string | null;
  category: 'sfw' | 'adult';
  description: string | null;
  /** Только для админки: публичному клиенту колонка не выдаётся. */
  system_prompt?: string;
  /** Карточка JanitorAI-стиля. */
  personality: string | null;
  scenario: string | null;
  first_message: string | null;
  alt_greetings: string[] | null;
  example_dialogue: string | null;
  /** 0–100: как часто персонаж добавляет неожиданные ходы/эмоции. */
  spontaneity: number | null;
  mood: string | null;
  unexpected_chance: number | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** Образ персонажа — предмет коллекции в игре. */
export interface GameLookRow {
  id: string;
  character_id: string;
  title: string;
  art_url: string | null;
  rarity: number;
  /** Цена в очках за тапы. */
  price: number;
  quote: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AiModelRow {
  id: string;
  kind: 'chat' | 'image' | 'image-edit' | 'video' | 'tts' | 'music' | 'sfx';
  provider: string;
  api_id: string;
  display_label: string;
  rating: 'sfw' | 'adult';
  tier: 'free' | 'yume' | 'yumePro' | null;
  price_y: number;
  price_unit:
    | 'message'
    | 'image'
    | 'edit'
    | 'voice-200-chars'
    | 'video-quote'
    | 'audio-quote'
    | 'music-gen';
  active: boolean;
  inactive_reason: string | null;
  tags: string[];
  /** Фон-проверка ai-health: unknown | ok | down. */
  health_status: 'unknown' | 'ok' | 'down';
  health_checked_at: string | null;
  health_error: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** Расход AI за сутки — агрегаты из таблицы ai_usage (action "ai-usage"). */
export interface AiUsageSlice {
  kind: string;
  model: string;
  requests: number;
  devices?: number;
}

export interface AiUsageDevice {
  device_key: string;
  ip: string;
  requests: number;
  kinds: Record<string, number>;
  last_update: string;
}

export interface AiSpendModel {
  kind: string;
  model: string;
  /** Завершённые запросы из ai_request_log. */
  requests: number;
  /** Себестоимость в рублях. */
  costRub: number;
  /** Сколько Y при этом списано с пользователей. */
  chargedY: number;
}

export interface AiSpendSnapshot {
  dayCostRub: number;
  dayChargedY: number;
  dayRequests: number;
  byModel: AiSpendModel[];
  byDay: Array<{ day: string; costRub: number }>;
}

export interface AiUsageSnapshot {
  day: string;
  totals: {
    requests: number;
    /** Фактическая себестоимость за день, в рублях. */
    costRub?: number;
    /** Сколько Y списано с пользователей за день. */
    chargedY?: number;
    devices: number;
    models: number;
    networks: number;
  };
  byKind: AiUsageSlice[];
  byModel: AiUsageSlice[];
  byDevice: AiUsageDevice[];
  week: Array<{ day: string; requests: number; costRub?: number }>;
  /** Фактический расход из ai_request_log. */
  spend: AiSpendSnapshot;
}

export interface ProductPreviewLink {
  product_id: string;
  image_id: string;
  sort_order: number;
}

/** Заявка в публичную галерею из user_files (модерация). */
export interface GalleryModerationRow {
  id: string;
  kind: 'image' | 'video' | 'audio';
  mime_type: string;
  size_bytes: number;
  prompt: string;
  model_label: string;
  is_adult: boolean;
  gallery_status: 'pending' | 'approved' | 'rejected';
  gallery_note: string | null;
  gallery_url: string | null;
  gallery_requested_at: string | null;
  gallery_reviewed_at: string | null;
  created_at: string;
  /** Подписанная ссылка на приватный файл — только для админки. */
  previewUrl: string | null;
  url: string | null;
}

// --- API ---

export const adminApi = {
  list: (table: string, filter?: Record<string, unknown>) =>
    adminCall('list', { table, filter }) as Promise<unknown>,

  get: (table: string, id: string) =>
    adminCall('get', { table, id }) as Promise<unknown>,

  create: (table: string, record: Record<string, unknown>) =>
    adminCall('create', { table, record }) as Promise<unknown>,

  update: (table: string, id: string, record: Record<string, unknown>) =>
    adminCall('update', { table, id, record }) as Promise<unknown>,

  delete: (table: string, id: string) =>
    adminCall('delete', { table, id }) as Promise<unknown>,

  replaceLinks: (
    table: string,
    filter: Record<string, unknown>,
    records: Array<Record<string, unknown>>
  ) => adminCall('replace_links', { table, filter, records }) as Promise<unknown>,

  /** Расход AI: сутки (по умолчанию сегодня, UTC) + итоги за 7 дней. */
  aiUsage: (day?: string) => adminCall('ai-usage', { day }) as Promise<AiUsageSnapshot>,

  /** Очередь модерации публичной галереи. */
  galleryList: (status: 'pending' | 'approved' | 'rejected' = 'pending') =>
    adminCall('gallery-list', { status }) as Promise<GalleryModerationRow[]>,

  /** Одобрить или отклонить работу; одобрение публикует копию в R2. */
  galleryReview: (fileId: string, decision: 'approve' | 'reject', note?: string) =>
    adminCall('gallery-review', { fileId, decision, note }) as Promise<{
      ok: boolean;
      status: 'approved' | 'rejected';
      url?: string;
    }>,

  /** Загрузка обложки/аватара/арта в Cloudflare R2 через admin-api.
   * Картинка сначала ужимается на клиенте (prepareImageUpload): фото с
   * телефона иначе морозило вкладку, а сервер принимает ≤2 МБ.
   * maxSide — 1600 для обложек, ART_MAX_SIDE (2560) для артов галереи.
   * Ответ — { url } публичной ссылки на объект в бакете. */
  uploadMedia: async (file: File, options: { maxSide?: number } = {}): Promise<string> => {
    const prepared = await prepareImageUpload(file, options);
    const result = (await adminCall('upload-media', {
      fileName: prepared.fileName,
      contentType: prepared.contentType,
      dataBase64: prepared.dataUrl,
    })) as { url?: string };
    if (!result?.url) throw new Error('Сервер не вернул URL загруженного файла');
    return result.url;
  },
};

// --- Public read helpers (use anon key directly via supabase client) ---

export async function fetchActiveWorlds(): Promise<WorldRow[]> {
  const { data, error } = await supabase
    .from('worlds')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data || []) as WorldRow[];
}

export async function fetchCharactersByWorld(worldId: string): Promise<CharacterRow[]> {
  const { data, error } = await supabase
    .from('characters')
    .select('*')
    .eq('world_id', worldId)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data || []) as CharacterRow[];
}

export async function fetchImagesByCharacter(characterId: string): Promise<ImageRow[]> {
  const { data, error } = await supabase
    .from('images')
    .select('*')
    .eq('character_id', characterId)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data || []) as ImageRow[];
}

export async function fetchProductsByCharacter(characterId: string): Promise<ProductRow[]> {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('character_id', characterId)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data || []) as ProductRow[];
}

/**
 * Публичный ростер чат-персонажей (запрет на неактивные — через RLS).
 * Явный список колонок, а не `*`: system_prompt остаётся серверным,
 * его читает только ai-proxy с service_role.
 */
export async function fetchChatCharacters(): Promise<ChatCharacterRow[]> {
  const { data, error } = await supabase
    .from('chat_characters')
    .select(
      'id, world_id, name, tagline, avatar_url, category, description, personality, scenario, first_message, alt_greetings, example_dialogue, spontaneity, mood, unexpected_chance, sort_order, is_active, created_at, updated_at'
    )
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data || []) as ChatCharacterRow[];
}
