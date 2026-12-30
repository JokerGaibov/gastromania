-- Расписание автоматической синхронизации меню iiko.
--
-- ЭТО НЕ МИГРАЦИЯ и не применяется автоматически: скрипт выполняется
-- вручную в Supabase SQL Editor один раз, ПОСЛЕ того как
--   1. применена миграция 20261211100000_iiko_menu_sync.sql;
--   2. на Vercel заданы CRON_SECRET, SUPABASE_SERVICE_ROLE_KEY и IIKO_*;
--   3. вручную выполнена первая синхронизация из /admin/menu.
--
-- Почему pg_cron, а не cron Vercel: на бесплатном тарифе Vercel (Hobby)
-- cron разрешён раз в сутки, а расписание чаще ломает деплой. pg_cron есть
-- в Supabase на любом тарифе и вызывает тот же защищённый endpoint.
-- Если у проекта Vercel Pro, можно вместо этого описать crons в vercel.json
-- (Vercel сам передаёт Authorization: Bearer $CRON_SECRET).
--
-- Перед запуском замените <CRON_SECRET> на то же значение, что задано на
-- Vercel. Секрет окажется в таблице cron.job, к которой есть доступ только
-- у администратора проекта Supabase. Менять секрет: cron.unschedule(...) и
-- повторный запуск скрипта с новым значением.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Полная синхронизация (меню + стоп-лист), каждые 10 минут.
select cron.schedule(
  'iiko-menu-full',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := 'https://xn--80aahwshepik3m.xn--80adxhks/api/iiko/sync?kind=full',
    headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>'),
    timeout_milliseconds := 60000
  );
  $$
);

-- Только стоп-лист (один лёгкий запрос к iiko), каждые 2 минуты.
-- Полный запуск уже обновляет стоп-лист, поэтому пересечение безопасно:
-- параллельный запуск блокируется в БД и просто пропускается.
select cron.schedule(
  'iiko-stoplist',
  '*/2 * * * *',
  $$
  select net.http_post(
    url := 'https://xn--80aahwshepik3m.xn--80adxhks/api/iiko/sync?kind=stoplist',
    headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>'),
    timeout_milliseconds := 30000
  );
  $$
);

-- Проверка: select jobid, jobname, schedule from cron.job;
-- Остановка:  select cron.unschedule('iiko-menu-full'); select cron.unschedule('iiko-stoplist');
