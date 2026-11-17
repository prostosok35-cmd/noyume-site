-- Чат: дешёвые модели и Grok остаются на Free, дорогие не-Grok — на Yume.
--
-- Причина: 2Y-модели с тонкой маржой (GPT-6.1 Sol, Claude Sonnet 5.5,
-- Gemini 3.8 Flash, Qwen3.8 Max, MiniMax M3) при бесплатном бюджете 30 Y
-- могут съесть до 15 флагманских реплик в неделю. Grok — базовая модель
-- сайта, поэтому 4.1 Fast, 4.6 и 4.7 остаются доступны всем без подписки.
--
-- `tier = 'yume'` открывает модель на Yume и Pro. Это не меняет цену:
-- реплика по-прежнему списывает `price_y` из Y-бюджета или с баланса.

update public.ai_models
   set tier = case
     -- Grok — всегда Free, даже если у него 2Y.
     when api_id like 'x-ai/grok-%' then null
     -- Дорогие не-Grok модели — только с подпиской.
     when price_y >= 2 then 'yume'
     -- Дешёвые 1Y-модели — всем.
     else null
   end,
       updated_at = now()
 where kind = 'chat'
   and active;

-- Контроль после применения:
-- select api_id, display_label, price_y, tier
-- from public.ai_models
-- where kind = 'chat' and active
-- order by sort_order;
