import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { r2Delete } from "../_shared/r2.ts";

/**
 * Ежедневная (pg_cron) очистка просроченных временных файлов:
 * из user_files берутся строки с expires_at < now() и deleted_at is null,
 * их объекты стираются из R2 по полному ключу storage_path,
 * строки помечаются deleted_at. Ничего не авторизуем: крон дёргает её
 * напрямую, функция ничего не выдаёт наружу, кроме счётчиков.
 */
Deno.serve(async () => {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const { data: expired, error } = await admin
    .from("user_files")
    .select("id, storage_path, gallery_path")
    .lt("expires_at", new Date().toISOString())
    .is("deleted_at", null);
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  let removed = 0;
  for (const rec of expired ?? []) {
    // storage_path — полный ключ объекта в бакете R2 (с префиксом user-uploads/).
    try {
      await r2Delete(rec.storage_path);
      removed++;
    } catch {
      /* объект мог истечь ранее — строку всё равно помечаем */
    }
    if (rec.gallery_path) {
      try {
        await r2Delete(rec.gallery_path);
      } catch {
        /* публичная копия могла быть удалена вручную */
      }
    }
    await admin.from("user_files").update({ deleted_at: new Date().toISOString() }).eq("id", rec.id);
  }

  return new Response(JSON.stringify({ expired: expired?.length ?? 0, removed }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
