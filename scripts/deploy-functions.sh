#!/usr/bin/env bash
# Деплой edge-functions NoYume в проект mglifhhiemuvbiwjjkdj.
# Требуется: export SUPABASE_ACCESS_TOKEN=sbp_... (supabase.com/dashboard/account/tokens)
set -euo pipefail

PROJECT_REF="mglifhhiemuvbiwjjkdj"

if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  echo "SUPABASE_ACCESS_TOKEN не задан — использую сохранённый вход Supabase CLI."
  echo "Если вход не выполнен: npx supabase login (или токен из https://supabase.com/dashboard/account/tokens)"
fi

echo "==> Deploy admin-api"
npx supabase functions deploy admin-api \
  --project-ref "$PROJECT_REF" \
  --use-api --no-verify-jwt --yes

echo "==> Deploy ai-proxy"
npx supabase functions deploy ai-proxy \
  --project-ref "$PROJECT_REF" \
  --use-api --no-verify-jwt --yes

echo "==> Deploy ai-health"
npx supabase functions deploy ai-health \
  --project-ref "$PROJECT_REF" \
  --use-api --no-verify-jwt --yes

echo "==> Deploy wallet-api"
npx supabase functions deploy wallet-api \
  --project-ref "$PROJECT_REF" \
  --use-api --no-verify-jwt --yes

echo "==> Deploy user-media"
npx supabase functions deploy user-media \
  --project-ref "$PROJECT_REF" \
  --use-api --no-verify-jwt --yes

echo "==> Deploy user-media-cleanup"
npx supabase functions deploy user-media-cleanup \
  --project-ref "$PROJECT_REF" \
  --use-api --no-verify-jwt --yes

echo "==> Готово. Секреты: AI_API_KEY / VIBECODE_API_KEY, OFOX_API_KEY, PROBLEMBO_API_TOKEN, ALLOWED_ORIGINS, ADMIN_PASSWORD."
