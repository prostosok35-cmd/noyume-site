# Защита AI-API от обхода

Короткий документ «что было открыто и что теперь закрыто». Актуально на
ноябрь 2026, до появления полноценного входа на сайт.

## В чём была дыра

`anon`-ключ Supabase лежит в JS-бандле — он публичен по определению. Значит,
адрес `https://<ref>.supabase.co/functions/v1/ai-proxy` знал любой, кто открыл
сайт, и мог дёрнуть его напрямую:

```bash
curl -X POST .../functions/v1/ai-proxy \
  -H "Authorization: Bearer <anon-key>" \
  -H "Content-Type: application/json" \
  -d '{"modelId":"venice-uncensored-1-2","messages":[{"role":"user","content":"..."}]}'
```

Ключи провайдеров при этом **не** утекали (они только в Secrets), но платил за
такие вызовы владелец: баланс Y и недельная квота жили в localStorage, сервер
о них не знал. Один цикл `for i in {1..1000}` — и счёт провайдера вырос.

С 11.11.2026 баланс и Y-бюджет чата серверные (таблицы `user_wallets`, `wallet_events`,
`wallet_chat_spends`). Сообщение чата списывает сам `ai-proxy` до вызова
провайдера через `wallet_spend_chat`; паки, награды и админские операции идут
через `wallet-api`. Правка localStorage не даёт ни Y, ни бюджета, а прямой
POST в `ai-proxy` больше не бесплатен.

## Что теперь стоит на пути

| Слой | Что делает | Где |
|---|---|---|
| Origin | платный POST без `Origin`/`Referer` (curl, скрипт) → **403** | `guardPaidCall` в `ai-proxy` |
| Allowlist | только `https` и только свои домены `noyume.ru` / поддомены или перечисленные в `ALLOWED_ORIGINS`; `localhost` — только при `ALLOW_DEV_ORIGINS=1` | `ALLOWED_ORIGINS`, `ALLOW_DEV_ORIGINS` |
| Паспорт устройства | обязательный `x-device-key` строгого формата `dk_…` (тот же, что у чатов) → **400** без него; клиент сам заменяет битый ключ | `x-device-key` |
| Кошелёк | баланс Y, тариф и недельный Y-бюджет чата в БД; списание/возврат — только через RPC | таблицы `user_wallets`, `wallet_events`, `wallet_chat_spends` |
| Оплата чата | `ai-proxy` списывает реплику до провайдера: Y-бюджет → старый пакет → Y; при 5xx/пустом ответе возвращает по квитанции | `wallet_spend_chat`, `wallet_refund_chat` |
| Тариф модели | дорогие не-Grok модели (`tier = 'yume'`) → **403** `plan_required` до списания; Grok остаётся на Free | `ai_models.tier`, `ai-proxy` |
| Квитанции | возврат Y/бюджета возможен только по `spendId` списания, один раз | `wallet_refund`, `wallet_refund_chat` |
| Суточные квоты | по устройству и по IP, считается в БД атомарно → **429** сверх лимита | таблица `ai_usage`, RPC `ai_usage_consume` |
| Клампы | `max_tokens ≤ 1200`, `temperature 0…2`, история и промпты уже обрезаются на сервере | `ai-proxy` |
| Ключи | провайдерские ключи только в Secrets, в ответах не появляются | `AI_API_KEY`, `AI_PROVIDERS_JSON` |
| Журнал | токены, себестоимость и списание по каждому платному запросу; без промптов и ответов | таблица `ai_request_log` |

Лимиты (в сутки, на один `kind`):

| `kind` | на устройство | на IP |
|---|---|---|
| `chat` | 300 | 2500 |
| `image` | 40 | 250 |
| `image-edit` | 30 | 200 |
| `tts` | 80 | 500 |
| `music` / `sfx` | 30 | 200 |
| `video` | 10 | 60 |
| `estimate` | не тратит квоту (цена у провайдера бесплатна) | — |

IP-лимит намеренно щедрый: за одним мобильным оператором (CGNAT) сидят тысячи
людей, и общий лимит не должен блокировать живых пользователей. Устройство
ограничено строже — именно оно «расходует» деньги.

Админские вызовы (правильный `ADMIN_PASSWORD` в `Authorization`) квоту не
тратят и кошелёк устройства не трогают: массовая фасовка каталога не должна
упираться в лимит и оплачиваться как пользовательская реплика.

## Статус (11 ноября 2026)

**Включено на живом проекте** `mglifhhiemuvbiwjjkdj`: миграция применена,
`ai-proxy` задеплоен, `node scripts/check-ai-guard.mjs` проходит все три
проверки (код 0). Квота проверена живыми вызовами: 2 из 2 прошли, третий
запрос получил 429-логику отказа, счётчик не «уехал».

Домен заморожен 10.11.2026: секрет `ALLOWED_ORIGINS = https://shop.noyume.ru`
задан, чужие домены и curl получают 403. Свой домен и его поддомены проходят
всегда; `localhost` — только если на проекте явно выставлен
`ALLOW_DEV_ORIGINS=1` (для локальной разработки, на проде не нужен).

Кошелёк: миграция `20261111223000_server_wallet.sql` применена к живому
проекту, функция `wallet-api` задеплоена и проверена (welcome, пакет,
списание/возврат по квитанции, 403 на `set-plan` без админ-пароля).

Оплата чата перенесена в `ai-proxy` (version 20): он списывает
`wallet_spend_chat` до запроса к провайдеру, а на ошибке/пустом ответе
возвращает `wallet_refund_chat` по квитанции. Клиент больше не зовёт
`spend-chat` заранее — иначе было бы двойное списание.

Живые проверки 11.11.2026: сообщение списалось из недельной квоты; ответ
провайдера 401 вернул единицы (`refunded:true`, `used` снова 0); при нулевом
балансе прокси ответил **402** с `need` и снимком кошелька, не вызывая
провайдера. Тестовый `device_key`, его кошелёк и `ai_usage` удалены.

`wallet-api` version 3 оставляет `spend-chat` только как совместимость со
старым бандлом: он выдаёт нулевую квитанцию (`units:0`, `costY:0`) и ничего не
списывает, чтобы старая вкладка не заплатила дважды. Реальное списание делает
`ai-proxy`; новый фронтенд `spend-chat` не вызывает.

Каталог: миграция `20261111203000_ofox_problembo_catalog.sql` применена
11.11.2026 — активны 7 chat-моделей Ofox, медиа Ofox и Problembo, старые
vibecode/venice выключены. Секреты `OFOX_API_KEY` и `PROBLEMBO_API_TOKEN` пока
не заданы, поэтому новые модели отвечают 503; после ключей `ai-proxy`
заработает без пересборки каталога.

## Как включить (для нового проекта)

1. Применить миграцию (один раз):

   ```bash
   node scripts/apply-sql.mjs supabase/migrations/20261023090000_ai_usage_quota.sql
   ```

   Без неё прокси честно отвечает **503** «Суточные квоты недоступны» — лучше
   упасть, чем молча сливать деньги.

   Кошелёк:

   ```bash
   node scripts/apply-sql.mjs supabase/migrations/20261111223000_server_wallet.sql
   ```

2. Задеплоить функции `ai-proxy` и `wallet-api` (Dashboard → Edge Functions
   или `scripts/deploy-functions.sh`).

3. (Рекомендуется) Заморозить домен — Supabase → Edge Functions → Secrets:

   ```
   ALLOWED_ORIGINS = https://shop.noyume.ru
   ```

   Свои домены `noyume.ru` и поддомены проходят всегда; `ALLOWED_ORIGINS`
   добавляет внешние домены. `localhost` разрешён только при
   `ALLOW_DEV_ORIGINS=1` — это секрет для локальной разработки.

## Проверить, что работает

Быстрый способ — скрипт (берёт URL и anon-ключ из `.env`):

```bash
node scripts/check-ai-guard.mjs
```

Он ждёт 403 без браузерных заголовков, 400 без `x-device-key` и пропуск гейта
с ними; при открытом прокси или отсутствующей миграции падает с кодом 1.

Руками то же самое:

```bash
# 1) без браузерных заголовков — 403
curl -i -X POST "$URL/functions/v1/ai-proxy" \
  -H "Authorization: Bearer $ANON" -H "Content-Type: application/json" \
  -d '{"modelId":"x","messages":[{"role":"user","content":"hi"}]}'

# 2) с Origin, но без паспорта устройства — 400
curl -i -X POST "$URL/functions/v1/ai-proxy" \
  -H "Authorization: Bearer $ANON" -H "Origin: https://shop.noyume.ru" \
  -H "Content-Type: application/json" \
  -d '{"modelId":"x","messages":[{"role":"user","content":"hi"}]}'
```

Расход за сегодня:

```sql
select kind, sum(requests) as calls, count(distinct device_key) as devices
from public.ai_usage
where day = (now() at time zone 'utc')::date
group by kind
order by calls desc;
```

Сбросить конкретному устройству (для тестов):

```sql
delete from public.ai_usage where device_key = 'dk_...' and day = current_date;
```

## Журнал расходов

С 14.11.2026 `ai-proxy` пишет в `public.ai_request_log` одну строку на каждый
платный запрос: устройство, IP, `kind`, провайдер, модель, `prompt_tokens`,
`completion_tokens`, `cost_usd`, `cost_rub`, `charged_y`, `charge_path`
(`week` / `pack` / `mixed` / `y` / `admin` / `none`), статус, задержку и
короткий `meta`. Промпты, ответы, ключи и пользовательский текст туда не
попадают. Таблица закрыта RLS без политик: `anon` и `authenticated` её не
видят, пишет только `service_role` из edge-функции.

```sql
-- Расход и маржа по моделям за сегодня
select model_api_id,
       count(*) as requests,
       sum(prompt_tokens) as input_tokens,
       sum(completion_tokens) as output_tokens,
       round(sum(cost_usd), 4) as cost_usd,
       sum(charged_y) as charged_y
from public.ai_request_log
where day = (now() at time zone 'utc')::date
  and status = 'ok'
group by model_api_id
order by cost_usd desc;

-- Ошибки и возвраты
select status, charge_path, count(*)
from public.ai_request_log
where day = (now() at time zone 'utc')::date
  and status <> 'ok'
group by status, charge_path
order by count desc;

-- Чистка старых строк (по умолчанию 90 дней)
select public.ai_request_log_prune(90);
```

Логирование best-effort: если вставка не удалась, ошибка уйдёт в console, а
ответ пользователю всё равно вернётся. Таблица растёт на каждый платный
запрос, поэтому `ai_request_log_prune` стоит повесить на `pg_cron` (например,
раз в сутки, хранить 90 дней).

Проверено 14.11.2026 на живом проекте: `GET /ai-proxy` — 200; POST с тестовым
`x-device-key` дошёл до провайдера, получил 402, списание 1 Y вернулось, а в
`ai_request_log` появилась строка `provider_error` с `provider=ofox`,
`model_api_id=openai/gpt-6-luna`, `charge_path=y`, `charged_y=0`,
`wallet_spend_id` и `provider_status=402`. Тестовые кошелёк, bootstrap и
строка лога удалены.

## Что этот слой не решает

Без учётных записей нельзя доказать, что за прокси стоит человек, а не скрипт с
новым `device_key` и новым IP: целенаправленный обход ограничен квотой, но не
невозможен. Прокси уже списывает Y и сообщения с серверного кошелька, но сам
кошелёк привязан к `device_key`: очистка localStorage создаёт новый паспорт и
новый welcome. Следующий шаг, когда появится вход — привязать баланс к
`user_id` вместо `device_key`; `ai_usage` и `wallet_*` к этому готовы, меняется
один ключ.
