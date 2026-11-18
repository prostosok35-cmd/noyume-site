-- Ofox GPT-6.1 Terra: 1,57 ₽ за реплику при 2 Y давали 165 ₽/мес на квоте
-- Yume (7 Y/день) — выше чистых 135 ₽. 3 Y опускают худший сценарий до 110 ₽.

begin;
update public.ai_models set price_y = 3
 where kind = 'chat' and provider = 'ofox' and api_id = 'openai/gpt-6.1-terra';
commit;
