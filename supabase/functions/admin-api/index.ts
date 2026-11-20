import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { r2Delete, r2PublicUrl, r2Put, r2SignedUrl } from "../_shared/r2.ts";

// ACAO выдаёт только withCors() и только для разрешённого Origin.
// Статическая звёздочка позволяла любой странице читать ответы админки
// с украденным паролем.
const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface AdminRequest {
  action: string;
  table?: string;
  record?: Record<string, unknown>;
  filter?: Record<string, unknown>;
  id?: string;
  records?: Array<Record<string, unknown>>;
  /** Для action === "ai-usage": день YYYY-MM-DD (по умолчанию сегодня UTC). */
  day?: string;
  /** Для action === "upload-media": имя файла и base64-тело. */
  fileName?: string;
  contentType?: string;
  dataBase64?: string;
}

const TABLES = [
  "chat_characters",
  "game_looks",
  "ai_models",
  "ai_settings", // single-row: тумблер auto_check правится из AI Models
  "worlds",
  "characters",
  "images",
  "products",
  "product_images",
  "product_includes",
  "product_previews",
];

/** Разрешённые к изменению колонки ai_settings (больше опасности нет). */
const AI_SETTINGS_COLUMNS = new Set(["auto_check", "system_prompt", "allowed_models"]);

/** Разрешённые форматы обложек и лимит (2 МБ достаточно для cover/avatars). */
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Расширение публичной копии галереи по MIME пользовательского файла. */
function galleryExt(mime: string): string {
  if (mime === "image/png") return ".png";
  if (mime === "image/jpeg") return ".jpg";
  if (mime === "image/webp") return ".webp";
  if (mime === "image/gif") return ".gif";
  if (mime === "video/mp4") return ".mp4";
  if (mime === "audio/mpeg") return ".mp3";
  if (mime === "audio/wav") return ".wav";
  return ".bin";
}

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

/**
 * Не даёт чужой странице дёргать админку через браузер.
 * Публичный сайт — только https и только свой домен или ALLOWED_ORIGINS.
 * Localhost разрешён, только если явно включён ALLOW_DEV_ORIGINS=1.
 */
function originAllowed(req: Request): boolean {
  const source = req.headers.get("origin") ?? req.headers.get("referer") ?? "";
  if (!source) return true; // curl/скрипт без Origin: пароль всё равно нужен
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

/** CORS-ответ только для разрешённого Origin; без него браузер ответ не прочитает. */
function withCors(res: Response, req: Request): Response {
  const origin = req.headers.get("origin");
  const headers = new Headers(res.headers);
  if (origin && originAllowed(req)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.append("Vary", "Origin");
  } else {
    headers.delete("Access-Control-Allow-Origin");
  }
  return new Response(res.body, { status: res.status, headers });
}

/** IP вызывающего; Supabase/Cloudflare перезаписывают эти заголовки снаружи. */
function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return req.headers.get("x-real-ip")?.trim() || "";
}

/** 401 или 429 после неверного пароля — в зависимости от счётчика IP. */
function authFailureResponse(data: unknown): Response {
  const row = (Array.isArray(data) ? data[0] : data) as
    | { allowed?: boolean; retryAfter?: number; attemptsLeft?: number }
    | null;
  if (row?.allowed === false) {
    return jsonResponse(
      {
        error: "Слишком много неверных попыток. Попробуй позже.",
        code: "admin_locked",
        retryAfter: Number(row.retryAfter) || 0,
      },
      429,
    );
  }
  return jsonResponse({ error: "Unauthorized", code: "admin_unauthorized" }, 401);
}

async function handleAdminRequest(req: Request): Promise<Response> {
  if (!originAllowed(req)) {
    return errorResponse("Origin not allowed", 403);
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const adminPassword = Deno.env.get("ADMIN_PASSWORD");
    if (!adminPassword) {
      return errorResponse("Admin password not configured", 500);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    // Сначала блокировка IP, потом сравнение пароля: иначе перебор не ограничен.
    const ip = clientIp(req);
    const guard = await admin.rpc("admin_auth_check", { p_ip: ip });
    if (guard.error) {
      console.error("admin_auth_check:", guard.error.message);
      return errorResponse(
        "Защита админки недоступна: примените миграцию 20261114160000_admin_login_guard.sql.",
        503,
      );
    }
    const guardRow = (Array.isArray(guard.data) ? guard.data[0] : guard.data) as
      | { allowed?: boolean; retryAfter?: number }
      | null;
    if (guardRow?.allowed === false) {
      return jsonResponse(
        {
          error: "Слишком много неверных попыток. Попробуй позже.",
          code: "admin_locked",
          retryAfter: Number(guardRow.retryAfter) || 0,
        },
        429,
      );
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      const fail = await admin.rpc("admin_auth_fail", { p_ip: ip });
      return authFailureResponse(fail.error ? null : fail.data);
    }
    const token = authHeader.replace("Bearer ", "");
    if (token !== adminPassword) {
      const fail = await admin.rpc("admin_auth_fail", { p_ip: ip });
      if (fail.error) console.error("admin_auth_fail:", fail.error.message);
      return authFailureResponse(fail.error ? null : fail.data);
    }

    // Верный пароль снимает накопленные неудачи с этого IP.
    const ok = await admin.rpc("admin_auth_success", { p_ip: ip });
    if (ok.error) console.error("admin_auth_success:", ok.error.message);

    const body: AdminRequest = await req.json();
    const { action } = body;

    if (action === "list") {
      const { table, filter } = body;
      if (!table || !TABLES.includes(table)) {
        return errorResponse("Invalid table", 400);
      }
      // ai_settings — single-row без sort_order, сортировать нечем.
      let query = admin.from(table).select("*");
      if (table !== "ai_settings") {
        query = query.order("sort_order", { ascending: true });
      }
      if (filter) {
        for (const [key, value] of Object.entries(filter)) {
          query = query.eq(key, value);
        }
      }
      const { data, error } = await query;
      if (error) return errorResponse(error.message, 500);
      return jsonResponse(data);
    }

    if (action === "get") {
      const { table, id } = body;
      if (!table || !TABLES.includes(table)) {
        return errorResponse("Invalid table", 400);
      }
      if (!id) return errorResponse("Missing id", 400);
      const { data, error } = await admin.from(table).select("*").eq("id", id).maybeSingle();
      if (error) return errorResponse(error.message, 500);
      return jsonResponse(data);
    }

    if (action === "create") {
      const { table, record } = body;
      if (!table || !TABLES.includes(table)) {
        return errorResponse("Invalid table", 400);
      }
      if (!record) return errorResponse("Missing record", 400);
      const { data, error } = await admin.from(table).insert(record).select("*").single();
      if (error) return errorResponse(error.message, 500);
      return jsonResponse(data);
    }

    if (action === "update") {
      const { table, id, record } = body;
      if (!table || !TABLES.includes(table)) {
        return errorResponse("Invalid table", 400);
      }
      if (!id) return errorResponse("Missing id", 400);
      if (!record) return errorResponse("Missing record", 400);
      // ai_settings — единственная строка (id = true); остальное — uuid с
      // собственными id, фильтрация по id уже достаточна.
      if (table === "ai_settings") {
        const cleaned: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(record)) {
          if (AI_SETTINGS_COLUMNS.has(k)) cleaned[k] = v;
        }
        if (Object.keys(cleaned).length === 0) return errorResponse("No updatable columns", 400);
        const { data, error } = await admin
          .from(table)
          .update(cleaned)
          .eq("id", true)
          .select("*")
          .single();
        if (error) return errorResponse(error.message, 500);
        return jsonResponse(data);
      }
      const { data, error } = await admin
        .from(table)
        .update(record)
        .eq("id", id)
        .select("*")
        .single();
      if (error) return errorResponse(error.message, 500);
      return jsonResponse(data);
    }

    if (action === "delete") {
      const { table, id } = body;
      if (!table || !TABLES.includes(table)) {
        return errorResponse("Invalid table", 400);
      }
      if (!id) return errorResponse("Missing id", 400);
      const { error } = await admin.from(table).delete().eq("id", id);
      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ success: true });
    }

    /** Загрузка обложки/аватара в Storage-бакет covers. Файл кладёт
     * service_role; путь = `${table}/${timestamp}-${random}${ext}`;
     * бакет публичный — клиент после аплоада получает stable URL.
     */
    /** Временная генерация пользователя: в приватный бакет user-uploads
     * и запись в user_files с TTL (по умолчанию 7 дней). Файл стирается
     * cron-очисткой, а не остаётся в каталоге навсегда. */
    if (action === "upload-user-media") {
      const { fileName, contentType, dataBase64, deviceKey, prompt, modelLabel, chargedY, ttlDays } = body;
      if (!fileName || !contentType || !dataBase64) {
        return errorResponse("Missing fileName, contentType or dataBase64", 400);
      }
      if (!deviceKey || typeof deviceKey !== "string" || deviceKey.length > 200) {
        return errorResponse("Missing or invalid deviceKey", 400);
      }
      if (!ALLOWED_IMAGE_TYPES.has(contentType)
        && contentType !== "video/mp4"
        && contentType !== "audio/mpeg"
        && contentType !== "audio/wav") {
        return errorResponse("Только PNG/JPEG/WebP/GIF/MP4/MP3/WAV", 400);
      }
      const raw = dataBase64.includes(",") ? dataBase64.split(",")[1] : dataBase64;
      const binary = atob(raw);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      if (bytes.byteLength === 0) return errorResponse("Empty file", 400);
      /** Лимит временных файлов: 20 МБ (большие видео резки резать на провайдере). */
      if (bytes.byteLength > 20 * 1024 * 1024) {
        return errorResponse("Файл больше 20 МБ", 400);
      }
      const ext = contentType === "image/png" ? ".png"
        : contentType === "image/jpeg" ? ".jpg"
        : contentType === "image/webp" ? ".webp"
        : contentType === "video/mp4" ? ".mp4"
        : contentType === "audio/mpeg" ? ".mp3"
        : contentType === "audio/wav" ? ".wav" : ".bin";
      const ttl = Number.isFinite(Number(ttlDays)) && Number(ttlDays) > 0 && Number(ttlDays) <= 90
        ? Number(ttlDays)
        : 7;
      const path = `user-uploads/${deviceKey.slice(0, 36)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
      try {
        await r2Put(path, bytes, contentType);
      } catch (e) {
        return errorResponse(e instanceof Error ? e.message : "R2: загрузка не удалась", 500);
      }
      const expiresAt = new Date(Date.now() + ttl * 24 * 60 * 60 * 1000).toISOString();
      const { data: rec, error: recErr } = await admin.from("user_files").insert({
        device_key: deviceKey,
        kind:
          contentType.startsWith("image/") ? "image"
          : contentType.startsWith("video/") ? "video"
          : "audio",
        storage_path: path,
        mime_type: contentType,
        size_bytes: bytes.byteLength,
        prompt: typeof prompt === "string" ? prompt.slice(0, 500) : "",
        model_label: typeof modelLabel === "string" ? modelLabel.slice(0, 120) : "",
        charged_y: Number.isFinite(Number(chargedY)) ? Math.floor(Number(chargedY)) : 0,
        expires_at: expiresAt,
      }).select("*").single();
      if (recErr) return errorResponse(recErr.message, 500);
      return jsonResponse(rec);
    }

    if (action === "upload-media") {
      const { fileName, contentType, dataBase64 } = body;
      if (!fileName || !contentType || !dataBase64) {
        return errorResponse("Missing fileName, contentType or dataBase64", 400);
      }
      if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
        return errorResponse("Только PNG, JPEG, WebP или GIF", 400);
      }
      // dataBase64 — "data:image/png;base64,...." или чистый base64.
      const raw = dataBase64.includes(",") ? dataBase64.split(",")[1] : dataBase64;
      const binary = atob(raw);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      if (bytes.byteLength === 0) return errorResponse("Empty file", 400);
      if (bytes.byteLength > MAX_IMAGE_BYTES) {
        return errorResponse("Файл больше 2 МБ — сожми картинку", 400);
      }
      const ext = contentType === "image/png" ? ".png"
        : contentType === "image/jpeg" ? ".jpg"
        : contentType === "image/webp" ? ".webp" : ".gif";
      const path = `covers/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
      try {
        await r2Put(path, bytes, contentType);
      } catch (e) {
        return errorResponse(e instanceof Error ? e.message : "R2: загрузка не удалась", 500);
      }
      return jsonResponse({ url: r2PublicUrl(path) });
    }

    if (action === "replace_links") {
      const { table, filter, records } = body;
      if (!table || !TABLES.includes(table)) {
        return errorResponse("Invalid table", 400);
      }
      if (!filter || Object.keys(filter).length === 0) {
        return errorResponse("Missing filter for replace_links", 400);
      }
      const { error: delError } = await admin.from(table).delete().match(filter);
      if (delError) return errorResponse(delError.message, 500);
      if (records && records.length > 0) {
        const { data, error: insError } = await admin
          .from(table)
          .insert(records)
          .select("*");
        if (insError) return errorResponse(insError.message, 500);
        return jsonResponse(data);
      }
      return jsonResponse([]);
    }

    /** Список временных файлов владельца device_key (с подписи не выдаём —
     * чтение через user-media edge-функцию). */
    if (action === "list-user-files") {
      const { deviceKey } = body;
      if (!deviceKey || typeof deviceKey !== "string" || deviceKey.length > 200) {
        return errorResponse("Missing or invalid deviceKey", 400);
      }
      const { data, error } = await admin
        .from("user_files")
        .select("id, kind, storage_path, mime_type, size_bytes, prompt, model_label, charged_y, created_at, expires_at")
        .eq("device_key", deviceKey)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
      if (error) return errorResponse(error.message, 500);
      return jsonResponse(data);
    }

    /**
     * Очередь модерации публичной галереи. Приватные файлы показываются
     * админу по подписанной ссылке; в публичный бакет ничего не попадает до
     * одобрения.
     */
    if (action === "gallery-list") {
      const status = typeof body.status === "string" ? body.status : "pending";
      if (!["pending", "approved", "rejected"].includes(status)) {
        return errorResponse("Invalid gallery status", 400);
      }
      const { data, error } = await admin
        .from("user_files")
        .select("id, kind, mime_type, size_bytes, prompt, model_label, is_adult, gallery_status, gallery_note, gallery_url, storage_path, gallery_requested_at, gallery_reviewed_at, created_at")
        .eq("gallery_status", status)
        .is("deleted_at", null)
        .order("gallery_requested_at", { ascending: false })
        .limit(100);
      if (error) return errorResponse(error.message, 500);

      const rows = await Promise.all(
        (data ?? []).map(async (row) => {
          let previewUrl: string | null = null;
          if (status === "pending" || status === "rejected") {
            try {
              previewUrl = await r2SignedUrl(row.storage_path, 3600);
            } catch {
              previewUrl = null;
            }
          }
          const { storage_path: _storagePath, ...safe } = row;
          return { ...safe, previewUrl, url: row.gallery_url ?? null };
        }),
      );
      return jsonResponse(rows);
    }

    /**
     * Одобрить или отклонить работу. Одобрение копирует файл из приватного
     * бакета в публичный и только тогда выставляет gallery_url; отклонение
     * удаляет публичную копию, если работа была одобрена раньше.
     */
    if (action === "gallery-review") {
      const fileId = typeof body.fileId === "string" ? body.fileId : "";
      const decision = typeof body.decision === "string" ? body.decision : "";
      if (!fileId || !["approve", "reject"].includes(decision)) {
        return errorResponse("Need fileId and decision approve|reject", 400);
      }
      const { data: rec, error: findError } = await admin
        .from("user_files")
        .select("id, storage_path, gallery_path, mime_type, gallery_status")
        .eq("id", fileId)
        .maybeSingle();
      if (findError) return errorResponse(findError.message, 500);
      if (!rec) return errorResponse("File not found", 404);

      if (decision === "reject") {
        if (rec.gallery_path) {
          try {
            await r2Delete(rec.gallery_path);
          } catch {
            /* публичной копии могло уже не быть */
          }
        }
        const { error } = await admin
          .from("user_files")
          .update({
            gallery_status: "rejected",
            gallery_url: null,
            gallery_path: null,
            gallery_reviewed_at: new Date().toISOString(),
            gallery_note: typeof body.note === "string" ? body.note.slice(0, 300) : null,
            // Отклонённая работа снова живёт по обычному TTL, а не вечно.
            expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          })
          .eq("id", fileId);
        if (error) return errorResponse(error.message, 500);
        return jsonResponse({ ok: true, status: "rejected" });
      }

      if (rec.gallery_status === "approved") {
        return jsonResponse({ ok: true, status: "approved" });
      }

      const signed = await r2SignedUrl(rec.storage_path, 600);
      const file = await fetch(signed);
      if (!file.ok) {
        return errorResponse(`Не удалось прочитать файл для галереи (${file.status})`, 502);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const key = `gallery/${rec.id}${galleryExt(rec.mime_type)}`;
      try {
        await r2Put(key, bytes, rec.mime_type);
      } catch (e) {
        return errorResponse(e instanceof Error ? e.message : "R2: публикация не удалась", 500);
      }
      let publicUrl: string;
      try {
        publicUrl = r2PublicUrl(key);
      } catch (e) {
        return errorResponse(e instanceof Error ? e.message : "R2_PUBLIC_URL не задан", 500);
      }

      const { error } = await admin
        .from("user_files")
        .update({
          gallery_status: "approved",
          gallery_url: publicUrl,
          gallery_path: key,
          gallery_reviewed_at: new Date().toISOString(),
          gallery_note: null,
          // Одобренная работа живёт в галерее, а не 7 дней.
          expires_at: "2100-01-01T00:00:00Z",
        })
        .eq("id", fileId);
      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ ok: true, status: "approved", url: publicUrl });
    }

    /** Удалить временную генерацию владельца немедленно (как "пользователь удалил"). */
    if (action === "delete-user-file") {
      const { deviceKey, fileId } = body;
      if (!deviceKey || !fileId) return errorResponse("Missing deviceKey or fileId", 400);
      const { data: rec } = await admin
        .from("user_files")
        .select("id, storage_path, gallery_path")
        .eq("device_key", deviceKey)
        .eq("id", fileId)
        .maybeSingle();
      if (!rec) return errorResponse("File not found for this owner", 404);
      // storage_path хранится полным ключом объекта в бакете (user-uploads/...).
      try {
        await r2Delete(rec.storage_path);
      } catch {
        /* объекта может уже не быть — строку всё равно убираем */
      }
      if (rec.gallery_path) {
        try {
          await r2Delete(rec.gallery_path);
        } catch {
          /* публичной копии могло уже не быть */
        }
      }
      await admin.from("user_files").delete().eq("device_key", deviceKey).eq("id", fileId);
      return jsonResponse({ success: true });
    }

    /**
     * Расход AI за сутки: срез по моделям, устройствам и видам генерации +
     * итоги за последние 7 дней. Таблицу ai_usage пишет edge-функция
     * ai-proxy, читать её анонимно нельзя (revoke у anon/authenticated),
     * поэтому агрегируем здесь под ADMIN_PASSWORD.
     */
    if (action === "ai-usage") {
      const wanted = typeof body.day === "string" ? body.day : "";
      const day = /^\d{4}-\d{2}-\d{2}$/.test(wanted)
        ? wanted
        : new Date().toISOString().slice(0, 10);
      const since = new Date(new Date(`${day}T00:00:00Z`).getTime() - 6 * 86400000)
        .toISOString()
        .slice(0, 10);

      const [dayRes, weekRes, spendRes] = await Promise.all([
        admin
          .from("ai_usage")
          .select("device_key, ip, kind, model, requests, updated_at")
          .eq("day", day),
        admin
          .from("ai_usage")
          .select("day, requests")
          .gte("day", since)
          .lte("day", day),
        // Фактическая себестоимость: ai_usage считает только вызовы, а деньги
        // лежат в ai_request_log. Суммы считает SQL, иначе PostgREST обрезал
        // бы выборку и расход занижался бы.
        admin.rpc("ai_spend_stats", { p_day: day, p_since: since }),
      ]);
      if (dayRes.error) return errorResponse(dayRes.error.message, 500);
      if (weekRes.error) return errorResponse(weekRes.error.message, 500);
      if (spendRes.error) console.error("ai_spend_stats:", spendRes.error.message);

      interface UsageRow {
        device_key: string;
        ip: string;
        kind: string;
        model: string | null;
        requests: number;
        updated_at: string;
      }
      const rows = (dayRes.data ?? []) as UsageRow[];

      const byModel = new Map<string, { kind: string; model: string; requests: number; devices: number }>();
      const byKind = new Map<string, { kind: string; model: string; requests: number }>();
      const byDevice = new Map<
        string,
        { device_key: string; ip: string; requests: number; kinds: Record<string, number>; last_update: string }
      >();
      const networks = new Set<string>();
      let total = 0;

      for (const row of rows) {
        const model = row.model ?? "";
        const n = Number(row.requests) || 0;
        total += n;
        networks.add(row.ip);

        const mKey = `${row.kind}\u0000${model}`;
        const m = byModel.get(mKey) ?? { kind: row.kind, model, requests: 0, devices: 0 };
        m.requests += n;
        m.devices += 1;
        byModel.set(mKey, m);

        const k = byKind.get(row.kind) ?? { kind: row.kind, model: "", requests: 0 };
        k.requests += n;
        byKind.set(row.kind, k);

        const d = byDevice.get(row.device_key) ?? {
          device_key: row.device_key,
          ip: row.ip,
          requests: 0,
          kinds: {} as Record<string, number>,
          last_update: row.updated_at,
        };
        d.requests += n;
        d.ip = row.ip;
        d.kinds[row.kind] = (d.kinds[row.kind] ?? 0) + n;
        if (row.updated_at > d.last_update) d.last_update = row.updated_at;
        byDevice.set(row.device_key, d);
      }

      // Деньги: суммы из ai_request_log, посчитанные SQL-функцией.
      interface SpendStats {
        dayCostRub: number | string;
        dayChargedY: number | string;
        dayRequests: number;
        byModel: Array<{
          kind: string;
          model: string;
          requests: number;
          costRub: number | string;
          chargedY: number | string;
        }>;
        byDay: Array<{ day: string; costRub: number | string }>;
      }
      const spendNum = (value: number | string | null | undefined) => {
        const n = Number(value);
        return Number.isFinite(n) && n > 0 ? n : 0;
      };
      const rawSpend = (spendRes.data ?? {}) as Partial<SpendStats>;
      const spend = {
        dayCostRub: spendNum(rawSpend.dayCostRub),
        dayChargedY: spendNum(rawSpend.dayChargedY),
        dayRequests: Number(rawSpend.dayRequests) || 0,
        byModel: (rawSpend.byModel ?? []).map((m) => ({
          kind: m.kind || "",
          model: m.model || "",
          requests: Number(m.requests) || 0,
          costRub: spendNum(m.costRub),
          chargedY: spendNum(m.chargedY),
        })),
        byDay: (rawSpend.byDay ?? []).map((d) => ({
          day: d.day,
          costRub: spendNum(d.costRub),
        })),
      };
      const spendDay = new Map(spend.byDay.map((d) => [d.day, d.costRub]));

      // Неделя: 7 точек, пустые дни — нули, чтобы график не «схлопывался».
      const weekMap = new Map<string, number>();
      for (const w of (weekRes.data ?? []) as Array<{ day: string; requests: number }>) {
        weekMap.set(w.day, (weekMap.get(w.day) ?? 0) + (Number(w.requests) || 0));
      }
      const week: Array<{ day: string; requests: number; costRub: number }> = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(new Date(`${day}T00:00:00Z`).getTime() - i * 86400000)
          .toISOString()
          .slice(0, 10);
        week.push({ day: d, requests: weekMap.get(d) ?? 0, costRub: spendDay.get(d) ?? 0 });
      }

      const sortDesc = <T extends { requests: number }>(list: T[]) =>
        list.sort((a, b) => b.requests - a.requests);

      return jsonResponse({
        day,
        totals: {
          requests: total,
          // Себестоимость завершённых запросов за выбранный день, в рублях.
          costRub: spend.dayCostRub,
          // Сколько Y при этом реально списано с пользователей.
          chargedY: spend.dayChargedY,
          devices: byDevice.size,
          models: byModel.size,
          networks: networks.size,
        },
        byKind: sortDesc([...byKind.values()]),
        byModel: sortDesc([...byModel.values()]),
        byDevice: sortDesc([...byDevice.values()]).slice(0, 100),
        week,
        // Деньги отдельно от вызовов: в byModel есть и бесплатные для
        // пользователя сжатия памяти, которые ai_usage не считает.
        spend,
      });
    }

    return errorResponse("Unknown action", 400);
  } catch (err) {
    return errorResponse(err.message || "Internal error", 500);
  }
}

Deno.serve(async (req: Request) => withCors(await handleAdminRequest(req), req));
