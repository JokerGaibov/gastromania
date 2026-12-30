# Интеграция iiko на production (Vercel + Supabase Cloud): выкладка и откат

Дата выкладки: 2026-12-30. Сайт: https://гастромания.москва (punycode `xn--80aahwshepik3m.xn--80adxhks`).

## Что выложено
- Миграция `supabase/migrations/20261211100000_iiko_menu_sync.sql` (аддитивная, идемпотентная) применена к боевой базе.
- Код (коммит «Интеграция меню iiko…») задеплоен на Vercel из `main`.
- Первый импорт: 109 блюд, 6 категорий, 14 в стоп-листе, 95 видимых (запуск вручную, `kind=full`). Повторный импорт: 0 добавлено, дублей нет.
- Автосинхронизация (pg_cron + pg_net, `supabase/scheduled/iiko-sync-schedule.sql`): задача `iiko-menu-full` (каждые 10 мин) и `iiko-stoplist` (каждые 2 мин). Работа подтверждена записями в `menu_sync_runs` и ответами 200 в `net._http_response`.

## Переменные окружения (Vercel, Production, имена)
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (Secret), `IIKO_API_KEY`, `IIKO_APP_ID`, `IIKO_CLIENT_SECRET`, `CRON_SECRET`. Значения в репозитории и документации не хранятся.
`CRON_SECRET` продублирован в `cron.job` (тело задач pg_cron) и локально в `~/Backups/gastromania/cron_secret.txt` (chmod 600). Смена: `vercel env rm/add CRON_SECRET`, `vercel redeploy`, затем `cron.unschedule` обеих задач и повторный запуск скрипта расписания с новым значением.

## Порядок (важен)
1. Резервная копия (`pg_dump -Fc`, схемы public/auth/storage) и проверка восстановления.
2. Миграция в боевую базу — ДО деплоя кода (`/admin/menu` читает новые колонки).
3. commit и push в `main` (автодеплой Vercel).
4. Разовый ручной импорт: `GET /api/iiko/sync?kind=full` с `Authorization: Bearer <CRON_SECRET>`.
5. Проверка, затем включение расписания.

## Резервная копия
Каталог `~/Backups/gastromania/2026-12-30_*-pre-iiko/` (вне проекта, chmod 700): `full.dump`, `public-schema.sql`, `row-counts.txt`. Содержит персональные данные, в git и в облако не попадает. Восстановление проверено: схема public и данные шести ключевых таблиц разворачиваются в чистой тестовой базе, число строк совпало с боевой.

## Откат
1. Остановить расписание: `select cron.unschedule('iiko-menu-full'); select cron.unschedule('iiko-stoplist');`
2. Откатить схему целевым скриптом `supabase/rollback/20261211100000_iiko_menu_sync.rollback.sql` (одна транзакция; удаляет только iiko-блюда, таблицы синка и 15 колонок; заказы, брони, пользователи и 9 ручных блюд не затрагиваются; проверен на реальном Postgres).
3. Вернуть деплой: `vercel promote` на `gastromania-3scvoo1qw` (прежний production). Порядок: сначала SQL, затем деплой.
4. Полное восстановление из `full.dump` — крайняя мера (потеряет данные, появившиеся после копии).

## Ограничения и замечания
- Граммовка не показывается: в iiko единица у всех блюд «порц»/«шт».
- 9 ручных блюд (source=manual) остались в базе, но на `/menu` и `/delivery` не показываются: публичное меню строится только из iiko.
- Админка (`/admin/menu`) и сценарии под входом проверены только на уровне кода и редиректов; визуальная проверка под реальной сессией — за владельцем.
- Стоп-лист в iiko живой: в сухом прогоне было 9, при импорте 14.
