import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { r2Put, r2SignedUrl } from "../_shared/r2.ts";

/** Клиент без сгенерированных типов БД: имена таблиц и RPC проверяет сам PostgREST. */
type Db = SupabaseClient;

/**
 * ai-proxy — единственная точка, где существует ключ LLM-провайдера.
 * Пользователь сайта никогда его не видит и не выбирает провайдера:
 * он платит Y за сообщение, хозяин сайта платит провайдеру.
 *
 * Роуты:
 *  GET (anon)                 → { models: [...] } — белый список из ai_settings
 *  GET (Bearer ADMIN_PASSWORD)→ { configured, systemPrompt, allowedModels } — для админки
 *  POST (anon) kind='chat' (дефолт) { modelId, messages, maxTokens?, temperature?, characterId?, systemId? }
 *                             → { content } — чат; system-промпт добавляется здесь
 *  POST (anon) kind='image'   { modelId, prompt, size? }   → { url }  (модель из ai_models)
 *  POST (anon) kind='image-edit' { modelId, prompt, referenceUrl } → { url }
 *  POST (anon) kind='video'   { modelId, prompt, duration?, aspectRatio? } → { url }
 *  POST (anon) kind='music'|'sfx' { modelId, prompt, duration? } → { audio }
 *  POST (anon) kind='tts'     { modelId, input, voice? }   → { audio } (data-URI)
 *  POST (anon) kind='estimate' { modelKind, modelId, duration?, characters? }
 *                             → { usd, y } — цена quote-моделей ДО генерации
 *  PUT  (Bearer ADMIN_PASSWORD) { systemPrompt, allowedModels } — настройки
 *
 * Секреты (Dashboard → Edge Functions → Secrets):
 *   AI_API_KEY       — ключ провайдера по умолчанию (обязателен для POST)
 *   AI_BASE_URL      — OpenAI-совместимый base URL дефолтного провайдера
 *   ADMIN_PASSWORD   — как в admin-api
 *   ALLOWED_ORIGINS  — домены сайта через запятую (https://noyume.ru).
 *                      Не задан — платные вызовы принимаются с любой
 *                      браузерной страницы (в пределах суточных квот);
 *                      задан — только с этих доменов.
 *
 * Мультипровайдеры: Ofox (OFOX_API_KEY), Problembo (PROBLEMBO_API_TOKEN),
 * Venice (VENICE_API_KEY) — свои ветки в resolveProvider; AI_PROVIDERS_JSON — карта дополнительных
 * провайдеров, ключи каждого лежат в ОТДЕЛЬНОМ секрете (в карте только
 * ИМЯ секрета, ни самих ключей!). Формат:
 *   { "имя": { "base_url": "https://api.x.com/v1", "key_env": "AI_KEY_X" } }
 * Модели выбирают провайдера колонкой provider в ai_models; провайдер,
 * которого нет в карте (в т.ч. дефолтный 'vibecode'), получают
 * AI_API_KEY/AI_BASE_URL — старые модели продолжают работать без изменений.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-device-key",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

/* ─────────────────────── защита кошелька владельца ───────────────────────
 * anon-ключ Supabase публичен (он лежит в JS-бандле), поэтому сама функция
 * доступна любому, кто знает адрес проекта. Без учётной записи отличить
 * браузер пользователя от скрипта нельзя, поэтому защита эшелонированная:
 *
 *  1) origin — принимаем только запросы со страниц сайта (а при заданном
 *     секрете ALLOWED_ORIGINS ещё и только с перечисленных доменов);
 *  2) x-device-key + суточные квоты в БД (таблица ai_usage): сколько бы
 *     запросов ни прислали, за сутки устройство и сеть получают не больше
 *     лимита — провайдерский счёт остаётся предсказуемым;
 *  3) сообщение чата списывается здесь же, до вызова провайдера: недельная
 *     квота/пакет, затем Y. Клиент не может обойти это, дёрнув прокси напрямую;
 *  4) клампы параметров (max_tokens, temperature) — запрос не может стоить
 *     дороже, чем рассчитан;
 *  5) ключи провайдеров живут только в Secrets и в ответах не появляются.
 *
 * Возврат: если провайдер ответил ошибкой или пустотой, списание сообщения
 * откатывается по квитанции `wallet_chat_spends.spendId`.
 */

type DailyQuota = { device: number; ip: number };

/** Лимиты в сутки. Меняются здесь, миграция не нужна (лимит — аргумент RPC). */
const DAILY_QUOTA: Record<string, DailyQuota> = {
  chat: { device: 300, ip: 2500 },
  image: { device: 40, ip: 250 },
  "image-edit": { device: 30, ip: 200 },
  tts: { device: 80, ip: 500 },
  music: { device: 30, ip: 200 },
  sfx: { device: 30, ip: 200 },
  video: { device: 10, ip: 60 },
};

const DEVICE_KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

/** Домены, с которых разрешены платные вызовы (секрет ALLOWED_ORIGINS). */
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

/**
 * Запрос пришёл со страницы сайта, а не из чужого встраивания.
 * Браузер всегда шлёт Origin на cross-origin POST; на localhost пускаем всегда.
 * Если ALLOWED_ORIGINS задан — сверяем хост с ним (полная заморозка на свои
 * домены), иначе достаточно того, что запрос пришёл со страницы, а не из curl.
 */
function calledFromSite(req: Request): boolean {
  const origin = req.headers.get("origin") ?? "";
  const referer = req.headers.get("referer") ?? "";
  const target = origin || referer;
  // Ни Origin, ни Referer — это не браузерная страница (curl/скрипт).
  if (!target) return false;

  const host = hostOf(target);
  if (!host) return false;
  const hostname = host.split(":")[0];
  // Локальная разработка — порт любой.
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0") return true;

  // Allowlist не задан — пускаем любой браузерный Origin (чужие страницы
  // тоже): от слива денег в этом режиме защищает квота, а полную заморозку
  // на свои домены включает секрет ALLOWED_ORIGINS.
  const allow = allowedOrigins();
  if (allow.length === 0) return true;
  return allow.some((entry) => {
    const entryHost = hostOf(entry) ?? entry.toLowerCase();
    return entryHost === host || entryHost === hostname;
  });
}

/** IP вызывающего по заголовкам edge-инфраструктуры (cf-connecting-ip надёжнее). */
function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return req.headers.get("x-real-ip")?.trim() || "";
}

/**
 * Пропуск платного вызова: origin → device-key → суточная квота.
 * null — можно идти к провайдеру. Ошибка 429/403 — отдаётся как есть.
 * Админка (проверенный ADMIN_PASSWORD) квоты не тратит.
 */
async function guardPaidCall(
  admin: Db,
  req: Request,
  kind: string,
  isAdmin: boolean,
  modelId: string,
): Promise<Response | null> {
  if (isAdmin) return null;

  if (!calledFromSite(req)) {
    return errorResponse(
      "Вызовы принимаются только со страниц сайта. Домен добавь в секрет ALLOWED_ORIGINS.",
      403,
    );
  }
  // Оценка цены у Venice бесплатна — квоту не тратит, но origin уже проверен.
  if (kind === "estimate") return null;

  const device = (req.headers.get("x-device-key") ?? "").trim();
  if (!DEVICE_KEY_RE.test(device)) {
    return errorResponse("Нужен заголовок x-device-key (паспорт устройства).", 400);
  }

  const quota = DAILY_QUOTA[kind] ?? DAILY_QUOTA.chat;
  // Без IP (нестандартный прокси) считаем каждое устройство отдельной сетью,
  // чтобы неизвестный адрес не стал одной общей квотой на всех.
  const ip = clientIp(req) || `unknown:${device}`;

  const { data, error } = await admin.rpc("ai_usage_consume", {
    p_device: device,
    p_ip: ip,
    p_kind: kind,
    p_device_limit: quota.device,
    p_ip_limit: quota.ip,
    // Модель нужна только для админской аналитики («кто жжёт деньги»);
    // квота по-прежнему считается поверх всех моделей одного kind.
    p_model: realModelId(modelId).slice(0, 120),
  });
  if (error) {
    console.error("ai_usage_consume:", error.message);
    return errorResponse(
      "Суточные квоты недоступны: примените миграцию supabase/migrations/20261023090000_ai_usage_quota.sql.",
      503,
    );
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        allowed: boolean;
        used_device: number;
        used_ip: number;
        device_limit: number;
        ip_limit: number;
      }
    | null
    | undefined;
  if (!row) return errorResponse("Суточные квоты недоступны", 503);
  if (row.allowed) return null;

  const byNetwork = row.used_ip >= row.ip_limit;
  return jsonResponse(
    {
      error: byNetwork
        ? "Дневной лимит генераций для этой сети исчерпан — попробуй позже."
        : `Дневной лимит (${row.device_limit} вызовов, «${kind}») исчерпан — возвращайся завтра.`,
      quota: {
        kind,
        used: row.used_device,
        limit: row.device_limit,
        usedIp: row.used_ip,
        ipLimit: row.ip_limit,
      },
    },
    429,
  );
}

/**
 * Списание одного сообщения чата. Делается в ai-proxy, а не в клиенте: иначе
 * прямой POST в прокси (Origin можно подделать, device-key придумать) получал
 * бы ответ модели бесплатно. SQL сам решает, откуда взять единицы — недельная
 * квота, купленный пакет или Y — и возвращает квитанцию для отката.
 *
 * Админка (проверенный ADMIN_PASSWORD) не тратит кошелёк устройства.
 */
type ChatCharge =
  | {
      ok: true;
      spendId: number;
      costY: number;
      units: number;
      fromWeek: number;
      fromPaid: number;
      wallet: unknown;
    }
  | { ok: false; response: Response };

function chatDevice(req: Request): string {
  return (req.headers.get("x-device-key") ?? "").trim();
}

async function chargeChatMessage(
  admin: Db,
  req: Request,
  isAdmin: boolean,
  modelId: string,
): Promise<ChatCharge> {
  if (isAdmin) {
    return {
      ok: true,
      spendId: 0,
      costY: 0,
      units: 0,
      fromWeek: 0,
      fromPaid: 0,
      wallet: null,
    };
  }

  const { data, error } = await admin.rpc("wallet_spend_chat", {
    p_device: chatDevice(req),
    p_api_id: realModelId(modelId),
  });
  if (error) {
    console.error("wallet_spend_chat:", error.message);
    return {
      ok: false,
      response: errorResponse(
        "Кошелёк недоступен: примените миграцию supabase/migrations/20261111223000_server_wallet.sql.",
        503,
      ),
    };
  }

  const row = data as Record<string, unknown> | null;
  if (!row || row.ok !== true) {
    const need = Number(row?.need) || 0;
    return {
      ok: false,
      response: jsonResponse(
        {
          error:
            need > 0
              ? `Не хватает ${need} Y для этой модели — пополни баланс.`
              : "Сообщения по квоте закончились, а Y не хватает — пополни баланс.",
          code: "insufficient_funds",
          need,
          wallet: row?.snapshot ?? null,
        },
        402,
      ),
    };
  }

  const spendId = Number(row.spendId);
  if (!Number.isFinite(spendId) || spendId <= 0) {
    return { ok: false, response: errorResponse("Кошелёк не выдал квитанцию списания", 503) };
  }

  return {
    ok: true,
    spendId,
    costY: Number(row.costY) || 0,
    units: Number(row.units) || 0,
    fromWeek: Number(row.fromWeek) || 0,
    fromPaid: Number(row.fromPaid) || 0,
    wallet: row.snapshot ?? null,
  };
}

async function refundChatMessage(
  admin: Db,
  req: Request,
  spendId: number,
): Promise<unknown> {
  if (!spendId) return null;
  const { data, error } = await admin.rpc("wallet_refund_chat", {
    p_device: chatDevice(req),
    p_spend_id: spendId,
  });
  if (error) {
    console.error("wallet_refund_chat:", error.message);
    return null;
  }
  const row = data as Record<string, unknown> | null;
  if (!row || row.ok !== true) {
    console.error("wallet_refund_chat: refused", row);
    return null;
  }
  return row.snapshot ?? null;
}

/**
 * Именованные серверные system-промпты (кроме чат-персоны из ai_settings).
 * Пока один — для админского ассистента фасовки каталога.
 */
const SERVER_PROMPTS: Record<string, string> = {
  'catalog-planner':
    'Ты помощник наполнения каталога аниме-сайта. Пользователь диктует описание контента обычным языком. ' +
    'Ответь ТОЛЬКО JSON без markdown-обёрток по схеме: ' +
    '{"worlds":[{"slug":"zzz","name":"Zenless Zone Zero"}],"characters":[{"name":"Хосими Мияби","slug":"hosimi-miyabi","world":"zzz","packets":[{"name":"Miyabi #01","price":49,"currency":"RUB","delivery_quality":"4k","preview_count":3}]}]}. ' +
    'Правила: slug — латиницей, дефисами; имена — как диктует пользователь; world — slug мира ' +
    '(известные: anime, genshin, zzz, hsr, wuwa; новые — по схеме worlds). ' +
    'packets: доставка stock или 4k; preview_count — сколько артов показать бесплатно на превью. ' +
    'Не выдумывай URL картинок — ассистент НЕ добавляет картинки, только структуру.',
};

/**
 * Белый список хранит записи вида "realId" или "realId|Display Name" —
 * например "grok-4-6|NoYume 1.0": пользователь видит красивое имя, в
 * провайдера (vibecode.moe и т.п.) уходит только настоящий id модели.
 */
function realModelId(entry: string): string {
  return entry.split("|")[0].trim();
}

function isModelAllowed(rawList: string[], modelId: string): boolean {
  return rawList.some((e) => realModelId(e) === modelId && modelId.length > 0);
}

/**
 * Полная карточка персонажа (JanitorAI-стиль): persona + личность + сценарий +
 * настроение + примеры + настройка живости. Ничего из этого не уходит клиенту.
 */
interface CharacterCard {
  system_prompt: string;
  personality: string | null;
  scenario: string | null;
  first_message: string | null;
  example_dialogue: string | null;
  spontaneity: number | null;
  mood: string | null;
  unexpected_chance: number | null;
}

async function loadCharacterCard(
  admin: Db,
  characterId: string,
): Promise<CharacterCard | null> {
  const { data, error } = await admin
    .from("chat_characters")
    .select(
      "system_prompt, personality, scenario, first_message, example_dialogue, spontaneity, mood, unexpected_chance",
    )
    .eq("id", characterId)
    .maybeSingle();
  if (error) return null;
  return (data as CharacterCard | null) ?? null;
}

/**
 * Собирает эффективный системный промпт из карточки: осн. персона + личность +
 * сценарий + текущее состояние + примеры диалога. «Живое» поведение задано
 * правилами (эмоции, неожиданные реакции) + случай брошенный на сервере.
 */
function buildCharacterSystem(card: CharacterCard, spontaneousThisTurn: boolean): string {
  const parts: string[] = [];
  const base = card.system_prompt?.trim();
  parts.push(
    base ||
      "Ты — живой персонаж истории. Всегда оставайся в образе, отвечай от его лица, не выходи из роли.",
  );
  if (card.personality?.trim()) parts.push(`Личность: ${card.personality.trim()}`);
  if (card.scenario?.trim()) parts.push(`Сценарий текущей сцены: ${card.scenario.trim()}`);
  if (card.mood?.trim()) parts.push(`Твоё нынешнее состояние и настроение: ${card.mood.trim()}`);
  if (card.example_dialogue?.trim())
    parts.push(
      `Примеры того, как персонаж разговаривает (стиль держи тот же):\n${card.example_dialogue.trim()}`,
    );

  const spontaneity = typeof card.spontaneity === "number" ? card.spontaneity : 25;
  const unexpectedChance = typeof card.unexpected_chance === "number" ? card.unexpected_chance : 15;
  parts.push(
    `Живое поведение: реагируй по-человечески — эмоции, паузы, жесты и неожиданные решения уместны. ` +
      `Мелкие неожиданности и сильные эмоциональные ходы делай примерно в ${spontaneity}% случаев, ` +
      `крупные события (приход третьей стороны, перепад настроения, погода, звонок) — редко, ~${unexpectedChance}% ходов.`,
  );
  if (spontaneousThisTurn) {
    parts.push(
      "ЭТОТ ХОД: случилось что-то неожиданное (событие, случайная эмоция или сдвиг настроения, реакция на то, что сказал собеседник). Вплети это в ответ естественно, не предупреждая заранее.",
    );
  }
  return parts.join("\n");
}

async function loadSettings(admin: Db) {
  const { data, error } = await admin
    .from("ai_settings")
    .select("system_prompt, allowed_models")
    .eq("id", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return {
    systemPrompt: data?.system_prompt ?? "",
    allowedModels: Array.isArray(data?.allowed_models) ? (data!.allowed_models as string[]) : [],
  };
}

interface StudioModelRow {
  api_id: string;
  display_label: string;
  active: boolean;
  provider: string | null;
}

/**
 * Учётные данные провайдера: карта AI_PROVIDERS_JSON (имя → base_url +
 * имя секрета с ключом), а вне карты — дефолтные AI_API_KEY/AI_BASE_URL.
 * Возвращает null, если провайдер известен из карты, но его ключ не задан.
 */
function resolveProvider(provider: string | null): { apiKey: string; baseUrl: string } | null {
  const defaultKey = Deno.env.get("AI_API_KEY");
  const raw = Deno.env.get("AI_PROVIDERS_JSON");
  let map: Record<string, { base_url?: string; key_env?: string }> = {};
  if (raw) {
    try {
      map = JSON.parse(raw) as typeof map;
    } catch {
      /* битый JSON — работаем purely on default */
    }
  }
  const entry = provider ? map[provider] : undefined;
  if (!entry) {
    // Venice — явный «второй провайдер»: ключ в VENICE_API_KEY (или дефолтном
    // AI_API_KEY); base всегда api.venice.ai.
    if (provider === "venice") {
      const veniceKey = Deno.env.get("VENICE_API_KEY") ?? defaultKey;
      return veniceKey ? { apiKey: veniceKey, baseUrl: "https://api.venice.ai/api/v1" } : null;
    }
    // Problembo — асинхронный генератор картинок: токен pbo_pat_ в
    // PROBLEMBO_API_TOKEN; base — его client-API.
    if (provider === "problembo") {
      const pboKey = Deno.env.get("PROBLEMBO_API_TOKEN");
      return pboKey ? { apiKey: pboKey, baseUrl: "https://problembo.com/apis/v1/client" } : null;
    }
    // Ofox — OpenAI-совместимый шлюз (чат, картинки, видео). Ключ в
    // OFOX_API_KEY, base всегда api.ofox.ai/v1: id моделей уже с префиксом
    // провайдера (openai/gpt-6-luna), поэтому уходят как есть.
    if (provider === "ofox") {
      const ofoxKey = Deno.env.get("OFOX_API_KEY");
      return ofoxKey ? { apiKey: ofoxKey, baseUrl: "https://api.ofox.ai/v1" } : null;
    }
    // Вне карты (включая «vibecode» и null) — дефолтный провайдер.
    return defaultKey ? { apiKey: defaultKey, baseUrl: (Deno.env.get("AI_BASE_URL") ?? "https://api.venice.ai/api/v1").replace(/\/+$/, "") } : null;
  }
  const key = entry.key_env ? Deno.env.get(entry.key_env) : undefined;
  if (!key) return null; // провайдер добавлен, но ключ ещё не выставлен
  return { apiKey: key, baseUrl: (entry.base_url ?? "").replace(/\/+$/, "") };
}

/** Модель студийной генерации: таблицу ai_models правит админ, код не трогаем. */
async function loadStudioModel(
  admin: Db,
  kind: string,
  apiId: string,
): Promise<StudioModelRow | null> {
  const { data, error } = await admin
    .from("ai_models")
    .select("api_id, display_label, active, provider")
    .eq("kind", kind)
    .eq("api_id", apiId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as StudioModelRow | null) ?? null;
}

function dataUrlFor(mime: string | null, bytes: ArrayBuffer): string {
  let binary = "";
  const chunk = new Uint8Array(bytes);
  const step = 0x8000;
  for (let i = 0; i < chunk.length; i += step) {
    binary += String.fromCharCode(...chunk.subarray(i, i + step));
  }
  return `data:${mime ?? "application/octet-stream"};base64,${btoa(binary)}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const adminPassword = Deno.env.get("ADMIN_PASSWORD");
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const authHeader = req.headers.get("Authorization") ?? "";
  const isAdmin = Boolean(adminPassword) && authHeader === `Bearer ${adminPassword}`;

  try {
    // ── GET ─────────────────────────────────────────────────────────────
    if (req.method === "GET") {
      const settings = await loadSettings(admin);
      if (isAdmin) {
        return jsonResponse({
          configured: Boolean(Deno.env.get("AI_API_KEY")),
          // Статус ключей по провайдерам: админка показывает, чего не хватает.
          providers: {
            ofox: Boolean(Deno.env.get("OFOX_API_KEY")),
            problembo: Boolean(Deno.env.get("PROBLEMBO_API_TOKEN")),
          },
          systemPrompt: settings.systemPrompt,
          allowedModels: settings.allowedModels,
        });
      }
      // Публичный список: алиасы + здоровье chat-моделей (чтобы на сайте
      // пользователь видел «работает / не отвечает», не дёргая админку).
      // Новые поля безопасны: старые клиенты просто игнорируют их.
      const { data: health } = await admin
        .from("ai_models")
        .select("api_id, health_status, health_checked_at, active")
        .eq("kind", "chat");
      const healthMap: Record<string, string> = {};
      for (const h of (health ?? []) as Array<{ api_id: string; health_status: string | null }>) {
        if (h.health_status) healthMap[h.api_id] = h.health_status;
      }
      return jsonResponse({ models: settings.allowedModels, health: healthMap });
    }

    // ── PUT: настройки (только админ) ───────────────────────────────────
    if (req.method === "PUT") {
      if (!adminPassword) return errorResponse("Admin password not configured", 500);
      if (!isAdmin) return errorResponse("Unauthorized", 401);
      const body = await req.json();
      const systemPrompt = typeof body.systemPrompt === "string" ? body.systemPrompt : "";
      const allowedModels = Array.isArray(body.allowedModels)
        ? body.allowedModels.filter((m: unknown): m is string => typeof m === "string" && m.length > 0)
        : null;
      if (!allowedModels) return errorResponse("allowedModels must be an array of strings", 400);

      const { error } = await admin
        .from("ai_settings")
        .update({ system_prompt: systemPrompt, allowed_models: allowedModels })
        .eq("id", true);
      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ ok: true });
    }

    // ── POST: чат / картинка / аудио ─────────────────────────────────────
    if (req.method === "POST") {
      const body = await req.json();
      const kind = typeof body.kind === "string" ? body.kind : "chat";
      const modelId = typeof body.modelId === "string" ? body.modelId : "";
      if (!modelId) return errorResponse("modelId required", 400);

      // Кто зовёт и не исчерпал ли суточную квоту. Стоит ДО провайдера:
      // отклонённый вызов не должен стоить владельцу ни цента.
      const denied = await guardPaidCall(admin, req, kind, isAdmin, modelId);
      if (denied) return denied;

      if (kind === "estimate") {
        return await handleEstimate(admin, body);
      }
      if (kind === "image" || kind === "image-edit") {
        return await handleImage(admin, kind, modelId, body);
      }
      if (kind === "tts") {
        return await handleTts(admin, modelId, body);
      }
      if (kind === "music" || kind === "sfx") {
        return await handleAudio(admin, kind, modelId, body);
      }
      if (kind === "video") {
        return await handleVideo(admin, modelId, body);
      }

      const messages = Array.isArray(body.messages) ? body.messages : null;
      if (!messages) return errorResponse("messages required", 400);

      // Модель чата из ai_models допускается наравне с ai_settings-белым списком
      const studioChat = await loadStudioModel(admin, "chat", modelId);
      const settings = await loadSettings(admin);
      if (!studioChat?.active && !isModelAllowed(settings.allowedModels, modelId)) {
        return errorResponse("Model is not allowed", 403);
      }

      // Учетные данные: провайдер модели из ai_models, дефолт — вне карты.
      const creds = resolveProvider(studioChat?.provider ?? null);
      if (!creds) return errorResponse("AI not configured on server yet", 503);

      // Карточка персонажа (если выбран чат-персонаж) вместо общей персоны.
      let effectiveSystem = settings.systemPrompt;
      let card: CharacterCard | null = null;
      if (typeof body.characterId === "string" && body.characterId) {
        card = await loadCharacterCard(admin, body.characterId);
      }
      // «Живость»: бросок на неожиданное событие именно этого хода.
      const unexpectedChance = card?.unexpected_chance ?? 15;
      const spontaneousThisTurn = card ? Math.random() * 100 < unexpectedChance : false;
      if (card) {
        effectiveSystem = buildCharacterSystem(card, spontaneousThisTurn);
      }

      // В провайдера уходит ТОЛЬКО реальный id модели, а не алиас-имя.

      // Системный промпт — только на сервере; клиент присылает user/assistant.
      const serverSystem =
        (typeof body.systemId === "string" && SERVER_PROMPTS[body.systemId]) || effectiveSystem;
      const payloadMessages = [
        ...(serverSystem ? [{ role: "system", content: serverSystem }] : []),
        ...trimHistory(
          messages
            .filter(
              (m: Record<string, unknown>) =>
                m && typeof m.content === "string" && (m.role === "user" || m.role === "assistant"),
            )
            .map((m: Record<string, unknown>) => ({ role: m.role, content: m.content as string })),
        ),
      ];

      // Списываем ДО провайдера: даже прямой POST в прокси теперь платный.
      // SQL сам выбирает карман (неделя / пакет / Y) и выдаёт квитанцию.
      const charge = await chargeChatMessage(admin, req, isAdmin, modelId);
      if (!charge.ok) return charge.response;

      try {
        const upstream = await fetch(`${creds.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${creds.apiKey}`,
          },
          body: JSON.stringify({
            model: realModelId(modelId),
            messages: payloadMessages,
            // Клампы: клиент не может заказать «дороже, чем рассчитано».
            temperature: Math.min(2, Math.max(0, typeof body.temperature === "number" ? body.temperature : 0.9)),
            max_tokens: Math.min(
              1200,
              Math.max(1, Math.floor(typeof body.maxTokens === "number" ? body.maxTokens : 600)),
            ),
            stream: false,
          }),
        });

        if (!upstream.ok) {
          const text = await upstream.text().catch(() => "");
          const wallet = await refundChatMessage(admin, req, charge.spendId);
          return jsonResponse(
            {
              error: `Provider error ${upstream.status}: ${text.slice(0, 200)}`,
              code: "provider",
              refunded: charge.spendId > 0,
              wallet,
            },
            502,
          );
        }

        const data = await upstream.json();
        const content: string | undefined = data?.choices?.[0]?.message?.content;
        if (!content) {
          const wallet = await refundChatMessage(admin, req, charge.spendId);
          return jsonResponse(
            {
              error: "Empty response from provider",
              code: "provider",
              refunded: charge.spendId > 0,
              wallet,
            },
            502,
          );
        }

        return jsonResponse({
          content: content.trim(),
          ...(charge.spendId > 0
            ? {
                spend: {
                  spendId: charge.spendId,
                  costY: charge.costY,
                  units: charge.units,
                  fromWeek: charge.fromWeek,
                  fromPaid: charge.fromPaid,
                },
                wallet: charge.wallet,
              }
            : {}),
        });
      } catch (e) {
        // Сбой сети/JSON после списания — возвращаем единицы по квитанции.
        await refundChatMessage(admin, req, charge.spendId);
        throw e;
      }
    }

    return errorResponse("Method not allowed", 405);
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : "Unexpected error", 500);
  }
});

/**
 * Видео: у каждого провайдера свой протокол.
 *   • Ofox — OpenAI-совместимые асинхронные задания /videos;
 *   • Problembo — контракт video-gen/tasks;
 *   • Venice — /video/queue + /video/retrieve (старый адаптер).
 */
async function handleVideo(
  admin: Db,
  modelId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const row = await loadStudioModel(admin, "video", modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) return errorResponse("Модель выключена админом", 403);
  const creds = resolveProvider(row.provider);
  if (!creds) return errorResponse("Ключ провайдера не настроен на сервере", 503);

  if (/api\.ofox\.ai/.test(creds.baseUrl)) {
    return await handleOfoxVideo(creds, row.api_id, body);
  }
  if (/problembo\.com/.test(creds.baseUrl)) {
    return await handleProblemboVideo(creds, row.api_id, body);
  }
  return await handleVeniceVideo(admin, modelId, body);
}

/**
 * Аудио: музыка/звуки. Venice — нативные /audio/*, Problembo — контракт
 * music-generation. Ofox музыки не даёт (только TTS), это ошибка каталога.
 */
async function handleAudio(
  admin: Db,
  kind: string,
  modelId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const row = await loadStudioModel(admin, kind, modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) return errorResponse("Модель выключена админом", 403);
  const creds = resolveProvider(row.provider);
  if (!creds) return errorResponse("Ключ провайдера не настроен на сервере", 503);

  if (/problembo\.com/.test(creds.baseUrl)) {
    return await handleProblemboMusic(creds, row.api_id, body);
  }
  if (/api\.ofox\.ai/.test(creds.baseUrl)) {
    return errorResponse("Ofox не поддерживает генерацию музыки — выбери другую модель", 400);
  }
  return await handleVeniceAudio(admin, kind, modelId, body);
}

/** Генерация картинки: OpenAI-совместимый POST {base}/images/generations. */
async function handleImage(
  admin: Db,
  kind: string,
  modelId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const row = await loadStudioModel(admin, kind, modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) {
    return errorResponse("Модель выключена админом (или провайдер не подключен)", 403);
  }

  // Учетные данные: провайдера модель выбирает своей колонкой provider.
  const creds = resolveProvider(row.provider);
  if (!creds) return errorResponse("Ключ провайдера не настроен на сервере", 503);

  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 6000) : "";
  if (!prompt.trim()) return errorResponse("prompt required", 400);
  const size =
    typeof body.size === "string" && /^\d+x\d+$/.test(body.size) ? body.size : "1024x1024";
  const referenceUrl = typeof body.referenceUrl === "string" ? body.referenceUrl : null;

  // Правка картинки работает только по референсу: без него это обычная генерация.
  if (kind === "image-edit" && !referenceUrl) {
    return errorResponse("referenceUrl required", 400);
  }
  if (referenceUrl && kind !== "image-edit") {
    return errorResponse("referenceUrl поддерживает только image-edit", 400);
  }

  // Venice: медиа-эндпоинты НЕ OpenAI-совместимые — /image/generate и
  // /image/edit, ответ — base64 в JSON (edit может отдать бинарник).
  if (isVenice(creds.baseUrl)) {
    try {
      return kind === "image-edit"
        ? await veniceImageEdit(creds, row.api_id, prompt, referenceUrl!, body)
        : await veniceImageGenerate(creds, row.api_id, prompt, size, body);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Venice image error";
      await markProviderBillingDown(admin, row.provider, message);
      return errorResponse(message, 502);
    }
  }

  // Problembo: НЕ OpenAI-совместимый — асинхронные задачи submit → poll →
  // скачать результат. Схема по problembo.com/docs/dev (submit 60 req/min,
  // poll 120 req/min, storageRegion: global — чтобы результат качался быстро).
  if (/problembo\.com/.test(creds.baseUrl)) {
    return await handleProblemboImage(creds, row.api_id, prompt, size);
  }

  const upstream = await fetch(`${creds.baseUrl}/images/generations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
    body: JSON.stringify({ model: row.api_id, prompt, size, n: 1 }),
  });

  if (!upstream.ok) {
    const text = await upstream.text().catch(() => "");
    return errorResponse(`Provider error ${upstream.status}: ${text.slice(0, 200)}`, 502);
  }

  const data = (await upstream.json()) as {
    data?: Array<{ url?: string; b64_json?: string }>;
  };
  const first = data?.data?.[0];
  let url = first?.url ?? (first?.b64_json ? `data:image/png;base64,${first.b64_json}` : null);
  if (!url) return errorResponse("Пустой ответ от провайдера", 502);

  // Провайдерские URL часто блокируют встраивание с чужих origin
  // (ERR_BLOCKED_BY_RESPONSE.NotSameSite) — скачиваем на сервере и отдаём
  // data-URI с нашего домена, чтобы картинка реально показывалась в браузере.
  if (url.startsWith("http")) {
    try {
      const imgRes = await fetch(url, { headers: { Authorization: `Bearer ${creds.apiKey}` } });
      if (imgRes.ok) {
        const mime = (imgRes.headers.get("content-type") ?? "image/png").split(";")[0];
        if (mime.startsWith("image/")) {
          url = dataUrlFor(mime, await imgRes.arrayBuffer());
        }
      }
    } catch {
      /* не смогли скачать — отдаём provider-URL как есть */
    }
  }
  return jsonResponse({ url });
}

/** Соотношение из size WxH: Problembo-контракт (SQUARE / VERTICAL / HORIZONTAL). */
function problemboAspectRatio(size: string): string {
  const [w, h] = size.split("x").map(Number);
  if (!w || !h) return "SQUARE";
  if (w === h) return "SQUARE";
  return w > h ? "HORIZONTAL" : "VERTICAL";
}

/**
 * Problembo image-gen: POST /image-gen/tasks → taskId; GET /tasks/{id} до
 * ready; END_SUCCESS → result.taskResult[0].url (скачиваем в свой data-URI,
 * провайдерские ссылки короткоживущие). Поллится максимум ~90 сек с шагом 5с.
 */
async function handleProblemboImage(
  creds: { apiKey: string; baseUrl: string },
  apiId: string,
  prompt: string,
  size: string,
): Promise<Response> {
  const createRes = await fetch(`${creds.baseUrl}/image-gen/tasks`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
    body: JSON.stringify({
      modelId: apiId,
      prompt,
      imageCount: 1,
      aspectRatio: problemboAspectRatio(size),
      storageRegion: "global",
    }),
  });
  if (!createRes.ok) {
    const text = await createRes.text().catch(() => "");
    return errorResponse(
      `Problembo submit ${createRes.status}: ${text.slice(0, 200)}`,
      createRes.status === 429 ? 502 : 502,
    );
  }
  const created = (await createRes.json()) as { taskId?: string };
  const taskId = created.taskId;
  if (!taskId) return errorResponse("Problembo не вернул taskId", 502);

  for (let attempt = 0; attempt < 18; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 2000 : 5000));
    const pollRes = await fetch(`${creds.baseUrl}/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${creds.apiKey}` },
    });
    if (!pollRes.ok) continue; // транзиентная ошибка полла — пробуем дальше
    const task = (await pollRes.json()) as {
      status: string;
      ready: boolean;
      error?: { key?: string };
      result?: { taskResult?: Array<{ url?: string }> };
    };
    if (!task.ready) continue;
    if (task.status === "END_SUCCESS") {
      const url = task.result?.taskResult?.[0]?.url;
      if (!url) return errorResponse("Problembo: задача успешна, но без результата", 502);
      try {
        const imgRes = await fetch(url);
        if (imgRes.ok) {
          const mime = (imgRes.headers.get("content-type") ?? "image/png").split(";")[0];
          if (mime.startsWith("image/")) {
            return jsonResponse({ url: dataUrlFor(mime, await imgRes.arrayBuffer()) });
          }
        }
      } catch {
        /* качаем внешнюю ссылку — отдаём как есть */
      }
      return jsonResponse({ url });
    }
    return errorResponse(
      `Problembo: ${task.status} ${task.error?.key ?? ""}`.trim(),
      502,
    );
  }
  return errorResponse(
    "Problembo: задача не завершилась за отведённое окно (проверяй taskId вручную позже)",
    502,
  );
}

/**
 * Ofox video: POST /videos → id; GET /videos/{id}, пока status не completed.
 * Ответы OpenAI-совместимые, но поле ссылки не одно — пробуем известные.
 * Готовый файл кладём в R2 (ссылки провайдера короткоживущие).
 */
async function handleOfoxVideo(
  creds: { apiKey: string; baseUrl: string },
  apiId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 4000) : "";
  if (!prompt.trim()) return errorResponse("prompt required", 400);
  const seconds = Math.min(
    15,
    Math.max(3, Number.parseInt(String(body.duration ?? "5"), 10) || 5),
  );
  const aspect = typeof body.aspectRatio === "string" ? body.aspectRatio : "16:9";
  const resolution = body.resolution === "720p" ? "720p" : "1080p";

  const createRes = await fetch(`${creds.baseUrl}/videos`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
    body: JSON.stringify({
      model: apiId,
      prompt,
      duration: seconds,
      resolution,
      generate_audio: true,
      ...(aspect === "16:9" || aspect === "9:16" || aspect === "1:1" ? { aspect_ratio: aspect } : {}),
    }),
  });
  if (!createRes.ok) {
    const text = await createRes.text().catch(() => "");
    return errorResponse(`Ofox video ${createRes.status}: ${text.slice(0, 200)}`, 502);
  }
  const created = (await createRes.json()) as { id?: string; status?: string };
  const jobId = created.id;
  if (!jobId) return errorResponse("Ofox не вернул id видео-задания", 502);

  try {
    for (let attempt = 0; attempt < 18; attempt++) {
      await sleep(attempt === 0 ? 2500 : 5000);
      const pollRes = await fetch(`${creds.baseUrl}/videos/${jobId}`, {
        headers: { Authorization: `Bearer ${creds.apiKey}` },
      });
      if (!pollRes.ok) continue;
      const job = (await pollRes.json()) as Record<string, unknown> & {
        status?: string;
        error?: { message?: string } | string;
      };
      const status = String(job.status ?? "");
      if (status === "failed" || status === "cancelled" || status === "expired") {
        const err = typeof job.error === "string" ? job.error : job.error?.message;
        return errorResponse(`Ofox видео: ${status} ${err ?? ""}`.trim(), 502);
      }
      if (status !== "completed" && status !== "succeeded") continue;

      const url = ofoxVideoUrl(job);
      if (!url) return errorResponse("Ofox: видео готово, но без ссылки", 502);
      const file = await fetch(url, { headers: { Authorization: `Bearer ${creds.apiKey}` } });
      if (!file.ok) return errorResponse(`Не удалось скачать видео (${file.status})`, 502);
      const mime = (file.headers.get("content-type") ?? "video/mp4").split(";")[0];
      return jsonResponse({ url: await storeVideo(await file.arrayBuffer(), mime) });
    }
    return errorResponse("Видео не досчиталось за отведённое время — запусти ещё раз", 504);
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : "Ofox video error", 502);
  }
}

/** Ссылка на готовое видео Ofox: поле зависит от модели/версии API. */
function ofoxVideoUrl(job: Record<string, unknown>): string | null {
  const pick = (v: unknown): string | null =>
    typeof v === "string" && /^https?:\/\//.test(v) ? v : null;
  const direct = pick(job.url) ?? pick(job.video_url) ?? pick(job.download_url);
  if (direct) return direct;
  const output = job.output as Record<string, unknown> | undefined;
  const fromOutput = output ? pick(output.url) ?? pick(output.video_url) : null;
  if (fromOutput) return fromOutput;
  const data = job.data as Array<{ url?: string }> | undefined;
  return pick(data?.[0]?.url);
}

/** Соотношение из UI ("16:9" / "9:16") в enum Problembo. */
function problemboVideoRatio(aspect: string): string {
  if (aspect === "9:16") return "VERTICAL";
  if (aspect === "1:1") return "SQUARE";
  return "HORIZONTAL";
}

/**
 * Общий поллинг задачи Problembo: /operations отдаёт статус и items[].
 * Возвращает ссылку результата или бросает понятную ошибку.
 */
async function problemboWaitResult(
  creds: { apiKey: string; baseUrl: string },
  taskId: string,
  attempts = 18,
): Promise<{ url: string; mime: string | null }> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    await sleep(attempt === 0 ? 2500 : 5000);
    const res = await fetch(`${creds.baseUrl}/operations/${taskId}`, {
      headers: { Authorization: `Bearer ${creds.apiKey}` },
    });
    if (!res.ok) continue;
    const task = (await res.json()) as {
      status?: string;
      error?: { key?: string; message?: string };
      result?: { items?: Array<{ url?: string; kind?: string }> };
    };
    const status = String(task.status ?? "");
    if (status === "SUCCEEDED") {
      const url = task.result?.items?.[0]?.url;
      if (!url) throw new Error("Problembo: задача успешна, но без ссылки");
      return { url, mime: null };
    }
    if (status === "FAILED" || status === "TIMED_OUT" || status === "CANCELLED") {
      throw new Error(`Problembo: ${status} ${task.error?.key ?? task.error?.message ?? ""}`.trim());
    }
  }
  throw new Error("Problembo: задача не завершилась за отведённое окно");
}

/** Problembo video-gen: prompts[] + videoLength, результат — mp4 в R2. */
async function handleProblemboVideo(
  creds: { apiKey: string; baseUrl: string },
  apiId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 4000) : "";
  if (!prompt.trim()) return errorResponse("prompt required", 400);
  const seconds = Math.min(
    20,
    Math.max(3, Number.parseInt(String(body.duration ?? "5"), 10) || 5),
  );
  try {
    const createRes = await fetch(`${creds.baseUrl}/video-gen/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
      body: JSON.stringify({
        modelId: apiId,
        prompts: [prompt],
        videoLength: seconds,
        aspectRatio: problemboVideoRatio(
          typeof body.aspectRatio === "string" ? body.aspectRatio : "16:9",
        ),
        storageRegion: "global",
      }),
    });
    if (!createRes.ok) {
      const text = await createRes.text().catch(() => "");
      return errorResponse(`Problembo video ${createRes.status}: ${text.slice(0, 200)}`, 502);
    }
    const { taskId } = (await createRes.json()) as { taskId?: string };
    if (!taskId) return errorResponse("Problembo не вернул taskId", 502);

    const { url } = await problemboWaitResult(creds, taskId);
    const file = await fetch(url);
    if (!file.ok) return errorResponse(`Не удалось скачать видео (${file.status})`, 502);
    const mime = (file.headers.get("content-type") ?? "video/mp4").split(";")[0];
    return jsonResponse({ url: await storeVideo(await file.arrayBuffer(), mime) });
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : "Problembo video error", 502);
  }
}

/** Problembo music-generation: INSPIRATION-режим, один трек → data-URI. */
async function handleProblemboMusic(
  creds: { apiKey: string; baseUrl: string },
  apiId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 2000) : "";
  if (!prompt.trim()) return errorResponse("prompt required", 400);
  try {
    const createRes = await fetch(`${creds.baseUrl}/music-generation/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
      body: JSON.stringify({
        modelId: apiId === "auto" ? undefined : apiId,
        guidanceMode: "INSPIRATION",
        prompt,
        resultCount: 1,
        ...(typeof body.duration === "number" && body.duration > 0
          ? { durationSeconds: Math.round(body.duration) }
          : {}),
        storageRegion: "global",
      }),
    });
    if (!createRes.ok) {
      const text = await createRes.text().catch(() => "");
      return errorResponse(`Problembo music ${createRes.status}: ${text.slice(0, 200)}`, 502);
    }
    const { taskId } = (await createRes.json()) as { taskId?: string };
    if (!taskId) return errorResponse("Problembo не вернул taskId", 502);

    const { url } = await problemboWaitResult(creds, taskId, 24);
    const file = await fetch(url);
    if (!file.ok) return errorResponse(`Не удалось скачать трек (${file.status})`, 502);
    const mime = (file.headers.get("content-type") ?? "audio/mpeg").split(";")[0];
    return jsonResponse({ audio: dataUrlFor(mime, await file.arrayBuffer()) });
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : "Problembo music error", 502);
  }
}

/** TTS: OpenAI-совместимый POST {base}/audio/speech → data-URI MP3. */
async function handleTts(
  admin: Db,
  modelId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const row = await loadStudioModel(admin, "tts", modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) return errorResponse("Модель выключена админом (или провайдер не подключен)", 403);

  // Учетные данные: провайдера модель выбирает своей колонкой provider.
  const creds = resolveProvider(row.provider);
  if (!creds) return errorResponse("Ключ провайдера не настроен на сервере", 503);

  const input = typeof body.input === "string" ? body.input.slice(0, 3000) : "";
  if (!input.trim()) return errorResponse("input required", 400);
  // Голоса Venice названы иначе (af_sky, af_bella…): openAI-имена из UI
  // (alloy/onyx/…) не существуют и дают 400 — подменяем дефолтом.
  const wanted = typeof body.voice === "string" ? body.voice.trim() : "";
  const OPENAI_VOICES = new Set(["alloy", "echo", "fable", "onyx", "nova", "shimmer"]);
  const isOfox = /api\.ofox\.ai/.test(creds.baseUrl);
  let voice = isVenice(creds.baseUrl)
    ? wanted && !OPENAI_VOICES.has(wanted.toLowerCase())
      ? wanted
      : "af_sky"
    : wanted || "alloy";
  // Ofox принимает нативные голоса моделей и свои значения response_format:
  // ElevenLabs — id вида JBFqn…, Gemini TTS — имена вроде Kore и только wav.
  let responseFormat = "mp3";
  if (isOfox) {
    if (row.api_id.startsWith("elevenlabs/")) {
      voice = wanted && !OPENAI_VOICES.has(wanted.toLowerCase()) ? wanted : "JBFqnCBsd6RMkjVDRZzb";
      responseFormat = "mp3_44100_128";
    } else if (row.api_id.includes("-tts")) {
      voice = wanted && !OPENAI_VOICES.has(wanted.toLowerCase()) ? wanted : "Kore";
      responseFormat = "wav";
    }
  }

  const upstream = await fetch(`${creds.baseUrl}/audio/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
    body: JSON.stringify({ model: row.api_id, input, voice, response_format: responseFormat }),
  });

  if (!upstream.ok) {
    const text = await upstream.text().catch(() => "");
    return errorResponse(`Provider error ${upstream.status}: ${text.slice(0, 200)}`, 502);
  }

  const mime = upstream.headers.get("content-type") ?? "audio/mpeg";
  const audio = dataUrlFor(mime.split(";")[0], await upstream.arrayBuffer());
  return jsonResponse({ audio });
}

/* ───────────────────────── Venice: нативные медиа ───────────────────────── */

/**
 * У Venice свои пути (/image/generate, /image/edit, /video/*, /audio/*) и
 * всегда Bearer-ключ. Цены quote-моделей приходят в USD: пересчитываем в Y
 * по якорю формулы (1 Y = $0.04, 25 Y за $1) плюс наценка сайта.
 *
 * ⚠️ Наценка считается от РЕАЛЬНОЙ выручки за Y, а не от паритета $0.04.
 * Самый дешёвый Y, который мы продаём, — 300 Y на Pro: 840 ₽ −15% ≈ 2,37 ₽.
 * Из рубля выручки остаётся 90,5% (УСН 6% + эквайринг 3,5%), а себестоимость
 * приходит с FX и сбоями ×1,09 — то есть 1 Y = $0.04 хватает только при
 * множителе ≈ 1,35, а не 1,6/1,36/1,2 (те при 2,37 ₽ за Y давали 0,86 — видео
 * на Pro продавалось ниже себестоимости).
 *
 * 2.2 даёт: free ×1,52 · yume ×1,32 · pro ×1,20. Цена в Y одна для всех
 * тарифов: Pro платит меньше рублей потому, что его Y дешевле, а не потому,
 * что видит другой ценник. При правке держать синхронно с economy.ts.
 */
const Y_PER_USD = 25;
const QUOTE_MARKUP = 2.2;

/**
 * Сколько истории уходит модели. Клиент присылает весь диалог, и без обрезки
 * каждый ход оплачивается заново целиком: на 100-м сообщении вход уже в 10 раз
 * дороже первого, а квота «120 сообщений в день» превращается в неограниченный
 * счёт. RP-качество живёт в последних репликах, поэтому режем хвост.
 */
const CHAT_HISTORY_TURNS = 24;
const CHAT_HISTORY_CHARS = 12000;

/** Последние реплики истории в пределах бюджета символов. */
function trimHistory<T extends { role: unknown; content: string }>(turns: T[]): T[] {
  const tail = turns.slice(-CHAT_HISTORY_TURNS);
  const out: T[] = [];
  let chars = 0;
  for (let i = tail.length - 1; i >= 0; i -= 1) {
    const t = tail[i];
    if (out.length > 0 && chars + t.content.length > CHAT_HISTORY_CHARS) break;
    chars += t.content.length;
    out.unshift(t);
  }
  return out;
}

/** Соотношения, которые реально понимает /image/* у Venice. */
const VENICE_RATIOS = ["1:1", "3:2", "16:9", "21:9", "2:3", "9:16", "3:4", "4:3", "4:5"];

function isVenice(baseUrl: string): boolean {
  return /api\.venice\.ai/.test(baseUrl);
}

/**
 * Цена видео за секунду, USD: из живого прайса Ofox (модели /videos) и
 * ориентира Problembo. Нужна только для оценки до списания — точную сумму
 * всё равно платит владелец по факту, а ценник в Y считается с наценкой.
 */
const VIDEO_USD_PER_SECOND: Record<string, number> = {
  "ofox:alibaba/wan-3.0": 0.054,
  "ofox:alibaba/wan-3.0-prime": 0.064,
  "ofox:bytedance/seedance-2.0-fast": 0.06,
  "ofox:bytedance/seedance-2.5": 0.11,
  "problembo:wildclips_v4.6": 0.08,
  "problembo:wildclips_v4.5": 0.08,
  "problembo:wildclips_v4.4": 0.08,
  "problembo:wildclips_v4.6_long": 0.08,
  "problembo:framy_nsfw_v1.7": 0.09,
  "problembo:framy_nsfw_v1.8": 0.09,
  "problembo:framy_v2.0": 0.09,
  "problembo:grok-imagine-video-1.5": 0.07,
};

function videoUsdPerSecond(provider: string, apiId: string): number {
  return VIDEO_USD_PER_SECOND[`${provider}:${apiId}`] ?? (provider === "problembo" ? 0.08 : 0.11);
}

function usdToY(usd: number, plan = "free"): number {
  void plan; // цена в Y одна для всех тарифов — разница в цене Y, а не в ценнике
  return Math.max(1, Math.ceil(usd * Y_PER_USD * QUOTE_MARKUP));
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Провайдер вернул 402 / «insufficient balance»: это не единичный сбой
 * запроса, а общий флаг — помечаем ВСЕ его модели как down, чтобы пикер
 * не предлагал модели, которые гарантированно упадут. Health-крон
 * перепроверит их позже и снимет флаг, когда баланс пополнят.
 */
async function markProviderBillingDown(
  admin: Db,
  provider: string | null,
  message: string,
): Promise<void> {
  if (!/\b402\b|insufficient/i.test(message)) return;
  let query = admin.from("ai_models").update({
    health_status: "down",
    health_error: "баланс провайдера исчерпан",
    health_checked_at: new Date().toISOString(),
  });
  query = provider ? query.eq("provider", provider) : query.is("provider", null);
  const { error } = await query;
  if (error) console.error("markProviderBillingDown:", error.message);
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** "1024x1536" → "2:3"; null, если соотношение Venice не поддерживает. */
function aspectFor(w: number, h: number): string | null {
  if (!w || !h) return null;
  const g = gcd(w, h);
  const ratio = `${w / g}:${h / g}`;
  return VENICE_RATIOS.includes(ratio) ? ratio : null;
}

/**
 * POST к Venice. Провайдер строго валидирует поля: если модель не знает
 * параметр (например lyria не поддерживает duration_seconds), он отвечает
 * 400 «This model does not support X» — убираем X и повторяем один раз,
 * вместо того чтобы падать на каждого такого клиента.
 */
async function veniceFetch(
  creds: { apiKey: string; baseUrl: string },
  path: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  const body: Record<string, unknown> = { ...payload };
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${creds.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
      body: JSON.stringify(body),
    });
    if (res.ok) return res;
    const text = await res.text().catch(() => "");
    const unsupported = text.match(/does not support (\w+)/);
    if (res.status === 400 && unsupported && unsupported[1] in body) {
      delete body[unsupported[1]];
      continue;
    }
    throw new Error(`Venice ${path} → ${res.status}: ${text.slice(0, 300)}`);
  }
  throw new Error(`Venice ${path}: провайдер отклонил параметры запроса`);
}

/** base64 из JSON → data-URI (клиент показывает результат без CORS-боли). */
function veniceB64Image(b64: string, format: string | undefined): string {
  const mime = format === "webp" ? "image/webp" : format === "jpeg" ? "image/jpeg" : "image/png";
  return `data:${mime};base64,${b64}`;
}

/**
 * Генерация картинки: POST /image/generate. Пиксельные модели принимают
 * width/height (≤1280), тарифные — aspect_ratio + resolution (1K/2K/4K).
 * safe_mode по умолчанию false — фильтр Venice отключён решением владельца.
 */
async function veniceImageGenerate(
  creds: { apiKey: string; baseUrl: string },
  apiId: string,
  prompt: string,
  size: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const [w, h] = size.split("x").map(Number);
  const payload: Record<string, unknown> = {
    model: apiId,
    prompt,
    safe_mode: body.safeMode === true,
    format: "png",
  };
  if (typeof body.negativePrompt === "string" && body.negativePrompt.trim()) {
    payload.negative_prompt = body.negativePrompt.trim();
  }
  const ratio = aspectFor(w, h);
  if (w && h && w <= 1280 && h <= 1280) {
    payload.width = w;
    payload.height = h;
  } else if (ratio) {
    payload.aspect_ratio = ratio;
    payload.resolution = Math.max(w, h) >= 3000 ? "4K" : "2K";
  }

  const res = await veniceFetch(creds, "/image/generate", payload);
  const data = (await res.json().catch(() => null)) as
    | { images?: string[]; format?: string }
    | null;
  const b64 = data?.images?.[0];
  if (!b64) throw new Error("Venice не вернул картинку");
  return jsonResponse({ url: veniceB64Image(b64, data?.format) });
}

/** Правка по референсу: POST /image/edit (image = base64, data-URI или URL). */
async function veniceImageEdit(
  creds: { apiKey: string; baseUrl: string },
  apiId: string,
  prompt: string,
  referenceUrl: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const payload: Record<string, unknown> = {
    model: apiId,
    prompt,
    image: referenceUrl,
    safe_mode: body.safeMode === true,
  };
  if (typeof body.aspectRatio === "string" && body.aspectRatio) {
    payload.aspect_ratio = body.aspectRatio;
  }

  const res = await veniceFetch(creds, "/image/edit", payload);
  const mime = (res.headers.get("content-type") ?? "").split(";")[0];
  // Документация обещает бинарник, но на всякий случай понимаем и JSON.
  if (mime.startsWith("image/")) {
    return jsonResponse({ url: dataUrlFor(mime, await res.arrayBuffer()) });
  }
  const data = (await res.json().catch(() => null)) as
    | { images?: string[]; format?: string }
    | null;
  const b64 = data?.images?.[0];
  if (!b64) throw new Error("Venice не вернул картинку");
  return jsonResponse({ url: veniceB64Image(b64, data?.format) });
}

/**
 * Видео: quote → queue → retrieve (POST, поллинг раз в 5 c).
 * retrieve отдаёт бинарный mp4 — кладём его в приватный бакет user-uploads
 * и возвращаем signed URL на 7 дней: data-URI на видео раздул бы ответ.
 */
async function handleVeniceVideo(
  admin: Db,
  modelId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const row = await loadStudioModel(admin, "video", modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) return errorResponse("Модель выключена админом", 403);
  const creds = resolveProvider(row.provider);
  if (!creds) return errorResponse("Ключ провайдера не настроен на сервере", 503);

  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 4000) : "";
  if (!prompt.trim()) return errorResponse("prompt required", 400);
  const duration =
    typeof body.duration === "string" && /^(\d+s|auto)$/.test(body.duration) ? body.duration : "5s";
  const aspect =
    typeof body.aspectRatio === "string" && body.aspectRatio ? body.aspectRatio : "16:9";
  const referenceUrl =
    typeof body.referenceUrl === "string" && /^https?:\/\//.test(body.referenceUrl)
      ? body.referenceUrl
      : null;

  try {
    const queueRes = await veniceFetch(creds, "/video/queue", {
      model: row.api_id,
      prompt,
      duration,
      aspect_ratio: aspect,
      ...(referenceUrl ? { image_url: referenceUrl } : {}),
    });
    const queued = (await queueRes.json()) as { queue_id?: string; download_url?: string };
    const queueId = queued.queue_id;
    if (!queueId) throw new Error("Venice не вернул queue_id");

    // Поллинг: 5 c × 45 ≈ 3.5 минуты (idle-лимит edge-функции).
    for (let attempt = 0; attempt < 45; attempt++) {
      await sleep(5000);
      const res = await veniceFetch(creds, "/video/retrieve", {
        model: row.api_id,
        queue_id: queueId,
      });
      const mime = (res.headers.get("content-type") ?? "").split(";")[0];
      if (mime.startsWith("video/")) {
        return jsonResponse({ url: await storeVideo(await res.arrayBuffer(), mime) });
      }
      const state = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      if (state.status === "COMPLETED") {
        if (!queued.download_url) throw new Error("Видео готово, но провайдер не дал ссылку");
        const file = await fetch(queued.download_url);
        if (!file.ok) throw new Error(`Не удалось скачать видео (${file.status})`);
        const outMime = (file.headers.get("content-type") ?? "video/mp4").split(";")[0];
        return jsonResponse({ url: await storeVideo(await file.arrayBuffer(), outMime) });
      }
      if (state.status && state.status !== "PROCESSING" && state.status !== "QUEUED") {
        throw new Error(`Venice: ${state.status} ${state.error ?? ""}`.trim());
      }
    }
    return errorResponse("Видео не досчиталось за отведённое время — запусти ещё раз", 504);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Venice video error";
    await markProviderBillingDown(admin, row.provider, message);
    return errorResponse(message, 502);
  }
}

/** mp4 → R2 (закрытый бакет, если задан), наружу — подписанная ссылка на 7 дней. */
async function storeVideo(bytes: ArrayBuffer, mime: string): Promise<string> {
  const path = `ai-videos/${crypto.randomUUID()}.mp4`;
  await r2Put(path, new Uint8Array(bytes), mime);
  return r2SignedUrl(path, 60 * 60 * 24 * 7);
}

/**
 * Музыка и звуковые эффекты: /audio/quote → /audio/queue → /audio/retrieve.
 * Результат небольшой (mp3/wav), поэтому отдаём data-URI как и TTS.
 */
async function handleVeniceAudio(
  admin: Db,
  kind: string,
  modelId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const row = await loadStudioModel(admin, kind, modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) return errorResponse("Модель выключена админом", 403);
  const creds = resolveProvider(row.provider);
  if (!creds) return errorResponse("Ключ провайдера не настроен на сервере", 503);

  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 2000) : "";
  if (!prompt.trim()) return errorResponse("prompt required", 400);
  const duration = typeof body.duration === "number" && body.duration > 0 ? body.duration : null;

  try {
    const queueRes = await veniceFetch(creds, "/audio/queue", {
      model: row.api_id,
      prompt,
      ...(duration ? { duration_seconds: duration } : {}),
    });
    const queued = (await queueRes.json()) as { queue_id?: string };
    const queueId = queued.queue_id;
    if (!queueId) throw new Error("Venice не вернул queue_id");

    for (let attempt = 0; attempt < 36; attempt++) {
      await sleep(4000);
      const res = await veniceFetch(creds, "/audio/retrieve", {
        model: row.api_id,
        queue_id: queueId,
        delete_media_on_completion: true,
      });
      const mime = (res.headers.get("content-type") ?? "").split(";")[0];
      if (mime.startsWith("audio/") || mime.startsWith("application/octet")) {
        return jsonResponse({ audio: dataUrlFor(mime, await res.arrayBuffer()) });
      }
      const state = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      if (state.status && state.status !== "PROCESSING" && state.status !== "QUEUED") {
        throw new Error(`Venice: ${state.status} ${state.error ?? ""}`.trim());
      }
    }
    return errorResponse("Аудио не досчиталось за отведённое время — запусти ещё раз", 504);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Venice audio error";
    await markProviderBillingDown(admin, row.provider, message);
    return errorResponse(message, 502);
  }
}

/**
 * Цена quote-модели ДО списания: /video/quote и /audio/quote у Venice
 * считают в USD по длительности/символам. Курс — 1 Y = $0.04 плюс наценка
 * сайта (см. QUOTE_MARKUP).
 */
async function handleEstimate(
  admin: Db,
  body: Record<string, unknown>,
): Promise<Response> {
  const modelKind = typeof body.modelKind === "string" ? body.modelKind : "";
  const modelId = typeof body.modelId === "string" ? body.modelId : "";
  if (!modelKind || !modelId) return errorResponse("modelKind и modelId обязательны", 400);

  const row = await loadStudioModel(admin, modelKind, modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) return errorResponse("Модель выключена админом", 403);
  const creds = resolveProvider(row.provider);
  if (!creds) return errorResponse("Ключ провайдера не настроен на сервере", 503);
  if (!isVenice(creds.baseUrl)) {
    // Ofox/Problembo не дают quote-эндпоинт: считаем по прайсу «за секунду»/
    // «за трек» с той же наценкой, что и Venice, чтобы UI не показывал 0 Y.
    const seconds = Math.min(
      20,
      Math.max(1, Number.parseInt(String(body.duration ?? "5"), 10) || 5),
    );
    const usd =
      modelKind === "video"
        ? videoUsdPerSecond(row.provider ?? "", row.api_id) * seconds
        : modelKind === "music" || modelKind === "sfx"
          ? 0.08
          : 0;
    if (usd <= 0) return errorResponse("Оценка цены для этого вида не поддерживается", 501);
    const plan = typeof body.plan === "string" ? body.plan : "free";
    return jsonResponse({ usd, y: usdToY(usd, plan), plan });
  }

  try {
    let payload: Record<string, unknown>;
    if (modelKind === "video") {
      payload = {
        model: row.api_id,
        duration: typeof body.duration === "string" ? body.duration : "5s",
        aspect_ratio: typeof body.aspectRatio === "string" ? body.aspectRatio : "16:9",
      };
    } else if (modelKind === "tts") {
      const characters = typeof body.characters === "number" ? body.characters : 200;
      payload = { model: row.api_id, character_count: Math.max(1, Math.round(characters)) };
    } else {
      payload = {
        model: row.api_id,
        duration_seconds: typeof body.duration === "number" && body.duration > 0 ? body.duration : 15,
      };
    }

    const res = await veniceFetch(creds, modelKind === "video" ? "/video/quote" : "/audio/quote", payload);
    const quote = (await res.json().catch(() => ({}))) as { quote?: number | string };
    const usd = Number(quote.quote ?? 0);
    if (!Number.isFinite(usd) || usd <= 0) throw new Error("Провайдер не вернул цену");
    const plan = typeof body.plan === "string" ? body.plan : "free";
    return jsonResponse({ usd, y: usdToY(usd, plan), plan });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Venice quote error";
    await markProviderBillingDown(admin, row.provider, message);
    return errorResponse(message, 502);
  }
}
