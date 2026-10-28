import { getDeviceKey } from '@/services/chatStore';

/**
 * Клиент игры-коллекции. Контент (миры/персонажи/образы) приходит сюда же
 * вместе с прогрессом — сервер сам решает, сколько у человека очков и какие
 * образы открыты, поэтому клиенту нечего подделывать.
 *
 * Очки и разблокировки меняет только edge-функция game-api (service_role);
 * таблицы game_players/game_unlocks закрыты от anon.
 */

const API_BASE = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const API_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export interface GameWorld {
  id: string;
  slug: string;
  name: string;
  cover_url: string | null;
}

export interface GameCharacter {
  id: string;
  name: string;
  tagline: string | null;
  avatar_url: string | null;
  world_id: string | null;
  category: 'sfw' | 'adult';
}

export interface GameLook {
  id: string;
  character_id: string;
  title: string;
  art_url: string | null;
  rarity: number;
  price: number;
  quote: string | null;
  sort_order: number;
}

export interface GameBoost {
  level: number;
  costY: number;
  multiplier: number;
  label: string;
}

export interface GameState {
  worlds: GameWorld[];
  characters: GameCharacter[];
  looks: GameLook[];
  points: number;
  boostLevel: number;
  multiplier: number;
  unlocked: string[];
  boosts: GameBoost[];
}

export interface TapResult {
  points: number;
  boostLevel: number;
  multiplier: number;
}

export interface UnlockResult {
  status: 'unlocked' | 'already' | 'short';
  points: number;
  lookId: string | null;
}

export interface BoostResult {
  boostLevel: number;
  multiplier: number;
}

/** Ошибка сервера с сохранённым телом: для `short` там лежат актуальные очки. */
export class GameApiError extends Error {
  status: number;
  payload: Record<string, unknown>;

  constructor(message: string, status: number, payload: Record<string, unknown>) {
    super(message);
    this.name = 'GameApiError';
    this.status = status;
    this.payload = payload;
  }
}

async function call<T>(payload: Record<string, unknown>): Promise<T> {
  if (!API_BASE || !API_KEY) {
    throw new Error('Сервер игры не настроен: нет VITE_SUPABASE_URL/ключа');
  }

  const response = await fetch(`${API_BASE}/functions/v1/game-api`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: API_KEY,
      Authorization: `Bearer ${API_KEY}`,
      'x-device-key': getDeviceKey(),
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message = typeof data.error === 'string' ? data.error : 'Игра недоступна';
    throw new GameApiError(message, response.status, data);
  }
  return data as T;
}

export function loadGameState(): Promise<GameState> {
  return call<GameState>({ action: 'state' });
}

export function tapPoints(count = 1): Promise<TapResult> {
  return call<TapResult>({ action: 'tap', count });
}

export function unlockLook(lookId: string): Promise<UnlockResult> {
  return call<UnlockResult>({ action: 'unlock', lookId });
}

export function buyBoost(level: number): Promise<BoostResult> {
  return call<BoostResult>({ action: 'boost', level });
}
