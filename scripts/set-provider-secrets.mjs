/**
 * Заливка ключей провайдеров в Secrets проекта Supabase через Management API
 * (CLI `supabase secrets set` на этом проекте зависает — см. NOTEBOOK).
 *
 *   node --env-file=.env.local scripts/set-provider-secrets.mjs
 *
 * Нужны:
 *   SUPABASE_ACCESS_TOKEN — supabase.com/dashboard/account/tokens
 *   SUPABASE_PROJECT_REF  — ref проекта
 *   OFOX_API_KEY          — ключ Ofox (app.ofox.ai → API Keys)
 *   PROBLEMBO_API_TOKEN   — токен Problembo (pbo_pat_…)
 *
 * Значения не печатаются: в выводе только имена и статус.
 */
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.SUPABASE_PROJECT_REF;
if (!token || !ref) {
  console.error('Нужны SUPABASE_ACCESS_TOKEN и SUPABASE_PROJECT_REF (см. .env.local)');
  process.exit(2);
}

const wanted = [
  ['OFOX_API_KEY', process.env.OFOX_API_KEY],
  ['PROBLEMBO_API_TOKEN', process.env.PROBLEMBO_API_TOKEN],
].filter(([, value]) => typeof value === 'string' && value.trim().length > 0);

if (wanted.length === 0) {
  console.error('Не задан ни OFOX_API_KEY, ни PROBLEMBO_API_TOKEN — нечего заливать.');
  process.exit(2);
}

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/secrets`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(wanted.map(([name, value]) => ({ name, value }))),
});
const text = await res.text();
console.log(`HTTP ${res.status}`);
if (!res.ok) {
  // Тело ошибки Management API не содержит значений секретов.
  console.error(text.slice(0, 500));
  process.exit(1);
}
console.log(`Записаны секреты: ${wanted.map(([name]) => name).join(', ')}`);
console.log('После смены секретов перезапусти функции: bash scripts/deploy-functions.sh');
