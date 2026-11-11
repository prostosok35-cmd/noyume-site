import { createClient } from "npm:@supabase/supabase-js@2.57.4";

/**
 * wallet-api — единственный путь к серверному кошельку Y и квоте сообщений.
 *
 * Клиент не читает и не пишет user_wallets напрямую (RLS без политик), а
 * зовёт этот endpoint. Паспорт — x-device-key, как в ai-proxy и user_chats.
 * Все суммы, цены моделей и размеры паков проверяются в SQL-функциях
 * (wallet_*), поэтому правка localStorage больше ничего не даёт.
 *
 * GET  → снимок кошелька.
 * POST → { action, ... }:
 *   claim · spend · refund · spend-chat · refund-chat · buy-chat
 *   set-plan / reset — только с заголовком x-admin-password = ADMIN_PASSWORD.
 *
 * Цену сообщения и число единиц считает SQL по api_id модели; клиент
 * присылает только api_id, а на возврат — квитанцию spendId.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-device-key, x-admin-password",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const DEVICE_KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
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

/** Тот же барьер, что у ai-proxy: только браузерная страница сайта. */
function calledFromSite(req: Request): boolean {
  const origin = req.headers.get("origin") ?? "";
  const referer = req.headers.get("referer") ?? "";
  const target = origin || referer;
  if (!target) return false;
  const host = hostOf(target);
  if (!host) return false;
  const hostname = host.split(":")[0];
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0") return true;
  const allow = allowedOrigins();
  if (allow.length === 0) return true;
  return allow.some((entry) => {
    const entryHost = hostOf(entry) ?? entry.toLowerCase();
    return entryHost === host || entryHost === hostname;
  });
}

function deviceOf(req: Request): string | null {
  const device = (req.headers.get("x-device-key") ?? "").trim();
  return DEVICE_KEY_RE.test(device) ? device : null;
}

function isAdmin(req: Request): boolean {
  // Пароль идёт отдельным заголовком, чтобы Authorization оставался anon-ключом
  // и gateway edge-функций не пытался разбирать пароль как JWT.
  const password = Deno.env.get("ADMIN_PASSWORD");
  const given = req.headers.get("x-admin-password") ?? "";
  return Boolean(password) && given === password;
}

/** Строгая проверка целого числа из JSON (никаких строк и дробей). */
function intArg(value: unknown, min = 0): number | null {
  const n = typeof value === "number" ? value : Number.NaN;
  return Number.isInteger(n) && n >= min ? n : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  if (!calledFromSite(req)) {
    return errorResponse(
      "Кошелёк доступен только со страниц сайта. Домен добавь в секрет ALLOWED_ORIGINS.",
      403,
    );
  }
  const device = deviceOf(req);
  if (!device) return errorResponse("Нужен заголовок x-device-key (паспорт устройства).", 400);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  try {
    if (req.method === "GET") {
      const { data, error } = await admin.rpc("wallet_snapshot", { p_device: device });
      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ wallet: data });
    }

    if (req.method !== "POST") return errorResponse("Method not allowed", 405);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    // Тариф и сброс меняют лимиты, поэтому только админ.
    if (action === "set-plan" || action === "reset") {
      if (!isAdmin(req)) return errorResponse("Только для админа", 403);
      if (action === "set-plan") {
        const plan = typeof body.plan === "string" ? body.plan : "";
        const { data, error } = await admin.rpc("wallet_set_plan", {
          p_device: device,
          p_plan: plan,
        });
        if (error) return errorResponse(error.message, 500);
        return jsonResponse(data as Record<string, unknown>);
      }
      const { data, error } = await admin.rpc("wallet_reset", { p_device: device });
      if (error) return errorResponse(error.message, 500);
      return jsonResponse(data as Record<string, unknown>);
    }

    switch (action) {
      case "claim": {
        const { data, error } = await admin.rpc("wallet_claim", { p_device: device });
        if (error) return errorResponse(error.message, 500);
        return jsonResponse(data as Record<string, unknown>);
      }
      case "spend": {
        const amount = intArg(body.amount, 1);
        if (amount === null) return errorResponse("amount должен быть целым > 0", 400);
        const reason = typeof body.reason === "string" ? body.reason.slice(0, 200) : "";
        const { data, error } = await admin.rpc("wallet_spend", {
          p_device: device,
          p_amount: amount,
          p_reason: reason,
        });
        if (error) return errorResponse(error.message, 500);
        return jsonResponse(data as Record<string, unknown>);
      }
      case "refund": {
        // Только квитанция списания: сумму возврата сервер берёт из БД.
        const spendId = intArg(body.spendId, 1);
        if (spendId === null) return errorResponse("spendId обязателен", 400);
        const reason = typeof body.reason === "string" ? body.reason.slice(0, 200) : "";
        const { data, error } = await admin.rpc("wallet_refund", {
          p_device: device,
          p_spend_id: spendId,
          p_reason: reason,
        });
        if (error) return errorResponse(error.message, 500);
        return jsonResponse(data as Record<string, unknown>);
      }
      case "spend-chat": {
        // Совместимость со старым бандлом: раньше он списывал сообщение здесь.
        // Теперь это делает ai-proxy, поэтому здесь выдаём нулевую квитанцию —
        // иначе старая вкладка спишет дважды (wallet-api + ai-proxy). Реальное
        // списание произойдёт в прокси; повторный refund такой квитанции
        // ничего не меняет (units/cost_y/from_* равны нулю).
        const apiId = typeof body.apiId === "string" ? body.apiId.slice(0, 120) : "";
        if (!apiId) return errorResponse("apiId обязателен", 400);
        const { data: receipt, error: receiptError } = await admin
          .from("wallet_chat_spends")
          .insert({ device_key: device, units: 0, cost_y: 0, from_week: 0, from_paid: 0 })
          .select("id")
          .single();
        if (receiptError) return errorResponse(receiptError.message, 500);
        const { data: snapshot, error: snapshotError } = await admin.rpc("wallet_snapshot", {
          p_device: device,
        });
        if (snapshotError) return errorResponse(snapshotError.message, 500);
        return jsonResponse({
          ok: true,
          spendId: Number((receipt as { id?: number } | null)?.id) || 0,
          costY: 0,
          units: 0,
          fromWeek: 0,
          fromPaid: 0,
          snapshot,
        });
      }
      case "refund-chat": {
        const spendId = intArg(body.spendId, 1);
        if (spendId === null) return errorResponse("spendId обязателен", 400);
        const { data, error } = await admin.rpc("wallet_refund_chat", {
          p_device: device,
          p_spend_id: spendId,
        });
        if (error) return errorResponse(error.message, 500);
        return jsonResponse(data as Record<string, unknown>);
      }
      case "buy-chat": {
        const pack = typeof body.pack === "string" ? body.pack : "";
        const { data, error } = await admin.rpc("wallet_buy_chat", {
          p_device: device,
          p_pack: pack,
        });
        if (error) return errorResponse(error.message, 500);
        return jsonResponse(data as Record<string, unknown>);
      }
      default:
        return errorResponse("Неизвестное действие", 400);
    }
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : "Unexpected error", 500);
  }
});
