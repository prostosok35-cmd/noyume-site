import { createClient } from "npm:@supabase/supabase-js@2.57.4";

/**
 * ai-health — фоновая проверка моделей провайдера.
 *
 * GET / POST (без ключей, либо Bearer ADMIN_PASSWORD для запуска вручную):
 *   1) читает активные модели из ai_models,
 *   2) стучится к провайдеру мини-запросом (1 токен),
 *   3) пишет health_status ok|down + health_error + health_checked_at.
 * Раз в 3 часа дергает pg_cron (SQL ниже). Ответ: { checked, results }.
 *
 * Секреты: AI_API_KEY, AI_BASE_URL (дефолтный провайдер),
 * AI_PROVIDERS_JSON — карта доппровайдеров (как в ai-proxy).
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface AiModelRow {
  id: string;
  kind: string;
  api_id: string;
  display_label: string;
  active: boolean;
  provider: string | null;
  health_status: string | null;
  health_checked_at: string | null;
  health_error: string | null;
}

/**
 * Учетные данные провайдера: та же логика, что в ai-proxy —
 * карта AI_PROVIDERS_JSON (имя → base_url + имя_секрета_ключа),
 * вне карты — дефолтные AI_API_KEY/AI_BASE_URL.
 */
function resolveProvider(provider: string | null): { apiKey: string; baseUrl: string } | null {
  const defaultKey = Deno.env.get("AI_API_KEY");
  const raw = Deno.env.get("AI_PROVIDERS_JSON");
  let map: Record<string, { base_url?: string; key_env?: string }> = {};
  if (raw) {
    try {
      map = JSON.parse(raw) as typeof map;
    } catch {
      /* битый JSON — дефолтный провайдер */
    }
  }
  const entry = provider ? map[provider] : undefined;
  if (!entry) {
    // Venice — второй провайдер с собственным секретом (как в ai-proxy).
    if (provider === "venice") {
      const veniceKey = Deno.env.get("VENICE_API_KEY") ?? defaultKey;
      return veniceKey
        ? { apiKey: veniceKey, baseUrl: "https://api.venice.ai/api/v1" }
        : null;
    }
    // Ofox — OpenAI-совместимый шлюз со своим ключом.
    if (provider === "ofox") {
      const ofoxKey = Deno.env.get("OFOX_API_KEY");
      return ofoxKey ? { apiKey: ofoxKey, baseUrl: "https://api.ofox.ai/v1" } : null;
    }
    // Problembo — только картинки, ключ pbo_pat_ из PROBLEMBO_API_TOKEN.
    if (provider === "problembo") {
      const pboKey = Deno.env.get("PROBLEMBO_API_TOKEN");
      return pboKey
        ? { apiKey: pboKey, baseUrl: "https://problembo.com/apis/v1/client" }
        : null;
    }
    return defaultKey
      ? {
          apiKey: defaultKey,
          baseUrl: (Deno.env.get("AI_BASE_URL") ?? "https://api.venice.ai/api/v1").replace(/\/+$/, ""),
        }
      : null;
  }
  const key = entry.key_env ? Deno.env.get(entry.key_env) : undefined;
  if (!key) return null;
  return { apiKey: key, baseUrl: (entry.base_url ?? "").replace(/\/+$/, "") };
}

/** Мини-запрос к провайдеру: chat — 1 токен, image — самый дешёвый prompt. */
async function probeModel(
  apiKey: string,
  baseUrl: string,
  kind: string,
  apiId: string,
): Promise<{ ok: boolean; error: string | null }> {
  const base = baseUrl.replace(/\/+$/, "");
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` };

  // Ofox: каталог /models публичный и бесплатный, у моделей префикс
  // провайдера (openai/gpt-6-luna) — сверяем точный id.
  if (/api\.ofox\.ai/.test(base)) {
    try {
      const res = await fetch(`${base}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return { ok: false, error: `provider ${res.status}` };
      const body = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
      const ids = (body?.data ?? []).map((m) => m.id);
      return ids.includes(apiId)
        ? { ok: true, error: null }
        : { ok: false, error: "модели нет в каталоге Ofox" };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "network error" };
    }
  }

  // Problembo: генерационные эндпоинты платные, поэтому health — наличие
  // модели в ПУБЛИЧНОМ каталоге своего вида. У музыки каталога нет, для неё
  // проверяем, что контракт music-generation вообще опубликован.
  if (/problembo\.com/.test(base)) {
    try {
      if (kind === "music" || kind === "sfx" || kind === "tts") {
        const res = await fetch(
          "https://problembo.com/apis/v1/client/api-contracts/music-generation",
          { signal: AbortSignal.timeout(15_000) },
        );
        return res.ok
          ? { ok: true, error: null }
          : { ok: false, error: `provider ${res.status}` };
      }
      const catalog = kind === "video" ? "video-gen" : "image-gen";
      const res = await fetch(`https://problembo.com/api/v1/${catalog}/catalog?locale=ru`, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return { ok: false, error: `provider ${res.status}` };
      const body = (await res.json().catch(() => null)) as { models?: Array<{ id?: string }> } | null;
      const ids = (body?.models ?? []).map((m) => m.id);
      return ids.includes(apiId)
        ? { ok: true, error: null }
        : { ok: false, error: `модели нет в каталоге Problembo (${catalog})` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "network error" };
    }
  }

  // Venice: проверяем наличие модели в каталоге (/models?type=all) — это
  // бесплатно и работает для ВСЕХ видов (текст/картинки/видео/музыка/TTS).
  // Генерационные эндпоинты в health-пробе стоили бы денег провайдера.
  if (/api\.venice\.ai/.test(base)) {
    try {
      const res = await fetch(`${base}/models?type=all`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return { ok: false, error: `provider ${res.status}` };
      const body = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
      const ids = (body?.data ?? []).map((m) => m.id);
      return ids.includes(apiId)
        ? { ok: true, error: null }
        : { ok: false, error: "модели нет в каталоге провайдера" };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "network error" };
    }
  }

  let url = `${base}/chat/completions`;
  let payload: Record<string, unknown> = {
    model: apiId,
    messages: [{ role: "user", content: "ping" }],
    max_tokens: 1,
    temperature: 0,
  };
  if (kind === "image") {
    url = `${base}/images/generations`;
    payload = { model: apiId, prompt: "ping", size: "256x256", n: 1 };
  } else if (kind === "tts") {
    url = `${base}/audio/speech`;
    payload = { model: apiId, input: "ping", response_format: "mp3", voice: "alloy" };
  }

  // Chat отвечает за секунды; image/tts могут генерировать до минуты,
  // поэтому таймаут зависит от типа модели. maxDuration у ai-health — 60с за вызов
  // одной модели, суммарно функция может работать несколько минут (крон не спешит).
  const timeoutMs = kind === "chat" ? 15_000 : 120_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    // 4xx от провайдера по нашей «пингу» ≠ модель мёртва: 400 по содержимому
    // значит «endpoint жив, запрос отвергнут по правилам» — считаем ok,
    // но 401/403/404/5xx — реальные признаки «модели нет / недоступна».
    if (res.status === 400 || res.status === 422) return { ok: true, error: null };
    if (res.ok) return { ok: true, error: null };
    return { ok: false, error: `provider ${res.status}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "network error" };
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const { data, error: fetchError } = await admin
    .from("ai_models")
    .select("id, kind, api_id, display_label, active, provider, health_status, health_checked_at, health_error")
    .order("kind", { ascending: true });
  if (fetchError) return jsonResponse({ error: fetchError.message }, 500);

  // Защита от накрутки: проверка image-моделей стоит денег провайдера.
  // Анонимный запуск (крон) — не чаще раза в 30 минут; админ со своим
  // паролем (кнопка «Проверить сейчас») может запускать вручную когда угодно.
  const adminPassword = Deno.env.get("ADMIN_PASSWORD");
  const isAdmin = Boolean(adminPassword) &&
    (req.headers.get("Authorization") ?? "") === `Bearer ${adminPassword}`;
  if (!isAdmin) {
    // 1) Автопроверку можно выключить в админке (ai_settings.auto_check) —
    //    крон-запуски останавливаются, ручная кнопка продолжает работать.
    const { data: settings } = await admin
      .from("ai_settings")
      .select("auto_check")
      .eq("id", true)
      .maybeSingle();
    if ((settings as { auto_check?: boolean } | null)?.auto_check === false) {
      return jsonResponse({ skipped: true, reason: "автопроверка выключена админом" });
    }
    // 2) Не чаще раза в 30 минут (проверка image-моделей стоит денег провайдера).
    const { data: lastCheck } = await admin
      .from("ai_models")
      .select("health_checked_at")
      .not("health_checked_at", "is", null)
      .order("health_checked_at", { ascending: false })
      .limit(1);
    const last = (lastCheck as Array<{ health_checked_at: string }> | null)?.[0]?.health_checked_at;
    if (last) {
      const ageMs = Date.now() - new Date(last).getTime();
      if (ageMs < 30 * 60 * 1000) {
        return jsonResponse({ skipped: true, reason: "последняя проверка меньше 30 минут назад", lastCheckAt: last });
      }
    }
  }

  const rows = (data ?? []) as AiModelRow[];
  const results: Record<string, { status: "ok" | "down"; error: string | null }> = {};

  // Проверяем ТОЛЬКО активные модели и ПАРАЛЛЕЛЬНО — иначе лимит функции
  // (idle 150s) не выдерживает проверку image-моделей по очереди.
  const active = rows.filter((r) => r.active);
  await Promise.all(
    active.map(async (r) => {
      // Каждая модель проверяется на СВОЁМ провайдере (карта AI_PROVIDERS_JSON
      // или дефолт AI_API_KEY/AI_BASE_URL) — провайдер без ключа = down.
      const creds = resolveProvider(r.provider);
      if (!creds) {
        results[r.api_id] = { status: "down", error: "ключ провайдера не настроен" };
        await admin
          .from("ai_models")
          .update({
            health_status: "down",
            health_error: "ключ провайдера не настроен",
            health_checked_at: new Date().toISOString(),
          })
          .eq("id", r.id);
        return;
      }
      const probe = await probeModel(creds.apiKey, creds.baseUrl, r.kind, r.api_id);
      // Свежий флаг «баланс провайдера исчерпан» (его ставит ai-proxy на 402)
      // сильнее каталога: модель есть в /models, но сгенерировать нельзя.
      // Через 6 часов флаг устаревает — баланс могли пополнить, даём шансу.
      // Админская кнопка «Проверить сейчас» снимает флаг сразу: это ручной
      // способ разбудить модели после пополнения баланса у провайдера.
      const billingFresh = !isAdmin &&
        r.health_error === "баланс провайдера исчерпан" &&
        Boolean(r.health_checked_at) &&
        Date.now() - new Date(r.health_checked_at!).getTime() < 6 * 60 * 60 * 1000;
      const status: "ok" | "down" = probe.ok && !billingFresh ? "ok" : "down";
      const error = billingFresh ? "баланс провайдера исчерпан" : probe.error;
      results[r.api_id] = { status, error };
      const { error: updErr } = await admin
        .from("ai_models")
        .update({
          health_status: status,
          health_error: error,
          health_checked_at: new Date().toISOString(),
        })
        .eq("id", r.id);
      if (updErr) results[r.api_id] = { status, error: `${error ?? ""} / DB: ${updErr.message}` };
    }),
  );

  return jsonResponse({ checked: Object.keys(results).length, results, at: new Date().toISOString() });
});
