/**
 * Временные генерации пользователя (Студия): загрузка в приватный бакет
 * user-uploads через user-media, запись в user_files с TTL 7 дней.
 *
 * Владелец — device_key (тот же паспорт устройства, что у чатов), он идёт
 * заголовком x-device-key. Админ-пароль больше не нужен: раньше обычный
 * пользователь после оплаченной генерации получал «Не аутентифицирован».
 */
import { getDeviceKey } from '@/services/chatStore';

export interface UserFileRow {
  id: string;
  kind: 'image' | 'video' | 'audio';
  mime_type: string;
  size_bytes: number;
  prompt: string;
  model_label: string;
  charged_y: number;
  created_at: string;
  expires_at: string;
  /** none | pending | approved | rejected — публичная галерея. */
  gallery_status?: GalleryStatusValue;
  gallery_note?: string | null;
  gallery_url?: string | null;
  gallery_reviewed_at?: string | null;
  is_adult?: boolean;
}

export type GalleryStatusValue = 'none' | 'pending' | 'approved' | 'rejected';

export interface GalleryRequestResult {
  status: GalleryStatusValue;
  note?: string | null;
  url?: string | null;
}

export interface PublicGalleryItem {
  id: string;
  kind: 'image' | 'video' | 'audio';
  url: string;
  prompt: string;
  modelLabel: string;
  isAdult: boolean;
  createdAt: string;
}

const USER_MEDIA_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/user-media`;

async function call(action: string, payload: Record<string, unknown> = {}): Promise<unknown> {
  const res = await fetch(USER_MEDIA_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-device-key': getDeviceKey(),
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      (data as { error?: string }).error || `Сервер файлов ответил ${res.status}`;
    throw new Error(message);
  }
  return data;
}

/** Максимальный размер временного файла (совпадает с server-side лимитом). */
export const MAX_USER_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Загрузить временную генерацию. TTL по умолчанию 7 дней.
 * file — Blob сгенерации; после ответа строка user_files создана,
 * файл лежит в приватном бакете user-uploads.
 */
export async function uploadUserMedia(
  blob: Blob,
  meta: { prompt?: string; modelLabel?: string; adult?: boolean },
): Promise<UserFileRow> {
  if (blob.size > MAX_USER_FILE_BYTES) {
    throw new Error('Файл больше 20 МБ');
  }
  const fr = new FileReader();
  const dataBase64 = await new Promise<string>((resolve, reject) => {
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('Не удалось прочитать файл'));
    fr.readAsDataURL(blob);
  });
  return (await call('upload', {
    fileName: `generation-${Date.now()}`,
    contentType: blob.type,
    dataBase64,
    prompt: meta.prompt ?? '',
    modelLabel: meta.modelLabel ?? '',
    adult: meta.adult === true,
    // charged_y/ttlDays ставит сервер: клиент их не присылает.
  })) as UserFileRow;
}

/** Список своих временных файлов (не истёкшие). */
export async function listUserMedia(): Promise<UserFileRow[]> {
  return (await call('list')) as UserFileRow[];
}

/** Удалить свою генерацию немедленно (файл + строка). */
export async function deleteUserMedia(fileId: string): Promise<void> {
  await call('delete', { fileId });
}

/** Отправить генерацию на модерацию в публичную галерею. */
export async function requestGallery(fileId: string): Promise<GalleryRequestResult> {
  const res = (await call('gallery-request', { fileId })) as Partial<GalleryRequestResult>;
  return {
    status: res.status ?? 'pending',
    note: res.note ?? null,
    url: res.url ?? null,
  };
}

/** Одобренные работы сообщества: только после модерации. */
export async function fetchPublicGallery(adult: boolean): Promise<PublicGalleryItem[]> {
  const rows = (await call('gallery-list', { adult })) as Array<{
    id?: string;
    kind?: 'image' | 'video' | 'audio';
    url?: string;
    prompt?: string;
    modelLabel?: string;
    isAdult?: boolean;
    createdAt?: string;
  }>;
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && typeof row.url === 'string' && row.url)
    .map((row) => ({
      id: String(row.id ?? ''),
      kind: row.kind ?? 'image',
      url: String(row.url),
      prompt: row.prompt ?? '',
      modelLabel: row.modelLabel ?? '',
      isAdult: row.isAdult === true,
      createdAt: row.createdAt ?? new Date().toISOString(),
    }));
}
