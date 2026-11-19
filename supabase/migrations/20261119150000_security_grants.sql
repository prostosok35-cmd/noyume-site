-- Гигиена прав после внешнего аудита.
--
-- ai_models и user_wallets не должны быть доступны на запись с публичным
-- anon-ключом. RLS и так блокирует запись (политики только на select), но
-- лишние INSERT/UPDATE/DELETE/TRUNCATE-права не нужны и создают запасную
-- поверхность атаки. Оставляем только чтение каталога моделей.
--
-- Кошелёк и его служебные таблицы клиент читает только через wallet-api
-- (service_role), поэтому anon/authenticated им не нужны вовсе.

revoke all on table public.ai_models from anon, authenticated;
grant select on table public.ai_models to anon, authenticated;

revoke all on table public.user_wallets from anon, authenticated;
revoke all on table public.wallet_bootstraps from anon, authenticated;

-- PostgREST кэширует права: просим перечитать их сразу.
notify pgrst, 'reload schema';
