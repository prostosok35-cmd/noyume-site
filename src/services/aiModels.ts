/**
 * Студийные модели — каталог из таблицы ai_models (Supabase).
 * Правится из админки: новые модели включаются без правки кода.
 * Генерация уходит через edge-function ai-proxy (ключ провайдера
 * живёт только в Secrets сервера).
 */

import supabaseClient from '@/utils/supabase';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export type StudioKind = 'chat' | 'image' | 'image-edit' | 'video' | 'tts';

export interface StudioModel {
  id: string;
  kind: StudioKind;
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
}

/** Что видно пользователю: активные модели; 18+ — только при режиме 18+. */
export function visibleStudioModels(
  rows: StudioModel[],
  kind: StudioKind,
  adult: boolean,
): StudioModel[] {
  return rows.filter(
    (m) => m.kind === kind && m.active && (m.rating === 'sfw' || adult),
  );
}

export function studioModelLabel(m: StudioModel): string {
  return m.display_label || m.api_id;
}

export async function fetchStudioModels(): Promise<StudioModel[]> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Supabase не подключён — нужен .env с VITE_SUPABASE_URL.');
  }
  const { data, error } = await supabaseClient
    .from('ai_models')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudioModel[];
}

function proxyHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    ...(SUPABASE_ANON_KEY ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
  };
}

function proxyUrl(): string {
  if (!SUPABASE_URL) throw new Error('Supabase не подключён.');
  return `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/ai-proxy`;
}

async function proxyPost(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(proxyUrl(), { method: 'POST', headers: proxyHeaders(), body: JSON.stringify(payload) });
  } catch {
    throw new Error('Прокси недоступен: сеть или CORS.');
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) throw new Error(body?.error ? String(body.error) : `Прокси вернул ${res.status}`);
  return body ?? {};
}

/** Картинка: {url} (или data-URI, если провайдер вернул b64). */
export async function generateImageViaProxy(
  model: StudioModel,
  prompt: string,
  size: string,
): Promise<string> {
  const out = await proxyPost({ kind: 'image', modelId: model.api_id, prompt, size });
  const url = out.url;
  if (typeof url !== 'string' || !url) throw new Error('Провайдер не вернул картинку.');
  return url;
}

/** TTS: data-URI аудио. */
export async function generateSpeechViaProxy(
  model: StudioModel,
  input: string,
  voice: string,
): Promise<string> {
  const out = await proxyPost({ kind: 'tts', modelId: model.api_id, input, voice });
  const audio = out.audio;
  if (typeof audio !== 'string' || !audio) throw new Error('Провайдер не вернул аудио.');
  return audio;
}

/** Видео: сейчас честно 503 от прокси, пока провайдер не подтвердил endpoint. */
export async function generateVideoViaProxy(
  model: StudioModel,
  prompt: string,
): Promise<string> {
  const out = await proxyPost({ kind: 'video', modelId: model.api_id, prompt });
  const url = out.url;
  if (typeof url !== 'string' || !url) throw new Error('Провайдер не вернул видео.');
  return url;
}
