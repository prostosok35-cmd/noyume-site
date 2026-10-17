#!/usr/bin/env bash
# Деплой edge-functions NoYume в проект mglifhhiemuvbiwjjkdj.
# Требуется: export SUPABASE_ACCESS_TOKEN=sbp_... (supabase.com/dashboard/account/tokens)
set -euo pipefail

PROJECT_REF="mglifhhiemuvbiwjjkdj"

if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  echo "ОШИБКА: выставь SUPABASE_ACCESS_TOKEN=sbp_... и перезапусти скрипт."
  echo "Токен: https://supabase.com/dashboard/account/tokens → Create new token"
  exit 1
fi

echo "==> Deploy admin-api"
npx supabase functions deploy admin-api \
  --project-ref "$PROJECT_REF" \
  --use-api --no-verify-jwt

echo "==> Deploy ai-proxy"
npx supabase functions deploy ai-proxy \
  --project-ref "$PROJECT_REF" \
  --use-api --no-verify-jwt

echo "==> Готово. Секреты задаются отдельно: npx supabase secrets set ..."
