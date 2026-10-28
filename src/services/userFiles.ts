/**
 * Временные генерации пользователя (Студия): загрузка в приватный бакет
 * user-uploads через admin-api, запись в user_files с TTL 7 дней.
 *
 * Отличие от постоянного uploadMedia (covers): файл непубличный, живёт
 * 7 дней, потом cron-очистка стирает его из Storage и из БД. Владелец —
 * device_key (тот же паспорт устройства, что у чатов).
 *
 * Чтение и удаление — через админ-API пользователя НЕ используется:
 * удалить/посмотреть можно только своё (device_key проверяется сервером).
 */
import { getDeviceKey } from '@/services/chatStore';
import { FUNCTION_URL, getAdminPassword } from '@/utils/admin';

export interface UserFileRow {
  id: string;
  kind: 'image' | 'video' | 'audio';
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  prompt: string;
  model_label: string;
  charged_y: number;
  created_at: string;
  expires_at: string;
}

async function call(action: string, payload: Record<string, unknown> = {}): Promise<unknown> {
  const pw = getAdminPassword();
  if (!pw) throw new Error('Не аутентифицирован');
  const res = await fetch(FUNCTION_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pw}` },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `status ${res.status}`);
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
  meta: { prompt?: string; modelLabel?: string; chargedY?: number; ttlDays?: number },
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
  return (await call('upload-user-media', {
    fileName: `generation-${Date.now()}`,
    contentType: blob.type,
    dataBase64,
    deviceKey: getDeviceKey(),
    prompt: meta.prompt ?? '',
    modelLabel: meta.modelLabel ?? '',
    chargedY: meta.chargedY ?? 0,
    ttlDays: meta.ttlDays ?? 7,
  })) as UserFileRow;
}

/** Список своих временных файлов (не истёкшие). */
export async function listUserMedia(): Promise<UserFileRow[]> {
  return (await call('list-user-files', { deviceKey: getDeviceKey() })) as UserFileRow[];
}

/** Удалить свою генерацию немедленно (файл + строка). */
export async function deleteUserMedia(fileId: string): Promise<void> {
  await call('delete-user-file', { deviceKey: getDeviceKey(), fileId });
}
