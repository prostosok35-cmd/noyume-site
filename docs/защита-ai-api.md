# Защита AI-API от обхода

Короткий документ «что было открыто и что теперь закрыто». Актуально на
октябрь 2026, до появления полноценного входа на сайт.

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
такие вызовы владелец: баланс Y и недельная квота живут в localStorage, сервер
о них не знал. Один цикл `for i in {1..1000}` — и счёт провайдера вырос.

## Что теперь стоит на пути

| Слой | Что делает | Где |
|---|---|---|
| Origin | платный POST без `Origin`/`Referer` (curl, скрипт) → **403** | `guardPaidCall` в `ai-proxy` |
| Allowlist | при секрете `ALLOWED_ORIGINS` — только перечисленные домены; `localhost` разрешён всегда | `ALLOWED_ORIGINS` |
| Паспорт устройства | обязательный `x-device-key` (тот же, что у чатов) → **400** без него | `x-device-key` |
| Суточные квоты | по устройству и по IP, считается в БД атомарно → **429** сверх лимита | таблица `ai_usage`, RPC `ai_usage_consume` |
| Клампы | `max_tokens ≤ 1200`, `temperature 0…2`, история и промпты уже обрезаются на сервере | `ai-proxy` |
| Ключи | провайдерские ключи только в Secrets, в ответах не появляются | `AI_API_KEY`, `AI_PROVIDERS_JSON` |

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
тратят: массовая фасовка каталога не должна упираться в лимит.

## Статус (25 октября 2026)

**Включено на живом проекте** `mglifhhiemuvbiwjjkdj`: миграция применена,
`ai-proxy` задеплоен, `node scripts/check-ai-guard.mjs` проходит все три
проверки (код 0). Квота проверена живыми вызовами: 2 из 2 прошли, третий
запрос получил 429-логику отказа, счётчик не «уехал».

Домен заморожен 10.11.2026: секрет `ALLOWED_ORIGINS = https://shop.noyume.ru`
задан, чужие домены (включая apex `noyume.ru`) и curl получают 403, свой домен
и localhost проходят. Осталось по желанию: серверный кошелёк вместо localStorage.

## Как включить (для нового проекта)

1. Применить миграцию (один раз):

   ```bash
   node scripts/apply-sql.mjs supabase/migrations/20261023090000_ai_usage_quota.sql
   ```

   Без неё прокси честно отвечает **503** «Суточные квоты недоступны» — лучше
   упасть, чем молча сливать деньги.

2. Задеплоить функцию `ai-proxy` (Dashboard → Edge Functions или
   `supabase functions deploy ai-proxy`).

3. (Рекомендуется) Заморозить домен — Supabase → Edge Functions → Secrets:

   ```
   ALLOWED_ORIGINS = https://shop.noyume.ru
   ```

   Без секрета вызовы принимаются с любой страницы (но всё равно в пределах
   квот). С секретом — только со своих доменов и localhost.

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
  -H "Authorization: Bearer $ANON" -H "Origin: http://localhost:5173" \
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

## Что этот слой не решает

Без учётных записей нельзя доказать, что за прокси стоит человек, а не скрипт с
новым `device_key` и новым IP: целенаправленный обход ограничен квотой, но не
невозможен. Следующий шаг, когда появится вход — считать баланс Y и квоту
**на сервере** (`user_id` вместо `device_key`), тогда прокси будет списывать
деньги, а не только ограничивать частоту. Плюс `ai_usage` уже готова к этому:
меняется один ключ.
