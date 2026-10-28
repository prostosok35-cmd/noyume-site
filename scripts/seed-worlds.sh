# Разовый посев базовых миров в таблицу worlds.
# Идемпотентно: ON CONFLICT (slug) DO NOTHING — повторный запуск ничего не сломает,
# уже созданные записи (в т.ч. ваш мир) не трогаются.
set -e
source .env.local 2>/dev/null
npx supabase db query --linked <<'SQL'
INSERT INTO worlds (slug, name, sort_order, is_active)
VALUES
  ('anime', 'Anime', 10, true),
  ('genshin-impact', 'Genshin Impact', 20, true),
  ('zenless-zone-zero', 'Zenless Zone Zero', 30, true),
  ('honkai-star-rail', 'Honkai Star Rail', 40, true),
  ('wuthering-waves', 'Wuthering Waves', 50, true)
ON CONFLICT (slug) DO NOTHING;
SQL
echo "--- verify ---"
npx supabase db query --linked "SELECT slug, name, is_active FROM worlds ORDER BY sort_order;"
