import { createClient } from "npm:@supabase/supabase-js@2.57.4";

/**
 * wallet-api — единственный путь к серверному кошельку Y и суточной
 * квоте чата.
 *
 * Клиент не читает и не пишет user_wallets напрямую (RLS без политик), а
 * зовёт этот endpoint. Паспорт — x-device-key, как в ai-proxy и user_chats.
 * Все суммы, цены моделей и размеры паков проверяются в SQL-функциях
 * (wallet_*), поэтому правка localStorage больше ничего не даёт.
 *
 * GET  → снимок кошелька.
 * POST → { action, ... }:
 *   claim · buy-chat · spend-chat (нулевая квитанция старого бандла)
 *   set-plan / reset — только с заголовком x-admin-password = ADMIN_PASSWORD.
 *
 * buy-chat продаёт пак Y чата за Y генерации: оплата рублями ещё не
 * подключена, поэтому пак — обмен внутри кошелька, а не касса.
 *
 * Платные генерации и возвраты сюда больше не ходят: их делает ai-proxy
 * сервисным ключом через wallet_spend_amount / wallet_refund. Клиентский
 * refund удалён — иначе успешную генерацию можно было вернуть по spendId.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-device-key, x-admin-password",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const DEVICE_KEY_RE = /^dk_[A-Za-z0-9_-]{8,120}$/;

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

const OWN_DOMAIN = "noyume.ru";
const DEV_ORIGINS_ENABLED = Deno.env.get("ALLOW_DEV_ORIGINS") === "1";

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0";
}

function isOwnHost(hostname: string): boolean {
  return hostname === OWN_DOMAIN || hostname.endsWith(`.${OWN_DOMAIN}`);
}

/**
 * Тот же барьер, что у ai-proxy: только https-страница своего домена
 * (или ALLOWED_ORIGINS). Localhost — только при ALLOW_DEV_ORIGINS=1.
 */
function calledFromSite(req: Request): boolean {
  const origin = req.headers.get("origin") ?? "";
  const referer = req.headers.get("referer") ?? "";
  const target = origin || referer;
  if (!target) return false;
  let url: URL;
  try {
    url = new URL(target);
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

function isAdmin(req: Request): boolean {
  // Пароль идёт отдельным заголовком, чтобы Authorization оставался anon-ключом
  // и gateway edge-функций не пытался разбирать пароль как JWT.
  const password = Deno.env.get("ADMIN_PASSWORD");
  const given = req.headers.get("x-admin-password") ?? "";
  return Boolean(password) && given === password;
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
  const adminAccess = isAdmin(req);

  /** Не даёт новому устройству создать кошелёк сверх IP/дневного лимита. */
  const guardBootstrap = async (): Promise<Response | null> => {
    if (adminAccess) return null;
    const ip = clientIp(req);
    if (!ip) return errorResponse("Не удалось определить IP для создания кошелька.", 400);
    const { data, error } = await admin.rpc("wallet_guard_bootstrap", {
      p_device: device,
      p_ip: ip,
    });
    if (error) {
      console.error("wallet_guard_bootstrap:", error.message);
      return errorResponse(
        "Лимит кошельков недоступен: примените миграцию 20261114150000_wallet_bootstrap_limits.sql.",
        503,
      );
    }
    const row = (Array.isArray(data) ? data[0] : data) as
      | { ok?: boolean; reason?: string }
      | null;
    if (row?.ok === true) return null;
    const reason = row?.reason;
    const message = reason === "global_limit"
      ? "Дневной лимит новых кошельков исчерпан. Попробуй завтра."
      : reason === "ip_limit"
        ? "Слишком много новых кошельков с этого адреса. Попробуй позже."
        : "Не удалось создать кошелёк. Попробуй позже.";
    return jsonResponse(
      { error: message, code: "wallet_bootstrap_limit", reason: reason ?? null },
      reason === "no_ip" || reason === "bad_device" ? 400 : 429,
    );
  };

  try {
    if (req.method === "GET") {
      const denied = await guardBootstrap();
      if (denied) return denied;
      const { data, error } = await admin.rpc("wallet_snapshot", { p_device: device });
      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ wallet: data });
    }

    if (req.method !== "POST") return errorResponse("Method not allowed", 405);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    // Возрастной флаг устройства: клиент зовёт после явного подтверждения
    // 18+. Без него ai-proxy не пустит adult-модели.
    if (action === "adult-set") {
      const { data, error } = await admin.rpc("wallet_adult_set", {
        p_device: device,
        p_ok: body.adult === true,
      });
      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ ok: true, adultOk: data === true });
    }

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

    // claim/buy-chat/spend-chat создают кошелёк, если его ещё нет.
    if (action === "claim" || action === "buy-chat" || action === "spend-chat") {
      const denied = await guardBootstrap();
      if (denied) return denied;
    }

    switch (action) {
      case "claim": {
        const { data, error } = await admin.rpc("wallet_claim", { p_device: device });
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
      case "buy-chat": {
        // Товар серверный и фиксированный: клиент присылает только id пака.
        const pack = typeof body.pack === "string" ? body.pack : "";
        if (!pack) return errorResponse("pack обязателен", 400);
        const { data, error } = await admin.rpc("wallet_buy_chat", {
          p_device: device,
          p_pack: pack,
        });
        if (error) return errorResponse(error.message, 500);
        const row = data as Record<string, unknown> | null;
        if (!row || row.ok !== true) {
          return jsonResponse(
            {
              ...(row ?? {}),
              error:
                row?.error === "insufficient_funds"
                  ? "Не хватает Y генерации — докупи пак."
                  : "Такого пака нет.",
            },
            row?.error === "insufficient_funds" ? 402 : 400,
          );
        }
        return jsonResponse(row);
      }
      default:
        return errorResponse("Неизвестное действие", 400);
    }
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : "Unexpected error", 500);
  }
});
