-- Kimi K3.1 Pro Uncensored возвращается в каталог.
--
-- 17.11.2026 vibecode отвечал 400 на эту модель, и её выключили. Провайдер
-- починит её позже, поэтому модель снова активна: health-check красит строку
-- красным, если провайдер всё ещё отвечает ошибкой, но из каталога она не
-- исчезает. Цена и тариф не меняются: 3 Y, Yume Pro.
update public.ai_models
   set active = true,
       inactive_reason = null,
       updated_at = now()
 where provider = 'vibecode'
   and kind = 'chat'
   and api_id = 'kimi-k3.1-pro-uncensored';

-- Старый белый список (его читают старые вкладки) тоже должен знать о Kimi.
update public.ai_settings
   set allowed_models = array_append(
     allowed_models,
     'kimi-k3.1-pro-uncensored|Kimi K3.1 Pro Uncensored||3'
   )
 where id = true
   and not (
     'kimi-k3.1-pro-uncensored|Kimi K3.1 Pro Uncensored||3' = any(allowed_models)
   );
