# SDD ledger — plan: docs/superpowers/plans/2026-10-15-noyume-site-polish.md

Plan: docs/superpowers/plans/2026-10-15-noyume-site-polish.md
Spec: запрос пользователя (чат) — «полностью рабочий сайт, которым можно пользоваться как настоящим»; 5 пунктов: настройки, языки ru/en, Yume-токены, чат-движок, профиль/меню.

Pre-flight: задачи делят файлы Router.tsx, Navbar.tsx, App.tsx, LanguageContext.tsx, index.css — правки последовательные, конфликтов интерфейсов между задачами нет. `Pre-flight: shared files, no conflicting interfaces`.

Rulings (setup):
- Ruling: субагентов-кодеров в среде нет (доступен только researcher-web) — исполняю inline по executing-plans; финальный ревьюер = self-review, зафиксировано прозрачным «Final review: self-review». — дешевле держать план в движении, чем штучно надумывать несуществующих агентов. Cost if wrong: одна пара глаз вместо двух.
- Ruling: коммиты не делаю (нет прямого запроса пользователя) — проверка выгоды через tsc + браузерные прогоны вместо commit-шагов. Cost if wrong: чтобы откатить, нужен git diff вручную.
- Ruling:自由贸易 тест-инфраструктуры нет (vitest/jest не установлены) — план уже строит «тесты» как браузерные клики и tsc; следуем этому форматату. Cost if wrong: регрессии ловятся руками, не CI.
Task 1: complete (generations.ts: loadFeed + save + clearGenerations; tests: tsc 0, live-клик генерация → F5 → карточка осталась ✓)
Task 2: complete (chatEngine.ts + Chat.tsx + route/menu/i18n; live: списание 283→276, ответ, reducers/персист после F5 ✓; Ruling: собственная цена чата 7 Y/сообщение — константа CHAT_MESSAGE_COST_Y до Venice)
Task 3: complete (Settings.tsx + route + шестерёнка в Navbar; live: язык RU⇄EN мгновенно и персист, 18+ вкл/выкл, сброс баланса 276→0, очистка ленты/чата с inline-подтверждением ✓)
Task 4: complete (Home: компактный hero 3/5+2/5, две кнопки Студия/Чат, py-16→py-10, gap-4→gap-3; visual-скрин 1440 ✓)
Task 5: complete (кейс баланс 0: «Не хватает 7 Y», записи нет; 18+ off: Миднайт disabled; tsc exit 0; eslint 0 errors/1 warning (pre-existing react-refresh); build 9.98s exit 0)

Final review: self-review (no subagent tool) — пройден по чек-листу code-reviewer:
- 18+ в ленте: GeneratedArtCard скрывает adult-генерации вне adult-режима (класс hidden + aria-hidden) — фикс от ревью-мысли, проверен кликами ✓
- Персист чата: LRU 6×20, битый JSON → пустой старт, не падает ✓
- Экономика: spend() единая точка списаний; Settings' resetBalance обнуляет и историю сессии (намеренно, подтверждено как фича «сброс») ✓
- Мелкая незакрытая деталь:思想政治 «Главная» кнопка в Settings ведёт на navigate('home') — ок; кнопка «Очистить баланс» сбрасывает и историю — ок.
Deferred minors (не критично, отложено): мобильный hamburger в Navbar не содержит отдельного пункта «Настройки» — вместо него иконка-шестерёнка видна прямо в шапке телефона; замечание снято.

- Ruling: «Профиль» исполняется как Настройки-страница (токены+язык+18++очистка) — отдельная auth-система в среде не подключена и не входит в этот заход. Cost if wrong: если пользователь хочет аккаунты — следующий заход (needs ключ/сервис).
