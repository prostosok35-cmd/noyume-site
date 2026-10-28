/**
 * Студийные модели — каталог из таблицы ai_models (Supabase).
 * Правится из админки: новые модели включаются без правки кода.
 * Генерация уходит через edge-function ai-proxy (ключ провайдера
 * живёт только в Secrets сервера).
 */

import supabaseClient from '@/utils/supabase';
import { getDeviceKey } from '@/services/chatStore';
import { priceFor, type PlanId } from '@/constants/economy';
import { modelCostFor } from '@/constants/modelCosts';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export type StudioKind = 'chat' | 'image' | 'image-edit' | 'video' | 'tts' | 'music' | 'sfx';

export type HealthStatus = 'unknown' | 'ok' | 'down';

export interface StudioModel {
  id: string;
  kind: StudioKind;
  provider: string;
  api_id: string;
  display_label: string;
  rating: 'sfw' | 'adult';
  tier: 'free' | 'yume' | 'yumePro' | null;
  price_y: number;
  price_unit: 'message' | 'image' | 'edit' | 'voice-200-chars' | 'video-quote' | 'audio-quote' | 'music-gen';
  active: boolean;
  inactive_reason: string | null;
  tags: string[];
  /** Фон-проверка провайдера (ai-health): зелёный/красный статус. */
  health_status: HealthStatus;
  health_checked_at: string | null;
  health_error: string | null;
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

/**
 * Что спишется за одно действие (с учётом тарифа), не ниже себестоимости.
 * `units` — множитель за разрешение/длительность (2K ×1.5, 4K ×3).
 */
export function priceForModel(m: StudioModel, plan: PlanId, units = 1): number {
  const baseY = Math.ceil(m.price_y * units);
  const cost = modelCostFor(m);
  return priceFor(baseY, plan, cost ? cost.usd * units : null);
}

/** Модели чата (kind='chat') — для выпадающего выбора в чате и студии. */
export async function fetchChatModels(): Promise<StudioModel[]> {
  const rows = await fetchStudioModels();
  return rows.filter((m) => m.kind === 'chat' && m.active);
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

/** Ручной запуск фон-проверки (кнопка в админке или тут, из UI). */
export async function runHealthCheck(adminPassword?: string): Promise<Record<string, unknown>> {
  const url = proxyUrl().replace('/ai-proxy', '/ai-health');
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(adminPassword ? { Authorization: `Bearer ${adminPassword}` } : {}),
    },
    body: '{}',
  });
  if (!res.ok) throw new Error(`ai-health вернул ${res.status}`);
  return res.json();
}

function proxyHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    ...(SUPABASE_ANON_KEY ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
    // Суточная квота на прокси считается по паспорту устройства.
    'x-device-key': getDeviceKey(),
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

/** Виды, которые показывает вкладка «Аудио» в студии. */
export const AUDIO_KINDS: StudioKind[] = ['tts', 'music', 'sfx'];

/**
 * Цена quote-моделей (видео/музыка/длинный TTS) известна только провайдеру:
 * спрашиваем её ДО списания, чтобы пользователь видел реальную сумму.
 */
export async function estimateCostY(params: {
  modelKind: StudioKind;
  modelId: string;
  /** Тариф: сервер считает цену с его наценкой (пакетом — дешевле). */
  plan?: PlanId;
  duration?: string | number;
  aspectRatio?: string;
  characters?: number;
}): Promise<number> {
  const out = await proxyPost({
    kind: 'estimate',
    modelKind: params.modelKind,
    modelId: params.modelId,
    ...(params.plan ? { plan: params.plan } : {}),
    ...(params.duration !== undefined ? { duration: params.duration } : {}),
    ...(params.aspectRatio ? { aspectRatio: params.aspectRatio } : {}),
    ...(params.characters !== undefined ? { characters: params.characters } : {}),
  });
  const y = Number(out.y ?? 0);
  if (!Number.isFinite(y) || y <= 0) throw new Error('Провайдер не вернул цену');
  return y;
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

/** Видео: 5 c / 16:9 по умолчанию; цена — отдельной оценкой (quote). */
export async function generateVideoViaProxy(
  model: StudioModel,
  prompt: string,
  opts: { duration?: string; aspectRatio?: string; referenceUrl?: string } = {},
): Promise<string> {
  const out = await proxyPost({ kind: 'video', modelId: model.api_id, prompt, ...opts });
  const url = out.url;
  if (typeof url !== 'string' || !url) throw new Error('Провайдер не вернул видео.');
  return url;
}

/** Музыка и звуковые эффекты: data-URI аудио. */
export async function generateAudioViaProxy(
  model: StudioModel,
  prompt: string,
  duration?: number,
): Promise<string> {
  const out = await proxyPost({
    kind: model.kind,
    modelId: model.api_id,
    prompt,
    ...(duration ? { duration } : {}),
  });
  const audio = out.audio;
  if (typeof audio !== 'string' || !audio) throw new Error('Провайдер не вернул аудио.');
  return audio;
}
