-- Ещё две позиции, где цена в Y не покрывала худший контекст на суточной
-- квоте: Haiku 4.5 (1 Y при 1,03 ₽) и Grok 4.6/4.7 (3 Y при 2,67 ₽).
-- После правки худшая разрешённая модель укладывается в квоту Yume и Pro.

begin;
update public.ai_models set price_y = 2
 where kind = 'chat' and provider = 'vibecode' and api_id = 'claude-haiku-4-5';
update public.ai_models set price_y = 5
 where kind = 'chat' and provider = 'ofox'
   and api_id in ('x-ai/grok-4.6', 'x-ai/grok-4.7');
commit;
