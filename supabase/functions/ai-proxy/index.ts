import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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
 *  POST (anon) kind='tts'     { modelId, input, voice? }   → { audio } (data-URI)
 *  PUT  (Bearer ADMIN_PASSWORD) { systemPrompt, allowedModels } — настройки
 *
 * Секреты (Dashboard → Edge Functions → Secrets):
 *   AI_API_KEY     — ключ провайдера (обязателен для POST)
 *   AI_BASE_URL    — OpenAI-совместимый base URL (vibecode.moe: /v1)
 *   ADMIN_PASSWORD — как в admin-api
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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
 * Промпт персонажа лежит в chat_characters и уходит в LLM только отсюда;
 * клиент передаёт characterId (не промпт). PROMPT-двухслойность:
 * persona персонажа > общая персона из ai_settings.
 */
async function loadCharacterPrompt(
  admin: ReturnType<typeof createClient>,
  characterId: string,
): Promise<string | null> {
  const { data, error } = await admin
    .from("chat_characters")
    .select("system_prompt")
    .eq("id", characterId)
    .maybeSingle();
  if (error) return null;
  const prompt = (data as { system_prompt?: string } | null)?.system_prompt ?? "";
  return prompt || null;
}

async function loadSettings(admin: ReturnType<typeof createClient>) {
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
}

/** Модель студийной генерации: таблицу ai_models правит админ, код не трогаем. */
async function loadStudioModel(
  admin: ReturnType<typeof createClient>,
  kind: string,
  apiId: string,
): Promise<StudioModelRow | null> {
  const { data, error } = await admin
    .from("ai_models")
    .select("api_id, display_label, active")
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
          systemPrompt: settings.systemPrompt,
          allowedModels: settings.allowedModels,
        });
      }
      return jsonResponse({ models: settings.allowedModels });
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
      const apiKey = Deno.env.get("AI_API_KEY");
      if (!apiKey) return errorResponse("AI not configured on server yet", 503);
      const baseUrl = (Deno.env.get("AI_BASE_URL") ?? "https://api.venice.ai/api/v1").replace(/\/+$/, "");

      const body = await req.json();
      const kind = typeof body.kind === "string" ? body.kind : "chat";
      const modelId = typeof body.modelId === "string" ? body.modelId : "";
      if (!modelId) return errorResponse("modelId required", 400);

      if (kind === "image" || kind === "image-edit") {
        return await handleImage(admin, apiKey, baseUrl, kind, modelId, body);
      }
      if (kind === "tts") {
        return await handleTts(admin, apiKey, baseUrl, modelId, body);
      }
      if (kind === "video") {
        return errorResponse(
          "Видео-провайдер ещё не подключен: модель можно добавить в админке, когда API будет подтверждён",
          503,
        );
      }

      const messages = Array.isArray(body.messages) ? body.messages : null;
      if (!messages) return errorResponse("messages required", 400);

      // Модель чата из ai_models допускается наравне с ai_settings-белым списком
      const studioChat = await loadStudioModel(admin, "chat", modelId);
      const settings = await loadSettings(admin);
      if (!studioChat?.active && !isModelAllowed(settings.allowedModels, modelId)) {
        return errorResponse("Model is not allowed", 403);
      }

      // Персона персонажа (если выбран чат-персонаж) вместо общей персоны.
      let effectiveSystem = settings.systemPrompt;
      if (typeof body.characterId === "string" && body.characterId) {
        const charPrompt = await loadCharacterPrompt(admin, body.characterId);
        if (charPrompt) effectiveSystem = charPrompt;
      }

      // В провайдера уходит ТОЛЬКО реальный id модели, а не алиас-имя.

      // Системный промпт — только на сервере; клиент присылает user/assistant.
      const serverSystem =
        (typeof body.systemId === "string" && SERVER_PROMPTS[body.systemId]) || effectiveSystem;
      const payloadMessages = [
        ...(serverSystem ? [{ role: "system", content: serverSystem }] : []),
        ...messages
          .filter(
            (m: Record<string, unknown>) =>
              m && typeof m.content === "string" && (m.role === "user" || m.role === "assistant"),
          )
          .map((m: Record<string, unknown>) => ({ role: m.role, content: m.content })),
      ];

      const upstream = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: realModelId(modelId),
          messages: payloadMessages,
          temperature: typeof body.temperature === "number" ? body.temperature : 0.9,
          max_tokens: typeof body.maxTokens === "number" ? body.maxTokens : 600,
          stream: false,
        }),
      });

      if (!upstream.ok) {
        const text = await upstream.text().catch(() => "");
        return errorResponse(`Provider error ${upstream.status}: ${text.slice(0, 200)}`, 502);
      }

      const data = await upstream.json();
      const content: string | undefined = data?.choices?.[0]?.message?.content;
      if (!content) return errorResponse("Empty response from provider", 502);
      return jsonResponse({ content: content.trim() });
    }      return errorResponse("Method not allowed", 405);
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : "Unexpected error", 500);
  }
});

/** Генерация картинки: OpenAI-совместимый POST {base}/images/generations. */
async function handleImage(
  admin: ReturnType<typeof createClient>,
  apiKey: string,
  baseUrl: string,
  kind: string,
  modelId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const row = await loadStudioModel(admin, kind, modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) {
    return errorResponse("Модель выключена админом (или провайдер не подключен)", 403);
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 6000) : "";
  if (!prompt.trim()) return errorResponse("prompt required", 400);
  const size =
    typeof body.size === "string" && /^\d+x\d+$/.test(body.size) ? body.size : "1024x1024";
  const referenceUrl = typeof body.referenceUrl === "string" ? body.referenceUrl : null;

  // image-edit: OpenAI-совместимых провайдеров звут через /images/edits;
  // у vibecode.moe это /images/edits, но нужен multipart с файлом — пока
  // запрещаем без референса и используем формат /images/generations.
  if (kind === "image-edit") return errorResponse("image-edit пока не подключен", 501);
  if (referenceUrl) return errorResponse("referenceUrl поддерживает только image-edit", 400);

  const upstream = await fetch(`${baseUrl}/images/generations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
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
      const imgRes = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } });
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

/** TTS: OpenAI-совместимый POST {base}/audio/speech → data-URI MP3. */
async function handleTts(
  admin: ReturnType<typeof createClient>,
  apiKey: string,
  baseUrl: string,
  modelId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const row = await loadStudioModel(admin, "tts", modelId);
  if (!row) return errorResponse("Model is not allowed", 403);
  if (!row.active) return errorResponse("Модель выключена админом (или провайдер не подключен)", 403);

  const input = typeof body.input === "string" ? body.input.slice(0, 3000) : "";
  if (!input.trim()) return errorResponse("input required", 400);
  const voice = typeof body.voice === "string" && body.voice ? body.voice : "alloy";

  const upstream = await fetch(`${baseUrl}/audio/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: row.api_id, input, voice, response_format: "mp3" }),
  });

  if (!upstream.ok) {
    const text = await upstream.text().catch(() => "");
    return errorResponse(`Provider error ${upstream.status}: ${text.slice(0, 200)}`, 502);
  }

  const mime = upstream.headers.get("content-type") ?? "audio/mpeg";
  const audio = dataUrlFor(mime.split(";")[0], await upstream.arrayBuffer());
  return jsonResponse({ audio });
}
