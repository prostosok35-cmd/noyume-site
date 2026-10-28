-- Free-тариф получает НИЗКИЙ и СРЕДНИЙ класс цен, подписка открывает дорогое.
-- Дешёвые/средние инструменты (картинки 1–2 Y, музыка 4 Y, TTS 1–2 Y, звуки,
-- чат) доступны всем — без них бесплатный тариф был бы пустым и не показывал,
-- что сайт умеет. Видео (31 Y за 5 c) и правка — ярус Yume,
-- флагманские MiniMax H3 — Pro.

update ai_models set tier = null
 where kind in ('chat', 'image', 'tts', 'sfx', 'music');

update ai_models set tier = 'yume'
 where kind = 'video'
   and api_id not like 'minimax-h3-enhanced-%';

update ai_models set tier = 'yumePro'
 where kind = 'video'
   and api_id like 'minimax-h3-enhanced-%';

-- Правка картинки остаётся в среднем классе, но требует референса — Yume.
update ai_models set tier = 'yume' where kind = 'image-edit';
