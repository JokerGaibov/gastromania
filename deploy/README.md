# Развёртывание Gastromania в Docker

> **ЧЕРНОВИК.** Ничего из этой папки ещё не запускалось в Docker (на машине разработки Docker нет). Полный отчёт, план переноса и статус проверки: [`docs/yandex-cloud-migration.md`](../docs/yandex-cloud-migration.md). Не запускайте на боевых данных, пока не пройден тестовый стенд (этап 1 плана).

## Состав

```
Dockerfile, .dockerignore, docker-compose.yml     приложение + nginx + certbot (корень проекта)
deploy/compose/single-vm.yml                      дополнение: всё на одной ВМ
deploy/compose/data-vm.yml                        вариант «две ВМ»: nginx для API на ВМ данных
deploy/nginx/                                     конфигурация nginx (шаблоны с подстановкой доменов)
deploy/env/*.example                              шаблоны переменных (без значений)
deploy/supabase-env-notes.txt                     что менять в .env стека Supabase
deploy/scripts/                                   gen-secrets.sh, init-tls.sh, render-sql.sh
deploy/backup/                                    backup.sh, restore-verify.sh, crontab.example
deploy/sql/                                       manifest.sql, post-restore.sql, telegram-webhook.sql.template
```

Боевые значения (`deploy/env/app.env`, `deploy/env/backup.env`, ключи `*.key`, `*.pass`) **в git не попадают** (см. `.gitignore`). Файлы `*.example` содержат только имена переменных.

## Порядок первого запуска (одна ВМ)

1. **ВМ и диски.** Загрузочный диск и отдельный диск данных (БД, Storage), смонтированный, например, в `/opt/gastromania/data`. Docker Engine и Compose. Файрвол: наружу только 80, 443 и SSH с доверенных адресов.
2. **Секреты.** `deploy/scripts/gen-secrets.sh` (пишет в файл, значения не выводит). Перенести значения в `.env` Supabase и в `deploy/env/app.env`.
3. **Supabase.** Скачать каталог `docker/` официального репозитория `supabase/supabase` на зафиксированной версии, записать версию в `docs/yandex-cloud-migration.md`. Заполнить `.env` по `deploy/supabase-env-notes.txt`. Запустить и дождаться готовности всех сервисов.
4. **Миграции.** Применить 21 файл из `supabase/migrations` по порядку (ролью `postgres`), затем шаблон Telegram (`render-sql.sh`) и данные по плану (раздел 9 отчёта).
5. **Сертификаты.** `deploy/scripts/init-tls.sh` (порт 80 свободен, DNS домена уже указывает на сервер).
6. **Приложение.**
   ```
   docker compose --env-file deploy/env/app.env \
     -f docker-compose.yml -f deploy/compose/single-vm.yml up -d --build
   ```
   Лучше собирать образ не на сервере (CI или ноутбук), отправить в реестр и на сервере выполнять `up -d` с `APP_IMAGE`.
7. **Проверка.** `curl https://<APP_DOMAIN>/api/health` (ожидается `{"status":"ok"}`); с токеном `?deep=1` проверяется путь до базы.
8. **Резервные копии.** Заполнить `deploy/env/backup.env`, создать файл парольной фразы (копию спрятать отдельно), запустить `deploy/backup/backup.sh full` вручную, затем `restore-verify.sh`, и только после этого включить `crontab.example`.

Два ВМ: приложение на одной (`docker-compose.yml`), на ВМ данных рядом с Supabase `deploy/compose/data-vm.yml`; приложение ходит на API по публичному адресу.

## Сохранность локальных изменений

Все изменения интеграции iiko и подготовки переезда на момент 2026-12-14 **не закоммичены** (коммиты запрещены до решения владельца). Страховочный архив рабочего дерева без секретов (`.env*`), без `.git`, `node_modules`, `.next` и исходников видео:

`/Users/a1/Desktop/Сайты для Ресторанов/Сайт для Gastromania.резерв-2026-12-14.tar.gz`

Он сделан **до** создания файлов этой папки: содержит состояние на конец интеграции iiko. Это временная страховка, а не замена git: после решения владельца изменения нужно закоммитить.
