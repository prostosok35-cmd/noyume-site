import supabase from '@/utils/supabase';

const ADMIN_PASSWORD_KEY = 'noyume_admin_password';

export function getAdminPassword(): string | null {
  return sessionStorage.getItem(ADMIN_PASSWORD_KEY);
}

export function setAdminPassword(password: string): void {
  sessionStorage.setItem(ADMIN_PASSWORD_KEY, password);
}

export function clearAdminPassword(): void {
  sessionStorage.removeItem(ADMIN_PASSWORD_KEY);
}

const FUNCTION_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-api`;

async function adminCall(action: string, payload: Record<string, unknown> = {}): Promise<unknown> {
  const password = getAdminPassword();
  if (!password) throw new Error('Not authenticated');

  const response = await fetch(FUNCTION_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${password}`,
    },
    body: JSON.stringify({ action, ...payload }),
  });

  if (response.status === 401) {
    clearAdminPassword();
    throw new Error('Invalid admin password');
  }

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Request failed');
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
  name: string;
  tagline: string | null;
  avatar_url: string | null;
  category: 'sfw' | 'adult';
  description: string | null;
  system_prompt: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AiModelRow {
  id: string;
  kind: 'chat' | 'image' | 'image-edit' | 'video' | 'tts';
  provider: string;
  api_id: string;
  display_label: string;
  rating: 'sfw' | 'adult';
  tier: 'free' | 'yume' | 'yumePro' | null;
  price_y: number;
  price_unit: 'message' | 'image' | 'edit' | 'voice-200-chars' | 'video-quote';
  active: boolean;
  inactive_reason: string | null;
  tags: string[];
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ProductPreviewLink {
  product_id: string;
  image_id: string;
  sort_order: number;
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

/** Публичный ростер чат-персонажей (запрет на неактивные — через RLS). */
export async function fetchChatCharacters(): Promise<ChatCharacterRow[]> {
  const { data, error } = await supabase
    .from('chat_characters')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data || []) as ChatCharacterRow[];
}
