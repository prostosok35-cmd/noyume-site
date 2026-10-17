-- Актуальные цены vibecode.moe (со слов владельца, Oct 2026), курс Y: 1Y = $0.002 ($×500, округление вверх).
-- gpt-image-2 $0.013→7Y | gpt-image-2.5 $0.020→10 | flare/sunburst $0.049→25 | vip $0.043→22
-- nano-banana-2 $0.039→20 | pro $0.059→30 | lite $0.016→8 | nano-banana-2.1 $0.059→30
-- Чат: grok-4-6/4-7 $0.098/$0.30 за 1M токенов → 3Y за сообщение.

update ai_models set price_y = 7,  display_label = 'GPT Image 2',        sort_order = 10 where api_id = 'gpt-image-2'     and kind = 'image';
update ai_models set price_y = 30, sort_order = 90                     where api_id = 'nano-banana-2.1' and kind = 'image';

insert into ai_models (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order) values
  ('image', 'vibecode', 'gpt-image-2.5',       'GPT Image 2.5',        'sfw', null, 10, 'image', true,  array['универсал','новее'], 20),
  ('image', 'vibecode', 'gpt-image-2.5-flare', 'GPT Image 2.5 Flare',  'sfw', null, 25, 'image', true,  array['стиль','flare'], 30),
  ('image', 'vibecode', 'gpt-image-2.5-sunburst','GPT Image 2.5 Sunburst','sfw', null, 25, 'image', true, array['стиль','sunburst'], 40),
  ('image', 'vibecode', 'gpt-image-2-vip',     'GPT Image 2 VIP (до 4K)','sfw', null, 22, 'image', true, array['4K','Премиум'], 50),
  ('image', 'vibecode', 'nano-banana-2',       'Nano Banana 2 (до 4K)', 'sfw', null, 20, 'image', true,  array['аниме','4K'], 60),
  ('image', 'vibecode', 'nano-banana-pro',     'Nano Banana Pro (до 4K)','sfw', null, 30, 'image', true, array['аниме','4K','premium'], 70),
  ('image', 'vibecode', 'nano-banana-2-lite',  'Nano Banana 2 Lite',   'sfw', null, 8,  'image', true,  array['эконом','быстрая'], 5),
  ('chat',  'vibecode', 'grok-4-6',            'NoYume 0.5',           'sfw', null, 3,  'message', true, array['rp','эконом'], 20)
on conflict (provider, api_id) do update set
  price_y = excluded.price_y,
  active = excluded.active,
  display_label = excluded.display_label;

-- Белый список свободного чата: NoYume 0.5 (grok-4-6) и NoYume 1.0 (grok-4-7)
update ai_settings set
  allowed_models = array['grok-4-6|NoYume 0.5', 'grok-4-7|NoYume 1.0'],
  updated_at = now()
where id = true;
