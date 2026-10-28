import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

/**
 * Ежедневная (pg_cron) очистка просроченных временных файлов:
 * из user_files берутся строки с expires_at < now() и deleted_at is null,
 * их объекты стираются из приватного бакета user-uploads (service_role),
 * строки помечаются deleted_at. Ничего не авторизуем: крон дёргает её
 * напрямую, функция ничего не выдаёт наружу, кроме счётчиков.
 */
Deno.serve(async (_req: Request) => {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const { data: expired, error } = await admin
    .from("user_files")
    .select("id, storage_path")
    .lt("expires_at", new Date().toISOString())
    .is("deleted_at", null);
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  let removed = 0;
  for (const rec of expired ?? []) {
    // путь в бакете храним с префиксом user-uploads/: бакет выбирается отдельно.
    const path = rec.storage_path.replace(/^user-uploads\//, "");
    const { error: rmError } = await admin.storage.from("user-uploads").remove([path]);
    if (!rmError) removed++;
    // Помечаем вне зависимости от результата Storage (объект может уже отсутствовать).
    await admin.from("user_files").update({ deleted_at: new Date().toISOString() }).eq("id", rec.id);
  }

  return new Response(JSON.stringify({ expired: expired?.length ?? 0, removed }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
