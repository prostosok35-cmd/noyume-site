-- Убираем из выбора чата модели, которые не отвечают через текущий транспорт.
--
-- Проверено 18.11.2026 прямыми запросами через ai-proxy:
--   • gpt-5.6-luna — провайдер не отдаёт ответ за 45 секунд (запрос висит);
--   • gemini-3-flash-preview — провайдер отвечает «unknown model».
-- Остальные модели Vibecode (gpt-5.6-terra, gpt-6-luna, deepseek, glm…)
-- отвечают штатно, ключ и баланс провайдера в порядке.
--
-- active = false убирает строку из меню и заставляет уже выбранную модель
-- переключиться на первую здоровую. Когда провайдер починит эти id, строки
-- можно включить обратно в админке.

begin;

update public.ai_models
   set active = false,
       health_status = 'down',
       health_error = 'Не отвечает через OpenAI-совместимый транспорт (проверено 18.11.2026)'
 where kind = 'chat'
   and provider = 'vibecode'
   and api_id in ('gpt-5.6-luna', 'gemini-3-flash-preview');

commit;
