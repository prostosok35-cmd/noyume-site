-- Дорогие модели среднего класса: 2 Y не покрывали худший контекст.
-- Kimi K3.1 Pro ≈1,54 ₽ и DeepSeek V4 Pro ≈1,44 ₽ за реплику при 2 Y
-- давали меньше минимальной маржи на суточной квоте Yume. 3 Y выравнивают
-- их с остальными средними моделями.

begin;
update public.ai_models set price_y = 3
 where kind = 'chat' and provider = 'vibecode'
   and api_id in ('kimi-k3.1-pro', 'deepseek-v4-pro');
commit;
