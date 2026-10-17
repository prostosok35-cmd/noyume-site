import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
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
}

const TABLES = [
  "chat_characters",
  "ai_models",
  "worlds",
  "characters",
  "images",
  "products",
  "product_images",
  "product_includes",
  "product_previews",
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const adminPassword = Deno.env.get("ADMIN_PASSWORD");
    if (!adminPassword) {
      return errorResponse("Admin password not configured", 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return errorResponse("Unauthorized", 401);
    }
    const token = authHeader.replace("Bearer ", "");
    if (token !== adminPassword) {
      return errorResponse("Unauthorized", 401);
    }

    const body: AdminRequest = await req.json();
    const { action } = body;

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    if (action === "list") {
      const { table, filter } = body;
      if (!table || !TABLES.includes(table)) {
        return errorResponse("Invalid table", 400);
      }
      let query = admin.from(table).select("*").order("sort_order", { ascending: true });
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

    return errorResponse("Unknown action", 400);
  } catch (err) {
    return errorResponse(err.message || "Internal error", 500);
  }
});
