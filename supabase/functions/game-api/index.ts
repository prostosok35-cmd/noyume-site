import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";

/**
 * game-api — единственное место, где живут очки игры и открытые образы.
 *
 * Клиент читает контент (миры, персонажи, образы) напрямую из Supabase —
 * это витрина и она публична. А вот всё, что меняет числа, идёт сюда:
 *
 *   POST { action: "state" }                   → { worlds, characters, looks,
 *                                                  points, boostLevel, multiplier,
 *                                                  unlocked[], boosts[] }
 *   POST { action: "tap", count }              → { points, boostLevel, multiplier }
 *   POST { action: "unlock", lookId }          → { status, points }  (unlocked|already|short)
 *   POST { action: "boost", level }            → { boostLevel, multiplier }
 *
 * owner_key = x-device-key браузера (тот же ключ, что уходит в ai-proxy).
 * Когда появится вход через Telegram, здесь будет user_id — таблицы уже
 * готовы, меняется только источник owner_key.
 *
 * Бустеры: 1Y → ×2, 2Y → ×3, 5Y → ×5. Y списывает клиент (кошелёк пока в
 * localStorage), поэтому покупка валюты не проверяема на сервере; уровень
 * буста при этом фиксирует SQL и подделать множитель нельзя.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-device-key",
};

/** Тот же формат, что в ai-proxy: ключ генерирует сайт, он не секрет. */
const OWNER_KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

/** Максимум тапов за один вызов: клиент шлёт пачки, а не по одному. */
const MAX_TAPS_PER_CALL = 25;

/** Витрина бустеров. costY списывается на клиенте, multiplier — в SQL. */
const BOOSTS = [
  { level: 1, costY: 1, multiplier: 2, label: "×2" },
  { level: 2, costY: 2, multiplier: 3, label: "×3" },
  { level: 3, costY: 5, multiplier: 5, label: "×5" },
];

function multiplierFor(level: number): number {
  return BOOSTS.find((b) => b.level === level)?.multiplier ?? 1;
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

interface GameRequest {
  action?: string;
  count?: number;
  lookId?: string;
  level?: number;
}

interface PlayerRow {
  points: number;
  boost_level: number;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return errorResponse("Method not allowed", 405);
  }

  const owner = req.headers.get("x-device-key") ?? "";
  if (!OWNER_KEY_RE.test(owner)) {
    return errorResponse("Missing or invalid device key", 401);
  }

  let body: GameRequest;
  try {
    body = await req.json();
  } catch {
    return errorResponse("Invalid JSON", 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin: SupabaseClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  try {
    if (body.action === "state") {
      const [worlds, characters, looks, player, unlocks] = await Promise.all([
        admin
          .from("worlds")
          .select("id, slug, name, cover_url")
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        admin
          .from("chat_characters")
          .select("id, name, tagline, avatar_url, world_id, category")
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        admin
          .from("game_looks")
          .select("id, character_id, title, art_url, rarity, price, quote, sort_order")
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        admin
          .from("game_players")
          .select("points, boost_level")
          .eq("owner_key", owner)
          .maybeSingle(),
        admin.from("game_unlocks").select("look_id").eq("owner_key", owner),
      ]);

      const firstError =
        worlds.error ?? characters.error ?? looks.error ?? player.error ?? unlocks.error;
      if (firstError) return errorResponse(firstError.message, 500);

      const p = (player.data ?? { points: 0, boost_level: 0 }) as PlayerRow;

      return jsonResponse({
        worlds: worlds.data ?? [],
        characters: characters.data ?? [],
        looks: looks.data ?? [],
        points: p.points ?? 0,
        boostLevel: p.boost_level ?? 0,
        multiplier: multiplierFor(p.boost_level ?? 0),
        unlocked: ((unlocks.data ?? []) as Array<{ look_id: string }>).map((u) => u.look_id),
        boosts: BOOSTS,
      });
    }

    if (body.action === "tap") {
      const raw = Number(body.count);
      const count = Number.isFinite(raw)
        ? Math.max(1, Math.min(MAX_TAPS_PER_CALL, Math.floor(raw)))
        : 1;

      const { data, error } = await admin.rpc("game_tap", {
        p_owner: owner,
        p_count: count,
      });
      if (error) return errorResponse(error.message, 500);

      const row = (Array.isArray(data) ? data[0] : data) as
        | { points: number; boost_level: number; multiplier: number }
        | null;
      return jsonResponse({
        points: row?.points ?? 0,
        boostLevel: row?.boost_level ?? 0,
        multiplier: row?.multiplier ?? 1,
      });
    }

    if (body.action === "unlock") {
      if (!body.lookId) return errorResponse("Missing lookId", 400);

      const { data, error } = await admin.rpc("game_unlock", {
        p_owner: owner,
        p_look: body.lookId,
      });
      if (error) return errorResponse(error.message, 500);

      const row = (Array.isArray(data) ? data[0] : data) as
        | { status: string; points: number }
        | null;
      const status = row?.status ?? "not_found";
      if (status === "not_found") return errorResponse("Look not found", 404);

      return jsonResponse(
        {
          status,
          points: row?.points ?? 0,
          lookId: status === "unlocked" ? body.lookId : null,
        },
        status === "short" ? 409 : 200,
      );
    }

    if (body.action === "boost") {
      const level = Math.floor(Number(body.level));
      if (!Number.isFinite(level) || level < 1 || level > 3) {
        return errorResponse("Invalid level", 400);
      }

      const { data, error } = await admin.rpc("game_boost", {
        p_owner: owner,
        p_level: level,
      });
      if (error) return errorResponse(error.message, 500);

      const row = (Array.isArray(data) ? data[0] : data) as
        | { boost_level: number; multiplier: number }
        | null;

      // Уровни покупаются строго по порядку: если SQL не поднял уровень,
      // значит его уже купили или пытаются перескочить.
      if ((row?.boost_level ?? 0) !== level) {
        return jsonResponse(
          {
            error: "Booster not applied",
            boostLevel: row?.boost_level ?? 0,
            multiplier: row?.multiplier ?? 1,
          },
          409,
        );
      }

      return jsonResponse({
        boostLevel: row!.boost_level,
        multiplier: row!.multiplier,
      });
    }

    return errorResponse("Unknown action", 400);
  } catch (err) {
    return errorResponse(err instanceof Error ? err.message : "Internal error", 500);
  }
});
