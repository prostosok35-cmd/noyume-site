/**
 * Применение SQL к hosted Supabase через Management API
 * (не требует пароля базы — работает по access token).
 *
 *   node scripts/apply-sql.mjs supabase/migrations/xxx.sql
 */
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.SUPABASE_PROJECT_REF;
if (!token || !ref) {
  console.error('Нужны SUPABASE_ACCESS_TOKEN и SUPABASE_PROJECT_REF (см. .env.local)');
  process.exit(2);
}
const file = process.argv[2];
if (!file) {
  console.error('Использование: node scripts/apply-sql.mjs <файл.sql>');
  process.exit(2);
}
const { readFileSync } = await import('node:fs');
const query = readFileSync(file, 'utf8');

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query }),
});
const text = await res.text();
let out = text;
try {
  out = JSON.stringify(JSON.parse(text)).slice(0, 1200);
} catch { /* keep raw */ }
console.log(`HTTP ${res.status}`);
console.log(out);
process.exit(res.ok ? 0 : 1);
