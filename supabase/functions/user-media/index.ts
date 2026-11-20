import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { r2Delete, r2Put } from "../_shared/r2.ts";

/**
 * Временные файлы Студии (user_files + R2 user-uploads).
 *
 * Раньше загрузка шла через admin-api и требовала ADMIN_PASSWORD, поэтому
 * обычный пользователь после оплаченной генерации получал «Не
 * аутентифицирован». Здесь владелец — x-device-key, как в чате и кошельке;
 * device_key из тела больше не принимается. Файл живёт TTL 7 дней и
 * удаляется cron-функцией user-media-cleanup.
 *
 * POST { action: "upload" | "list" | "delete", ... }:
 *   upload — fileName?, contentType, dataBase64, prompt?, modelLabel?,
 *            chargedY?, ttlDays? → строка user_files без storage_path;
 *   list   — свои неистёкшие файлы;
 *   delete — { fileId } свою строку и объект R2.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-device-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DEVICE_KEY_RE = /^dk_[A-Za-z0-9_-]{8,120}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "video/mp4",
  "audio/mpeg",
  "audio/wav",
]);
const MAX_BYTES = 20 * 1024 * 1024;
/** Дневные потолки: устройство, IP и весь проект — чтобы R2 не стал складом. */
const MAX_FILES_PER_DAY = 40;
const MAX_BYTES_PER_DAY = 300 * 1024 * 1024;
const MAX_FILES_PER_IP_DAY = 100;
const MAX_BYTES_PER_IP_DAY = 600 * 1024 * 1024;
const MAX_FILES_GLOBAL_DAY = 1000;
const MAX_BYTES_GLOBAL_DAY = 5 * 1024 * 1024 * 1024;
const SAFE_COLUMNS =
  "id, kind, mime_type, size_bytes, prompt, model_label, charged_y, created_at, expires_at, gallery_status, gallery_note, gallery_url, gallery_reviewed_at, is_adult";
/** Предел заявок в галерею с одного устройства в сутки — против спама. */
const MAX_GALLERY_REQUESTS_PER_DAY = 5;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

function allowedOrigins(): string[] {
  return (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function hostOf(value: string): string | null {
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return null;
  }
}

const OWN_DOMAIN = "noyume.ru";
const DEV_ORIGINS_ENABLED = Deno.env.get("ALLOW_DEV_ORIGINS") === "1";

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0";
}

function isOwnHost(hostname: string): boolean {
  return hostname === OWN_DOMAIN || hostname.endsWith(`.${OWN_DOMAIN}`);
}

/** Только https-страница своего домена (или ALLOWED_ORIGINS). */
function calledFromSite(req: Request): boolean {
  const source = req.headers.get("origin") ?? req.headers.get("referer") ?? "";
  if (!source) return false;
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return false;
  }
  const hostname = url.hostname.toLowerCase();
  if (isLocalHost(hostname)) return DEV_ORIGINS_ENABLED;
  if (url.protocol !== "https:") return false;
  if (isOwnHost(hostname)) return true;
  const allow = allowedOrigins();
  return allow.some((entry) => {
    const entryHost = hostOf(entry) ?? entry.toLowerCase();
    return entryHost === url.host.toLowerCase();
  });
}

function deviceOf(req: Request): string | null {
  const device = (req.headers.get("x-device-key") ?? "").trim();
  return DEVICE_KEY_RE.test(device) ? device : null;
}

/** IP вызывающего; Supabase/Cloudflare перезаписывают эти заголовки снаружи. */
function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return req.headers.get("x-real-ip")?.trim() || "";
}

function kindOf(contentType: string): "image" | "video" | "audio" {
  if (contentType.startsWith("image/")) return "image";
  if (contentType.startsWith("video/")) return "video";
  return "audio";
}

function extOf(contentType: string): string {
  if (contentType === "image/png") return ".png";
  if (contentType === "image/jpeg") return ".jpg";
  if (contentType === "image/webp") return ".webp";
  if (contentType === "image/gif") return ".gif";
  if (contentType === "video/mp4") return ".mp4";
  if (contentType === "audio/mpeg") return ".mp3";
  if (contentType === "audio/wav") return ".wav";
  return ".bin";
}

function decodeBase64(input: string): Uint8Array {
  const raw = input.includes(",") ? input.split(",")[1] : input;
  const binary = atob(raw);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function asciiAt(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  for (let i = start; i < end && i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

/**
 * Реальный тип по сигнатуре файла. contentType приходит от клиента и легко
 * подделывается: без этой проверки в R2 можно положить HTML/скрипт под
 * именем .png и потом отдать его как картинку.
 */
function sniffMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e
    && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a
    && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 6) {
    const head = asciiAt(bytes, 0, 6);
    if (head === "GIF87a" || head === "GIF89a") return "image/gif";
  }
  if (bytes.length >= 12 && asciiAt(bytes, 0, 4) === "RIFF") {
    const tag = asciiAt(bytes, 8, 12);
    if (tag === "WEBP") return "image/webp";
    if (tag === "WAVE") return "audio/wav";
  }
  if (bytes.length >= 8 && asciiAt(bytes, 4, 8) === "ftyp") return "video/mp4";
  if (bytes.length >= 3 && asciiAt(bytes, 0, 3) === "ID3") return "audio/mpeg";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    return "audio/mpeg";
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (!calledFromSite(req)) {
    return errorResponse("Файлы доступны только со страниц сайта.", 403);
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") return errorResponse("Method not allowed", 405);

  const device = deviceOf(req);
  if (!device) return errorResponse("Нужен заголовок x-device-key.", 400);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "list") {
      const { data, error } = await admin
        .from("user_files")
        .select(SAFE_COLUMNS)
        .eq("device_key", device)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) return errorResponse(error.message, 500);
      return jsonResponse(data ?? []);
    }

    if (action === "delete") {
      const fileId = typeof body.fileId === "string" ? body.fileId : "";
      if (!UUID_RE.test(fileId)) return errorResponse("Некорректный fileId", 400);
      const { data: rec, error: findError } = await admin
        .from("user_files")
        .select("id, storage_path, gallery_path")
        .eq("device_key", device)
        .eq("id", fileId)
        .maybeSingle();
      if (findError) return errorResponse(findError.message, 500);
      if (!rec) return errorResponse("Файл не найден", 404);
      try {
        await r2Delete(rec.storage_path);
      } catch {
        /* объекта может уже не быть — строку всё равно убираем */
      }
      // Если работа уже была одобрена — убираем и её публичную копию.
      if (rec.gallery_path) {
        try {
          await r2Delete(rec.gallery_path);
        } catch {
          /* публичный объект мог быть удалён вручную */
        }
      }
      const { error } = await admin
        .from("user_files")
        .delete()
        .eq("device_key", device)
        .eq("id", fileId);
      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ success: true });
    }

    /**
     * Заявка в публичную галерею. Сама работа остаётся приватной до
     * одобрения админом: в общий список попадает только approved + gallery_url.
     */
    if (action === "gallery-request") {
      const fileId = typeof body.fileId === "string" ? body.fileId : "";
      if (!UUID_RE.test(fileId)) return errorResponse("Некорректный fileId", 400);
      const { data: rec, error: findError } = await admin
        .from("user_files")
        .select("id, kind, prompt, gallery_status, gallery_url, expires_at, deleted_at")
        .eq("device_key", device)
        .eq("id", fileId)
        .maybeSingle();
      if (findError) return errorResponse(findError.message, 500);
      if (!rec || rec.deleted_at) return errorResponse("Файл не найден", 404);
      if (new Date(rec.expires_at).getTime() < Date.now()) {
        return errorResponse("Файл уже истёк — сгенерируй заново", 410);
      }
      if (rec.gallery_status === "approved") {
        return jsonResponse({ status: "approved", url: rec.gallery_url, note: null });
      }
      if (rec.gallery_status === "pending") {
        return jsonResponse({ status: "pending", note: null });
      }
      if (String(rec.prompt ?? "").trim().length < 3) {
        return errorResponse("Слишком короткое описание — модерация не сможет проверить работу", 400);
      }

      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count, error: countError } = await admin
        .from("user_files")
        .select("id", { count: "exact", head: true })
        .eq("device_key", device)
        .gte("gallery_requested_at", since);
      if (countError) return errorResponse(countError.message, 500);
      if ((count ?? 0) >= MAX_GALLERY_REQUESTS_PER_DAY) {
        return errorResponse("Слишком много заявок в галерею за сутки. Попробуй завтра.", 429);
      }

      const { error: updateError } = await admin
        .from("user_files")
        .update({
          gallery_status: "pending",
          gallery_requested_at: new Date().toISOString(),
          gallery_reviewed_at: null,
          gallery_note: null,
        })
        .eq("device_key", device)
        .eq("id", fileId);
      if (updateError) return errorResponse(updateError.message, 500);
      return jsonResponse({ status: "pending", note: null });
    }

    /** Публичный список одобренных работ. 18+ — только по запросу adult=true. */
    if (action === "gallery-list") {
      const adult = body.adult === true;
      let query = admin
        .from("user_files")
        .select("id, kind, prompt, model_label, gallery_url, is_adult, created_at")
        .eq("gallery_status", "approved")
        .is("deleted_at", null)
        .not("gallery_url", "is", null)
        .order("created_at", { ascending: false })
        .limit(60);
      if (!adult) query = query.eq("is_adult", false);
      const { data, error } = await query;
      if (error) return errorResponse(error.message, 500);
      return jsonResponse(
        (data ?? []).map((row) => ({
          id: row.id,
          kind: row.kind,
          url: row.gallery_url,
          prompt: row.prompt,
          modelLabel: row.model_label,
          isAdult: row.is_adult === true,
          createdAt: row.created_at,
        })),
      );
    }

    if (action !== "upload") {
      return errorResponse("Неизвестное действие", 400);
    }

    const contentType = typeof body.contentType === "string" ? body.contentType : "";
    const dataBase64 = typeof body.dataBase64 === "string" ? body.dataBase64 : "";
    if (!contentType || !dataBase64) {
      return errorResponse("Нужны contentType и dataBase64", 400);
    }
    if (!ALLOWED_TYPES.has(contentType)) {
      return errorResponse("Только PNG/JPEG/WebP/GIF/MP4/MP3/WAV", 400);
    }

    let bytes: Uint8Array;
    try {
      bytes = decodeBase64(dataBase64);
    } catch {
      return errorResponse("Некорректный base64", 400);
    }
    if (bytes.byteLength === 0) return errorResponse("Пустой файл", 400);
    if (bytes.byteLength > MAX_BYTES) {
      return errorResponse("Файл больше 20 МБ", 400);
    }
    const actualType = sniffMime(bytes);
    if (!actualType || actualType !== contentType) {
      return errorResponse("Содержимое файла не совпадает с contentType", 400);
    }

    const ip = clientIp(req);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [deviceRes, ipRes, globalRes] = await Promise.all([
      admin
        .from("user_files")
        .select("size_bytes")
        .eq("device_key", device)
        .gte("created_at", since)
        .is("deleted_at", null),
      admin
        .from("user_files")
        .select("size_bytes")
        .eq("ip", ip || "__no_ip__")
        .gte("created_at", since)
        .is("deleted_at", null),
      admin
        .from("user_files")
        .select("size_bytes")
        .gte("created_at", since)
        .is("deleted_at", null),
    ]);
    for (const res of [deviceRes, ipRes, globalRes]) {
      if (res.error) return errorResponse(res.error.message, 500);
    }

    type UsageRow = { size_bytes?: number | string | null };
    const rowsOf = (data: unknown) => (data ?? []) as UsageRow[];
    const bytesOf = (rows: UsageRow[]) =>
      rows.reduce((sum, row) => sum + (Number(row.size_bytes) || 0), 0);

    const deviceRows = rowsOf(deviceRes.data);
    if (
      deviceRows.length >= MAX_FILES_PER_DAY
      || bytesOf(deviceRows) + bytes.byteLength > MAX_BYTES_PER_DAY
    ) {
      return errorResponse("Дневной лимит файлов на устройство исчерпан. Попробуй завтра.", 429);
    }

    if (ip) {
      const ipRows = rowsOf(ipRes.data);
      if (
        ipRows.length >= MAX_FILES_PER_IP_DAY
        || bytesOf(ipRows) + bytes.byteLength > MAX_BYTES_PER_IP_DAY
      ) {
        return errorResponse("Дневной лимит файлов с этого адреса исчерпан. Попробуй завтра.", 429);
      }
    }

    const globalRows = rowsOf(globalRes.data);
    if (
      globalRows.length >= MAX_FILES_GLOBAL_DAY
      || bytesOf(globalRows) + bytes.byteLength > MAX_BYTES_GLOBAL_DAY
    ) {
      return errorResponse("Дневной лимит сервиса исчерпан. Попробуй позже.", 429);
    }

    // TTL задаёт сервер, а не клиент: иначе файл можно оставить навсегда.
    // 7 дней совпадают с cron-очисткой и текстом в интерфейсе.
    const ttl = 7;
    const path = `user-uploads/${device.slice(0, 36)}/${Date.now()}-${
      Math.random().toString(36).slice(2, 8)
    }${extOf(contentType)}`;

    try {
      await r2Put(path, bytes, contentType);
    } catch (e) {
      return errorResponse(e instanceof Error ? e.message : "R2: загрузка не удалась", 500);
    }

    const expiresAt = new Date(Date.now() + ttl * 24 * 60 * 60 * 1000).toISOString();
    const { data: rec, error: recError } = await admin
      .from("user_files")
      .insert({
        device_key: device,
        ip: ip || null,
        kind: kindOf(contentType),
        storage_path: path,
        mime_type: contentType,
        size_bytes: bytes.byteLength,
        prompt: typeof body.prompt === "string" ? body.prompt.slice(0, 500) : "",
        // Метаданные генерации клиент подделать не должен: это временный
        // пользовательский файл, а не квитанция об оплате. Списание уже
        // учтено в ai_request_log/wallet_* в момент генерации.
        // Метаданные нужны только для карточки галереи. Списание всё равно
        // считается на сервере в момент генерации, а не по этим полям.
        model_label: typeof body.modelLabel === "string" ? body.modelLabel.slice(0, 120) : "",
        charged_y: 0,
        is_adult: body.adult === true,
        expires_at: expiresAt,
      })
      .select(SAFE_COLUMNS)
      .single();
    if (recError) {
      // Не оставляем объект-сироту в R2, если строка не записалась.
      await r2Delete(path).catch(() => {});
      return errorResponse(recError.message, 500);
    }
    return jsonResponse(rec);
  } catch (e) {
    console.error("user-media:", e);
    return errorResponse(e instanceof Error ? e.message : "Unexpected error", 500);
  }
});
