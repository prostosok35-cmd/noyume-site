/**
 * Резолв медиа-путей: единая точка, через которую сайт решает, откуда
 * тянуть картинки.
 *
 * Сейчас: пути вида `/media/characters/x.png` раздаются с того же домена
 * (dev — мидлварь vite, prod — папка dist/media на хостинге).
 *
 * Потом (Bunny.net / R2 / любой CDN): достаточно задать
 * `VITE_MEDIA_BASE=https://cdn.твой-домен.tld` в .env при сборке —
 * весь `/media/...` автоматически заменится на базу CDN, БД и код не трогаем.
 *
 * Абсолютные URL (http/https) и данные Supabase Storage проходят как есть.
 */

const MEDIA_BASE = (import.meta.env.VITE_MEDIA_BASE as string | undefined) ?? '';
const LEGACY_PREFIX = '/media/';

export function mediaUrl(path: string | null | undefined): string {
  if (!path) return '';
  // Уже абсолютный (внешний CDN или Supabase Storage) — не трогаем.
  if (/^https?:\/\//i.test(path) || path.startsWith('data:')) return path;
  // Относительный путь из БД вида /media/... → подставляем базу.
  if (MEDIA_BASE && path.startsWith(LEGACY_PREFIX)) {
    return `${MEDIA_BASE.replace(/\/+$/, '')}/${path.slice(LEGACY_PREFIX.length)}`;
  }
  return path;
}
