/**
 * Серверное хранение чатов (Supabase, таблица user_chats).
 *
 * Зачем: localStorage ненадёжен — чистится «клинером», теряется при
 * смене браузера, забивает память устройства. Теперь каждый диалог
 * синхронизируется на сервер: одна строка = один диалог (меты + JSONB
 * сообщений).
 *
 * Доступ: device_key — случайный секрет, хранящийся в localStorage
 * (один раз генерируется). Это «паспорт» устройства: строки чужого
 * ключа не читаются и не пишутся. Когда на сайте появится настоящий
 * вход (Freebuff-auth), device_key заменяется на user.id — миграция
 * сводится к одному столбцу.
 *
 * Стратегия записи: debounce 500 мс — не гоняем сеть после каждого
 * символа/сообщения; правила localStorage остаются как быстрый кэш
 * для мгновенного рендера до ответа сервера.
 */
import supabase from '@/utils/supabase';
import { getDeviceKey } from '@/utils/deviceKey';

// Сервисы исторически импортируют паспорт устройства отсюда.
export { getDeviceKey };

const API_BASE = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const API_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

/** Сервер включён, если есть конфиг Supabase. */
export function isServerStoreReady(): boolean {
  return Boolean(API_BASE && API_KEY);
}

interface ChatRow {
  conv_key: string;
  title: string | null;
  last_message: string | null;
  messages: Array<{ role: 'user' | 'assistant'; content: string; at: string }>;
  model_id: string | null;
  draft: string | null;
  message_count: number;
  updated_at: string;
  /** Сжатая память старой части диалога. */
  summary?: string | null;
  /** id последней реплики, вошедшей в summary. */
  summary_up_to?: string | null;
}

/** Свои заголовки + время последнего сообщения по всем серверным чатам. */
export async function listServerConversations(): Promise<
  Array<{ key: string } & ChatRow>
> {
  if (!isServerStoreReady()) return [];
  const { data, error } = await supabase
    .from('user_chats')
    .select('conv_key, title, last_message, messages, model_id, draft, message_count, updated_at')
    .eq('device_key', getDeviceKey())
    .order('updated_at', { ascending: false });
  if (error) {
    console.warn('[chatStore] list error:', error.message);
    return [];
  }
  return (data ?? []).map((r) => ({ key: r.conv_key, ...(r as ChatRow) }));
}

/** Полный чат с сервера (или null, если его там нет). */
export async function getServerConversation(
  convKey: string,
): Promise<ChatRow | null> {
  if (!isServerStoreReady()) return null;
  const { data, error } = await supabase
    .from('user_chats')
    .select('conv_key, title, last_message, messages, model_id, draft, message_count, updated_at, summary, summary_up_to')
    .eq('device_key', getDeviceKey())
    .eq('conv_key', convKey)
    .maybeSingle();
  if (error) {
    console.warn('[chatStore] get error:', error.message);
    return null;
  }
  return (data as ChatRow) ?? null;
}

/**
 * Upsert чата на сервер. Вызывается debounce-обёрткой, чтобы не дёргать
 * сеть после каждого сообщения (см. pushConversation).
 */
async function upsertConversation(
  convKey: string,
  payload: {
    title?: string;
    lastMessage?: string;
    messages: ChatRow['messages'];
    modelId?: string;
    draft?: string;
    /** Сжатая память; undefined — не трогать сохранённую на сервере. */
    summary?: string;
    summaryUpTo?: string;
  },
): Promise<boolean> {
  if (!isServerStoreReady()) return false;
  const lastUser = [...payload.messages].reverse().find((m) => m.role === 'user');
  const row: Record<string, unknown> = {
    device_key: getDeviceKey(),
    conv_key: convKey,
    title: payload.title ?? '',
    last_message: lastUser?.content.slice(0, 200) ?? '',
    messages: payload.messages,
    model_id: payload.modelId ?? '',
    draft: payload.draft ?? '',
    message_count: payload.messages.length,
    updated_at: new Date().toISOString(),
  };
  // Сохранение черновика/переименование не должно стирать память пустотой.
  if (payload.summary !== undefined) row.summary = payload.summary;
  if (payload.summaryUpTo !== undefined) row.summary_up_to = payload.summaryUpTo;
  const { error } = await supabase.from('user_chats').upsert(row, {
    onConflict: 'device_key,conv_key',
  });
  if (error) {
    console.warn('[chatStore] upsert error:', error.message);
    return false;
  }
  return true;
}

/** Debounce-карта: convKey → таймер. */
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Последний payload на ключ — отправляется, когда таймер сработал. */
const pendingPayloads = new Map<string, Parameters<typeof upsertConversation>[1]>();

/** Отдельная очередь для немедленных \"критичных\" записей (удаление, переименование). */
const immediate = new Set<string>();

/**
 * Отложенный upsert чата: 500 мс после последнего изменения. Кэш
 * localStorage уже сохранён — сервер обновляется «в фоне» без блокировки UI.
 */
export function pushConversation(
  convKey: string,
  payload: Parameters<typeof upsertConversation>[1],
): void {
  if (immediate.has(convKey)) {
    // Немедленная отправка отменяет отложенную.
    immediate.delete(convKey);
    const t = pendingTimers.get(convKey);
    if (t) clearTimeout(t);
    pendingTimers.delete(convKey);
    void upsertConversation(convKey, payload);
    return;
  }
  pendingPayloads.set(convKey, payload);
  const prev = pendingTimers.get(convKey);
  if (prev) clearTimeout(prev);
  pendingTimers.set(
    convKey,
    setTimeout(() => {
      pendingTimers.delete(convKey);
      const p = pendingPayloads.get(convKey);
      pendingPayloads.delete(convKey);
      if (p) void upsertConversation(convKey, p);
    }, 500),
  );
}

/** Немедленный upsert (удаление, переименование, beforeunload). */
export function flushConversation(
  convKey: string,
  payload: Parameters<typeof upsertConversation>[1],
): void {
  immediate.add(convKey);
  pushConversation(convKey, payload);
}

/** Удалить чат на сервере (и не оживлять его дебаунсом). */
export async function deleteServerConversation(convKey: string): Promise<void> {
  const t = pendingTimers.get(convKey);
  if (t) clearTimeout(t);
  pendingTimers.delete(convKey);
  pendingPayloads.delete(convKey);
  if (!isServerStoreReady()) return;
  await supabase
    .from('user_chats')
    .delete()
    .eq('device_key', getDeviceKey())
    .eq('conv_key', convKey);
}
