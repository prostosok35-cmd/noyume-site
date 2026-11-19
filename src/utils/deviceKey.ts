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

/** Тот же формат проверяет сервер: dk_<uuid>_<base36>. */
const DEVICE_KEY_RE = /^dk_[A-Za-z0-9_-]{8,120}$/;

/** Один ключ на сессию, если localStorage недоступен (приватный режим). */
let volatileKey = '';

/** Новый паспорт: uuid + время в base36, чтобы ключи не повторялись. */
function newDeviceKey(): string {
  return `dk_${crypto.randomUUID()}_${Date.now().toString(36)}`;
}

/** Ключ этого устройства. Создаёт его при первом обращении. */
export function getDeviceKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    let k = window.localStorage.getItem(DEVICE_KEY_STORAGE);
    // Старый/битый ключ (например, «undefined») не должен уходить на сервер:
    // он либо отклонится, либо станет общим кошельком. Меняем на новый.
    if (!k || !DEVICE_KEY_RE.test(k)) {
      k = newDeviceKey();
      window.localStorage.setItem(DEVICE_KEY_STORAGE, k);
    }
    return k;
  } catch {
    // Приватный режим без localStorage: живём с одним ключом на сессию.
    if (!volatileKey || !DEVICE_KEY_RE.test(volatileKey)) volatileKey = newDeviceKey();
    return volatileKey;
  }
}
