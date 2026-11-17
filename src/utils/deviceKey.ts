/**
 * «Паспорт устройства»: случайный секрет, который создаётся один раз и
 * хранится в localStorage. По нему сервер отличает одного гостя от другого,
 * пока на сайте нет полноценных аккаунтов.
 *
 * Ключ уходит в заголовке `x-device-key` вместе с запросами к Supabase:
 * RLS-политика user_chats сверяет его со столбцом device_key и не отдаёт
 * чужие строки, даже если запросить таблицу напрямую.
 */

const DEVICE_KEY_STORAGE = 'noyume:device-key';

/** Один ключ на сессию, если localStorage недоступен (приватный режим). */
let volatileKey = '';

/** Ключ этого устройства. Создаёт его при первом обращении. */
export function getDeviceKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    let k = window.localStorage.getItem(DEVICE_KEY_STORAGE);
    if (!k) {
      k = `dk_${crypto.randomUUID()}_${Date.now().toString(36)}`;
      window.localStorage.setItem(DEVICE_KEY_STORAGE, k);
    }
    return k;
  } catch {
    // Приватный режим без localStorage: живём с одним ключом на сессию.
    if (!volatileKey) volatileKey = `dk_${crypto.randomUUID()}_${Date.now().toString(36)}`;
    return volatileKey;
  }
}
