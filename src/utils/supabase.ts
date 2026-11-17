import { createClient } from '@supabase/supabase-js';
import { getDeviceKey } from '@/utils/deviceKey';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  console.warn(
    'Supabase env vars missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env'
  );
}

// The supabase-js client throws on an empty URL, which would crash the whole
// app (catalog falls back to static content). Use a placeholder instead so the
// site still renders without env vars configured.
const FALLBACK_URL = 'https://placeholder.supabase.co';

/**
 * Каждый запрос к Supabase несёт паспорт устройства. Без него RLS не отдаст
 * ни одной строки user_chats: одного фильтра `eq('device_key', ...)` в клиенте
 * недостаточно — прямой запрос к REST API его обходил.
 */
const fetchWithDeviceKey: typeof fetch = (input, init) => {
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined)
  );
  const key = getDeviceKey();
  if (key) headers.set('x-device-key', key);
  return fetch(input, { ...init, headers });
};

export const supabase = createClient(
  supabaseUrl || FALLBACK_URL,
  supabasePublishableKey || 'public-anon-key-placeholder',
  {
    auth: {
      persistSession: false,
    },
    global: {
      fetch: fetchWithDeviceKey,
    },
  }
);

export default supabase;
