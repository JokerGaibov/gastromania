# Gastromania — Project Master Document

> Read this before starting any development session. Update it after every significant change.

---

## Онлайн-оплата Сбербанка (2026-12-30, подготовка, платежи выключены)

> Полное описание: `docs/payments.md`. Блок 29 в `gastromania-tasks.md`.

- Код и миграция `20261230100000_sberbank_payments.sql` готовы, **миграция в боевую базу не применялась**, `PAYMENTS_PROVIDER=off` по умолчанию, реквизитов банка нет, push/deploy не выполнялись.
- Оплата: СБП → SberPay → карта; «оплачено» только после серверной сверки у банка (`getOrderStatusExtended`), у уведомления банка подписи нет; сумма берётся из БД; одна активная попытка на заказ; возвраты по `externalRefundId`; Telegram о paid-заказе — триггером один раз.
- **Security-аудит (2026-12-30):** доступ к заказу по владельцу/админу/подписанному гостевому токену (не по UUID); денежные поля заказа закрыты триггером даже для админа + журнал `order_money_audit`; один возврат в полёте; сверка с банком перед повтором любой денежной операции; `paid_after_cancel`; список «требует внимания» в админке; боевой режим не собирается без фискальных и сетевых условий. Чек-лист: `docs/payments-production-readiness.md`.
- Тесты: `npm run test:payments` — 44 (mock-провайдер + реальная миграция на PGlite — это не тесты банка).

## Миграция инфраструктуры в Yandex Cloud (2026-12-14, подготовка, ничего не развёрнуто)

> Полный отчёт и план: `docs/yandex-cloud-migration.md`. Порядок запуска: `deploy/README.md`. Блок 25 в `gastromania-tasks.md`.

- **Решение:** не принято. Идёт подготовка к переносу Next.js (Docker + Nginx) и self-hosted Supabase на российскую инфраструктуру (доступность Vercel и Cloudflare из РФ, хранение персональных данных в РФ). **Пока приостановлены:** применение production-миграций, импорт меню iiko и deploy на Vercel. Ресурсы Yandex Cloud не созданы, контейнеры не запускались, production Supabase и DNS не менялись, commit и push не делались.
- **Уточнения владельца:** домен в REG.RU, DNS в Cloudflare «только DNS» (менять NS не нужно, достаточно A-записей); **Telegram-уведомления о бронировании работали и считаются реализованными** (триггер `reservations_telegram_notify`, миграция `20260822090000`; уведомления по заказам по-прежнему не подключены); SMTP не подключён; юрлицо и плательщик Yandex Cloud не определены; размер боевой базы, Storage и регион Supabase неизвестны.
- **Найдено:** Telegram-триггер зашит с anon JWT, подписанным секретом облачного проекта. На новом стеке (другой `JWT_SECRET`) токен не пройдёт проверку Edge Function, поэтому после миграций нужен отдельный шаблон `deploy/sql/telegram-webhook.sql.template` (историческую миграцию не правим).
- **Рекомендация по конфигурации:** одна ВМ 4 vCPU / 16 ГБ / 100 ГБ с отдельным диском данных (≈ 5 500 ₽/мес по устаревшему прайсу, ориентир) вместо двух ВМ (≈ 6 000 ₽ и две точки отказа). Это отход от первой версии отчёта.
- **Не использовать Yandex Managed PostgreSQL под Supabase** (инженерный вывод: роли, схемы и расширения Supabase; `pg_net` и `supautils` в списке расширений Yandex не найдены).
- **Статус файлов подготовки:** собрано и проверено без Docker (standalone-сборка в чистом контексте, `/api/health`, шаблоны SQL на PGlite, подписи JWT). **Не проверено:** `docker build`, `docker compose`, `nginx -t`, скрипты резервного копирования с настоящими `pg_dump`/`pg_restore`/rclone, certbot. Всё это относится к этапу 1 (тестовый стенд).

---

## Интеграция меню iiko (2026-12-11, реализовано локально, НЕ применено к production)

> Подробности: changelog v0.1.40 ниже и Блок 24 в `gastromania-tasks.md`. Код написан и проверен локально; **миграция к боевому Supabase не применена, импорт не запускался, deploy не делался** (ждёт отдельного подтверждения владельца).

- **Принцип:** iiko — единственный источник меню (названия, категории, цены, фото, описания, состав, порядок, наличие, стоп-лист). Supabase — промежуточная копия последней успешной синхронизации. Сайт в iiko напрямую не ходит. Сотрудники ведут меню только в iikoWeb.
- **Доступ к iiko:** `POST /api/v2/access_token` с телом `{apiKey, appId, clientSecret}` (все три нужны; со старым `apiLogin` и `/api/1/access_token` этот ключ не работает). Переменные: `IIKO_API_KEY`, `IIKO_APP_ID`, `IIKO_CLIENT_SECRET`. Организация «Ресторан Доставка», внешнее меню «Доставка» (`externalMenuId 93853`) определяются автоматически. На 2026-12-11: 110 позиций (109 уникальных), 6 групп, 9 в стопе.
- **Новые страницы и узлы:** `/menu` (каталог с поиском и навигацией по категориям), `/delivery` читает тот же каталог, пункт «Меню» в `PublicHeader`, `/admin/menu` (панель синхронизации и журнал), `/api/iiko/sync` (защищён `CRON_SECRET`).
- **Чего нет, пока не выполнены шаги запуска:** см. «Что потребуется для первого боевого импорта» в changelog v0.1.40.

---

## Актуальный статус (синхронизировано 2026-10-09)

> Восстановлено по git, коду, Vercel и живой схеме Supabase. Если ниже по файлу что-то противоречит этому блоку (например, «миграция ждёт применения», `Navigation.tsx`, «домен не выбран»), прав этот блок. Старый текст не удалён: это история.

- **HEAD = `origin/main` = `1578669`** («fix: improve responsive layout across mobile and desktop», 2026-10-06). Рабочее дерево чистое, кроме неотслеживаемой папки `видео для сайта/` (219 МБ исходников, в git не нужна, лучше добавить в `.gitignore`).
- **Production:** деплой `dpl_9mmothHTSDR1QLZw8b6bCcyY4GHG`, `target=production`, `Ready`, создан 2026-10-06 09:13:48, то есть через 7 секунд после коммита `1578669`. Живёт на `main`.
- **Домен:** `гастромания.москва` (punycode `xn--80aahwshepik3m.xn--80adxhks`) привязан к проекту, HTTPS работает (HSTS). Алиасы: `gastromania-neon.vercel.app` и `gastromania-git-main-…vercel.app`.
- **Живая проверка прода (2026-10-09):** `/`, `/delivery`, `/register`, `/login`, `/privacy`, `/promotions` отвечают 200. `/admin` и `/account/orders` без сессии дают 307 (редирект на вход). Несуществующий URL даёт 404. **`/robots.txt` и `/sitemap.xml` дают 404.**
- **Vercel env:** `NEXT_PUBLIC_SUPABASE_URL` и `NEXT_PUBLIC_SUPABASE_ANON_KEY` стоят только для Production и Development. **Для Preview не выставлены** (это старая находка, она остаётся в силе).
- **Качество кода:** `npx tsc --noEmit` и `eslint` чистые, без ошибок и warning. Прежний warning про `useEffect` в `Hero.tsx` исчез: импорт удалён в `1578669`.
- **Ветки:** `feature/reservation-redesign` влита в `main`. `feature/creative-polish` содержит один невлитый коммит (`dd93d8c`, «Remove custom cursor entirely»). Это не критично.

### Миграции: что подтверждено на живой БД

Проверка read-only запросами с anon-ключом к проекту Supabase. Одного наличия файла в git для вывода «применена» недостаточно, поэтому для каждой миграции указано, чем подтверждено.

| Миграция | Статус | Чем подтверждено |
|---|---|---|
| `20260919100000_admin_order_editing` | **Применена** | таблица `order_revisions` отвечает 200; колонки `orders.paid_amount` и `pending_balance_amount` читаются; RPC `admin_update_order_items` существует (PostgREST подсказывает её реальную сигнатуру) |
| `20260921100000_customer_cancel_order` | **Применена** | RPC `cancel_own_order` отвечает собственным текстом «Требуется вход» |
| `20260923100000_menu_available_for_delivery` | **Применена** | колонка `available_for_delivery` читается, в ней реальные данные: 8 блюд `true`, 1 блюдо `false` |
| `20260923110000_menu_delivery_default_true` | **Не удалось проверить** | дефолт колонки не виден через anon REST. Влияет только на новые блюда, созданные без явного значения (форма админки всё равно передаёт значение) |
| `20260912100000_storage_upload_limits` | **Не удалось проверить** | лимиты бакетов недоступны без авторизации. Проверить: Dashboard → Storage → бакеты `menu-images` и `promo-images` → file size limit 5 MB и 4 MIME-типа |
| Все более ранние (2026-08-01 … 2026-09-11) | Применены | схема `orders`, `order_number` и остальное читается и работает |

Прежние записи в этом файле и в `gastromania-tasks.md` вида «миграция ждёт применения» устарели для трёх подтверждённых миграций.

### Что реализовано, но раньше не было отражено в документах

- **Commit `1578669` (responsive).** `h-screen` заменён на `h-dvh` в Hero, `min-h-screen` на `min-h-dvh` на страницах и в админке. В Contact убран горизонтальный скролл на 320–375 px и на 1024 px (`min-w-0`, `xl:gap-24`, нижняя граница `clamp` 2.25rem). Выпадающий календарь больше не выезжает за экран на узких телефонах. Удалён неиспользуемый `useEffect` в Hero. Подробности в changelog v0.1.36.
- **Публичная часть, чего нет в «Components — Detailed Map»:** `PublicHeader.tsx` (заменил `Navigation.tsx`, файл удалён), `CallToAction.tsx`, `MobileContactCTA.tsx`, `ScrollProgress.tsx`, `MagneticButton.tsx` (используются в `layout.tsx`, `Hero.tsx` и `PublicHeader.tsx`). То есть индикатор прогресса скролла и magnetic-кнопка из «Блока 11» фактически уже сделаны (коммит `27a3e78`). Кастомный курсор убран.
- **Страницы:** `/register`, `/forgot-password`, `/reset-password`, `/auth/confirm` (route handler), `/account/orders` (вкладки, детали, повтор, отмена), `/checkout`, `/delivery`, `/promotions`, `/privacy`, `/login`, `/admin/*` (reservations, menu, promotions, delivery, users, orders с редактором и историей правок).
- **Не существует:** `/account` (обзор), `/account/reservations`, `/account/favorites`, редактирование профиля, `/menu`, `robots`, `sitemap`, `not-found.tsx`, `error.tsx`, `opengraph-image`.

### Что реально осталось незакрытым

- **Критично для запуска:** оплата (провайдер не выбран, Блок 6.6–6.8; пока заказ остаётся `pending`, а Telegram-уведомления о заказах не подключены, 6.10, 9.3 и 9.4 для `orders`).
- **Критично для запуска:** `metadataBase` не задан (теперь известен домен). Нет `robots.txt` и `sitemap.xml`. Нет OG-изображения и нового фавикона. Нет `not-found.tsx`, `error.tsx` и `global-error.tsx`, сейчас стандартные страницы Next.js.
- **Критично для запуска:** юридические реквизиты (ИНН, ОГРН) в футере и `/privacy`. Email и соцсети.
- **Контент:** меню с ценами (Блок 4 и 12.11), фото шефа и команды, единственный оставшийся Unsplash на публичной главной (Hero). `SignatureDishes.tsx` скрыт с главной, но в файле Unsplash остался.
- **Не начато:** Яндекс.Метрика и Яндекс.Карты (10.4, 10.5), Блок 8 кроме заказов, Блок 4 (`/menu`, акции на главной, Storage-домен вместо Unsplash в `next.config.ts`).
- **Проверка руками:** вход под реальными admin и customer (см. чек-листы в Блоках 15–18 и 21 у `gastromania-tasks.md`), письма Supabase (Site URL, шаблон Reset Password, кастомный SMTP), прогон на реальных iOS и Android (10.9), Lighthouse (10.8).
- **Технический долг:** Preview-переменные Vercel; `.gitignore` для `видео для сайта/`; невлитая ветка `feature/creative-polish`; сужение Calendar tap-targets; 5 уязвимостей npm audit (транзитивные).

---

## Project Overview

**Gastromania** — реальный действующий ресторан в Москве (ул. 7-я Кожуховская, 9, ТРЦ «Мозаика», 3-й этаж, МЦК Дубровка). Публичный сайт (лендинг + бронирование + доставка) плюс full-stack приложение поверх Supabase: аутентификация, панель администратора, корзина/checkout, готовая архитектура онлайн-оплаты (провайдер ещё не выбран), Telegram-уведомления персоналу. Изначально проект стартовал как вымышленный Awwwards-портфолио-кейс (три звезды Мишлен, Копенгаген) — с 2026-08-01 полностью переведён на реальные данные; с 2026-09-12 публичный маркетинговый контент тоже заменён на реальные факты (v0.1.21). Визуальный премиальный стиль исходного дизайна сохранён везде.

- **Location in filesystem:** `/Users/a1/Desktop/Сайт для Gastromania`
- **Dev server:** `npm run dev` → `http://localhost:3000`
- **Status:** Активная разработка. Публичный контент и админ-панель (брони/меню/акции/доставка/пользователи/заказы) готовы; оплата ждёт выбора провайдера; часть контента (фото, часы работы, меню) ждёт данных от владельца — см. `gastromania-tasks.md`, Блок 12.

---

## Tech Stack

| Layer | Technology | Version |
|---|---|---|
| Framework | Next.js | 16.2.7 |
| Language | TypeScript | ^5 |
| Styling | Tailwind CSS | ^4 (via `@tailwindcss/postcss`) |
| Animation | Framer Motion | ^12.40.0 |
| Runtime | React | 19.2.4 |
| Font provider | Google Fonts (next/font) | — |

**No UI component library.** Everything is custom. No shadcn, no Radix, no Headless UI.

---

## Folder Structure

```
gastronomia/
├── main.md                        ← This file
├── next.config.ts                 ← Allows images.unsplash.com remote patterns
├── app/
│   ├── layout.tsx                 ← Root layout: fonts + metadata
│   ├── page.tsx                   ← Assembly page (imports all sections)
│   ├── globals.css                ← Design tokens, global utilities, CSS classes
│   └── components/
│       ├── Navigation.tsx         ← Fixed header + mobile overlay menu
│       ├── Hero.tsx               ← Full-screen parallax cinematic hero
│       ├── Story.tsx              ← Philosophy section with image mosaic + stats
│       ├── Chef.tsx               ← 50/50 portrait + biography section
│       ├── SignatureDishes.tsx    ← Interactive dish explorer with live image swap
│       ├── Reservation.tsx        ← Booking form, premium card UI, writes to Supabase
│       ├── reservation/           ← Reservation subcomponents (card UI + Supabase wiring)
│       │   ├── FieldShell.tsx     ← Shared field-card chrome (border/radius/shadow/focus)
│       │   ├── Calendar.tsx       ← Hand-rolled date popover (disables past + closed days)
│       │   ├── Dropdown.tsx       ← Generic listbox popover (time slots, guest count)
│       │   ├── PhoneField.tsx     ← RU phone mask input, no external dep
│       │   ├── icons.tsx          ← Hand-drawn line icons for the field set
│       │   ├── utils.ts           ← Mask/pluralization/email helpers + time/guest constants
│       │   └── actions.ts         ← "use server" — validates + inserts into `reservations`
│       ├── Gallery.tsx            ← Editorial grid with lightbox
│       ├── Contact.tsx            ← Address, hours, contact details
│       └── Footer.tsx             ← Minimal footer with Michelin notation
├── lib/
│   └── supabase/
│       ├── client.ts              ← Browser client, typed with `Database`
│       └── server.ts              ← Server client (cookies-based), typed with `Database`
```

---

## Components — Detailed Map

### Navigation.tsx
- Fixed header, `z-50`
- Transparent → `bg-[#0A0A0A]/95 backdrop-blur-md` on scroll (threshold: 60px)
- Scroll listener uses `{ passive: true }` — correct
- Mobile: full-screen overlay with staggered link entrance
- Hamburger animates to X via Framer Motion
- **Missing:** Active section highlight via IntersectionObserver

### Hero.tsx
- `h-screen min-h-[700px]` full-bleed
- Background image is `next/image` with `fill` + `preload` (Next 16: `priority` is deprecated in favor of `preload`) + `sizes="100vw"` — fixes LCP
- Parallax image via `useScroll` + `useTransform` (`imageY`, `textY`, `opacity`); `imageY`/`textY` collapse to `0%` when `useReducedMotion()` is true
- Three-line headline with clip-mask reveal (`overflow-hidden` + `y: "100%" → "0%"`)
- Two overlay layers: gradient-to-top + gradient-to-right for depth
- SVG fractal noise grain texture at 3% opacity
- Bottom-right metadata badge (courses / duration)
- Animated scroll indicator with infinite `y` loop
- Has a pre-existing unused `useEffect` import (see Known Issues #12)

### Story.tsx
- 12-column editorial grid layout
- Local `FadeUp` and `RevealLine` utility components (good pattern — reusable within file)
- Three-panel image mosaic (`2 col + 2 stacked`) separated by 1px gap (editorial)
- Statistics row: 4-up grid, stagger-animated on scroll entry
- `useInView` with `margin: "-10%"` for pre-entry trigger

### Chef.tsx
- `min-h-[90vh]` 2-column layout: portrait left, text right
- Portrait is `next/image` (`fill`) wrapped via `motion.create(Image)` so the scale/opacity entrance animation still applies
- Inner parallax on portrait image via `useScroll` scoped to section (`"-6%" → "6%"`); collapses to `0%` when `useReducedMotion()` is true
- Image has scale + opacity entrance animation
- Name badge floats over portrait with delayed entrance
- Chef timeline (3 entries) at base of right column
- **Issue:** No fallback if chef image fails to load (no `alt` fallback styling)

### SignatureDishes.tsx
- Four dishes in a data array with id, name, subtitle, season, description, image URL
- Left panel: clickable list with active state (border color + text opacity changes)
- Right panel: `sticky top-28` — image (`next/image` via `motion.create(Image)`) swaps via `AnimatePresence mode="wait"` (scale entrance)
- Description animated via `AnimatePresence`; on desktop it lives inside the sticky panel, on mobile it's a separate block below the list (see mobile fix below)
- Large ghost number overlay on image (10% opacity Playfair numeral)
- **Fixed (2026-08-09):** sticky panel now works on mobile too — see Changelog v0.1.8. Order swap (`order-1`/`order-2`) puts the image panel first visually; a `ResizeObserver` on the dish list feeds its measured height into the image wrapper's `min-height` so the sticky panel has room to pin; on mobile the panel shows a compact image + name/season caption only (full description moved to its own block below the list) since the original image+description content was nearly as tall as the list itself, leaving no real "stick window". Root cause of the *complete* failure (not just a short window) was `overflow-hidden` on the `<section>` — any non-`visible` overflow on a sticky element's ancestor silently breaks `position: sticky`. Removed it from the section and moved the (unrelated) local clipping it was doing down to the two children that actually need it (Header badge, dish list) to contain their `x` entrance-animation offsets.
- **Issue:** No touch/swipe navigation between dishes on mobile

### Reservation.tsx
- `bg-[#F5F0E8]` cream background — contrast reversal from surrounding dark sections
- 5-column / 7-column split on lg; right column holds a self-contained ~520px booking
  card (white, `rounded-[24px]`, soft shadow) rather than a stretched bordered box —
  redesigned from the original underline-style inputs into bordered field-cards
  (`FieldShell`) with hover lift and a bronze focus ring
- Grain texture overlay (SVG data URI, same as Hero — duplicated, still tracked as a
  Moderate known issue below)
- Fields: Имя, Телефон (RU mask), Email (optional), Дата (custom `Calendar` popover —
  disables past dates and the restaurant's closed days, Sun/Mon), Время (`Dropdown`,
  слоты 10:00–23:00 с шагом 30 минут), Гости (`Dropdown`, 1–20, correct RU pluralization; с 7 гостей показывается подсказка про подтверждение менеджером, отправку она не блокирует), Комментарий
  (240-char counter). No wine-pairing toggle in the form (dropped in the redesign —
  wasn't in the requested field set); the fact still shows in the left-column details
  grid.
- **Wired to Supabase (`reservation/actions.ts`, a Server Action):** validates
  server-side (name/phone/date/time/guests required, email format if present — mirrors
  the client-side `validate()`, since the client can't be trusted alone), reads the
  current session via `supabase.auth.getUser()` for `profile_id` (null if anonymous),
  inserts into `reservations` with `status: "new"` (see Known Issues below for why not
  `"pending"`), returns `{ok:true} | {ok:false, error}`.
- Submit flow has four states (`idle | loading | success | error`): loading disables
  the button and shows a spinner, success clears the form and shows the thank-you
  panel, error shows a dismissable-on-retry banner **without** wiping the guest's
  typed data. The client→server call is wrapped in `try/catch` — a *thrown* exception
  (network failure, misconfigured client) lands on the same error state instead of
  leaving the button stuck on "Отправляем…" forever (this was an actual bug caught
  during testing, not just a hypothetical).
- Double-submit guarded two ways: `disabled` on the button (native, blocks the click)
  and an `if (status === "loading") return` guard inside `handleSubmit` itself
  (defense in depth for programmatic/Enter-key resubmits). Verified experimentally:
  three rapid clicks on the submit button produced exactly one `POST` server-side.
- Required consent checkbox (`ConsentCheckbox.tsx`) before the submit button, linking
  to `/privacy` (new tab, so the client-only form state isn't lost). `consent_at` is
  set to the server's own timestamp at the moment validation passes — genuinely "when
  consent was given," not the column's `default now()`.
- **Issue:** Date input's *time zone* is unresolved — `reserved_at` is written as a
  plain `YYYY-MM-DDTHH:MM:00` with no offset (interpreted in the DB session's
  timezone), because the restaurant's real timezone doesn't exist anywhere yet
  (Этап 2 hasn't landed a real address). Revisit together with Блок 6.4's kitchen-hours
  timezone question once real operating data exists.

### Gallery.tsx
- 4-column editorial grid with `col-span` / `row-span` mixed sizes; thumbnails are `motion.button` (keyboard-focusable, were bare `div`s before) with `next/image`
- Hover overlay with caption reveal (CSS transition, no Framer)
- Lightbox: `AnimatePresence` fade + scale, click-outside to close, `next/image`
- Lightbox is keyboard accessible: Escape closes, ←/→ navigate between images, Tab/Shift+Tab trapped inside the dialog, `role="dialog"` + `aria-modal="true"`, focus returns to the triggering thumbnail on close
- Image URLs have search-and-replace for higher res in lightbox (`w=900` → `w=1400`)
- **Issue:** `row-span-2` grid items can cause layout issues on 2-col mobile

### Contact.tsx
- `contactItems` array stores JSX directly — works but couples data and view
- Three-word editorial headline with mask reveal
- 12-column grid: headline left, contact details right
- Contact detail rows separated by 8% opacity borders
- **Issue:** No map embed or visual location indicator
- **Issue:** JSX-in-data-array pattern is fragile; better as typed data + render function

### Footer.tsx
- Michelin stars rendered as Unicode `★` characters in bronze
- Legal links: Privacy, Accessibility, Press (all `href="#"`)
- Copyright year is dynamic (`new Date().getFullYear()`)

---

## Design System

### Color Palette

| Token | Hex | Usage |
|---|---|---|
| `--black` | `#0A0A0A` | Primary background (Hero, Story, Dishes, Gallery, Contact, Footer) |
| `--cream` | `#F5F0E8` | Primary text on dark; background for Chef, Reservation |
| `--off-white` | `#FAFAF8` | Defined but not currently used |
| `--warm-white` | `#EFEFEA` | Defined but not currently used |
| `--bronze` | `#8C7355` | Accent: italic headings, labels, separator lines, CTAs, active states |
| `--dark-bronze` | `#6B5840` | Defined but not currently used |
| `--charcoal` | `#1C1C1C` | Dark surface used in Chef portrait background |
| `--muted` | `#6B6760` | Defined but not currently used |
| `--border` | `rgba(245,240,232,0.15)` | Defined but components use inline rgba values instead |

**Opacity usage pattern (opacity modifiers on cream):**
- `/70` — primary body text
- `/55` — secondary body text
- `/50` — tertiary / italic text
- `/45` — labels, metadata
- `/35` — dimmed labels
- `/25` — ghost labels
- `/20` or lower — decorative separators

**Observation:** Several CSS variables are defined but components hardcode hex values inline. The design token system is partially used — this should be made consistent.

### Typography

| Role | Font | Weight | Style | Size Range |
|---|---|---|---|---|
| Editorial headings | Playfair Display (`--font-playfair`) | 400 | Normal + Italic | `clamp(2rem, 10vw, 9rem)` |
| Accent headings | Cormorant Garamond (`--font-cormorant`) | 300 | Italic | `text-xl` to `text-2xl` |
| Body copy | Inter (`--font-inter`) | 300–400 | Normal | `text-sm` (`0.875rem`) |
| UI labels | Inter via `.label-refined` | 400 | Uppercase | `0.6875rem` + `tracking-[0.2em]` |

**CSS utility classes defined in globals.css:**
- `.heading-editorial` — Playfair Display, weight 400, tracking -0.02em, line-height 0.95
- `.label-refined` — Inter, 0.6875rem, uppercase, letter-spacing 0.2em
- `.font-serif`, `.font-cormorant`, `.font-body` — font-family shortcuts
- `.nav-link` — underline animation via `::after` pseudo-element
- `.img-zoom` — overflow:hidden + child img scale on hover
- `.refined` — bottom-border-only form input/select/textarea style
- `.line-separator` — 1px × 60px bronze vertical rule

### Animation Patterns

**Two easing constants used across components:**
```ts
const ease = [0.25, 0.46, 0.45, 0.94] as [number, number, number, number]; // standard ease-out
const springIn = [0.16, 1, 0.3, 1] as [number, number, number, number];    // spring-like overshoot
```

**Pattern: Heading mask reveal**
Wraps `<motion.h* >` in `<div className="overflow-hidden">`. Animates `y: "100%" → y: "0%"` with `springIn` easing. Produces a theatrical clip-from-below effect.

**Pattern: Scroll-triggered fade-up**
`useInView(ref, { once: true, margin: "-10%" })` → `initial={{ opacity: 0, y: 40 }} animate={inView ? { opacity: 1, y: 0 } : {}}`. Used extensively.

**Pattern: Section parallax**
`useScroll({ target, offset: ["start end", "end start"] })` → `useTransform(scrollYProgress, [...], [...])`. Used in Hero (image + text) and Chef (portrait).

**Pattern: AnimatePresence swap**
Used in SignatureDishes (dish image + description) and Gallery (lightbox). `mode="wait"` ensures exit animation completes before enter begins.

**Pattern: Infinite animation**
Scroll indicator: `animate={{ y: [0, 8, 0] }}` with `repeat: Infinity`.

**Pattern: Reduced motion**
Global: root layout wraps the tree in `MotionProvider` (`app/components/MotionProvider.tsx`), which sets `<MotionConfig reducedMotion="user">` — Framer Motion automatically dampens transform-based `animate`/`initial`/`whileInView` animations for users with `prefers-reduced-motion: reduce`, without touching opacity fades. `globals.css` additionally has a CSS-level `@media (prefers-reduced-motion: reduce)` block for non-Framer CSS transitions (`.nav-link`, `.img-zoom`, etc.). Scroll-linked parallax (Hero's `imageY`/`textY`, Chef's `imgY`) isn't covered by `MotionConfig` — those two components call `useReducedMotion()` directly and collapse their `useTransform` output range to `0%` when true.

### Responsive Strategy

- Mobile-first with Tailwind breakpoints
- Primary breakpoints: `sm:` (640px), `lg:` (1024px)
- Container: `max-w-screen-xl mx-auto px-8 lg:px-16`
- Grid: mostly 1-col on mobile → 12-col on `lg:`
- Chef section: stacked portrait on mobile, 50/50 on `lg:`
- Dishes section: full-width stacked on mobile, 5/7 col split on `lg:`
- **Known issue:** Gallery `row-span` CSS doesn't collapse cleanly on 2-col mobile

---

## Reusable UI Patterns

These patterns exist informally across components and should eventually become shared utilities:

| Pattern | Currently in | Should extract to |
|---|---|---|
| `FadeUp` wrapper component | `Story.tsx` (local) | `lib/motion.tsx` or `components/ui/` |
| `RevealLine` component | `Story.tsx` (local) | Same |
| Heading mask reveal | All sections (duplicated) | Shared `<MaskReveal>` component |
| Section eyebrow (line + label) | All sections (duplicated) | Shared `<SectionLabel>` component |
| Easing constants | `Reservation.tsx`, `Story.tsx`, `Contact.tsx` | `lib/motion.ts` |
| Grain texture overlay | `Hero.tsx`, `Reservation.tsx` (duplicated) | Global CSS class or shared component |

---

## Known Issues

Resolved by Блок 1 (see Changelog v0.1.2): Hero LCP, missing `prefers-reduced-motion`, gallery lightbox keyboard accessibility, `<img>` → `next/image`, unused `motion` import in Footer, hardcoded copyright year.

Resolved by Блок 5 (see Changelog v0.1.9–v0.1.10): reservation form now writes to Supabase with server-side validation and proper loading/success/error states (was "submits to void"); the browser-native date input was replaced by a custom `Calendar` popover.

### Moderate (affects quality)
2. **Grain texture SVG is duplicated** in Hero and Reservation — should be a single global overlay or utility class.

### Minor (polish)
5. **CSS variables defined but not used consistently** — `--off-white`, `--warm-white`, `--dark-bronze`, `--muted`, `--border` are defined but components use raw hex values.
6. **Contact `contactItems` stores JSX in array** — Couples data and view, hard to maintain.
7. **No active section highlight in nav** — No IntersectionObserver tracking current section.
8. **No structured data (JSON-LD)** — No `Restaurant`, `LocalBusiness`, or `WebSite` schema markup. (Tracked in `gastromania-tasks.md` Блок 10, task 10.2.)
9. **No OG image** — `opengraph-image` not set; social sharing will have no preview. (Tracked in `gastromania-tasks.md` Блок 10, task 10.1.)
10. **Story `FadeUp` adds extra `div`** — The wrapper div can interfere with `overflow-hidden` heading reveal when nested.
11. **Gallery grid collapses poorly on mobile** — `col-span-2 row-span-2` on a 2-col grid creates oversized cells.
12. **`Hero.tsx` unused `useEffect` import** — found while working Block 1, out of scope there; dead code, one ESLint warning.

---

## Design Audit — Weaknesses vs. World-Class Standard

### What works well
- Typography hierarchy is editorial and intentional — Playfair + Cormorant + Inter combination reads as luxury
- Color restraint is correct — the bronze accent used sparingly creates distinction
- Whitespace between sections is generous and intentional
- Heading mask reveals feel cinematic
- The dish explorer interaction (list + sticky image swap) is strong
- Two-tone palette alternation (black sections / cream sections) creates good visual rhythm
- Grain texture adds tactile depth without being overdone

### What falls short of Awwwards standard

**Missing luxury signals:**
- No **custom animated cursor** — Every Awwwards-level site has a cursor that reacts to hover states. This is the most immediate marker of premium intent.
- No **page preloader / intro sequence** — Noma, Geranium, EMP all use a brief loading moment. It gives the browser time to load fonts and images before reveal, preventing FOUT.
- No **horizontal scroll moment** — Many Awwwards SOTD restaurant sites use a horizontal-scroll panel for the menu or gallery. Adds dimension.
- No **magnetic button effect** — Premium CTAs react to mouse proximity.
- No **scroll progress indicator** — A thin 1px bronze line tracking scroll progress is a common luxury signal.

**Motion gaps:**
- **No stagger on navigation links** — Desktop nav links appear instantly; a stagger entrance would be more refined.
- **No exit animations** between sections — Only enter animations exist.
- **Hero text timing feels slightly fast** — The `delay: 0.2` start is aggressive; premium sites wait 0.6–0.8s before text begins, allowing the image to establish.
- **Scroll indicator disappears too abruptly** — The opacity transform cuts off rather than fading elegantly.

**Visual gaps:**
- **No map or visual anchor for location** — The Contact section is text-only. A full-bleed map or architectural photography of the exterior is expected.
- **No press/awards strip** — World's 50 Best, Michelin stars — these should appear as a horizontal marquee or strip, not just mentioned in copy.
- **Gallery grid has inconsistent image ratios** — Some cells have awkward crops because aspect ratios aren't enforced per cell.
- **Reservation form has no elegance on mobile** — The grid collapses but the form still feels dense.

**Branding gaps:**
- **No favicon designed** — Uses Next.js default favicon.ico.
- **No OG image** — Essential for press coverage sharing.
- **Footer is too minimal** — Missing newsletter subscription, language selector (Copenhagen = international guests).

---

## Roadmap

Требования: `gastromania-spec.md`
Очередь задач: `gastromania-tasks.md`
Этот файл — справочник по текущему состоянию кода и дизайн-системе.

---

## Completed Tasks

- [x] **2026-06-07** — Project scaffolded (Next.js 16, TS, Tailwind 4, Framer Motion 12)
- [x] **2026-06-07** — Layout: Playfair Display + Cormorant Garamond + Inter fonts
- [x] **2026-06-07** — Design tokens established in `globals.css`
- [x] **2026-06-07** — Navigation component (transparent → frosted on scroll, mobile overlay)
- [x] **2026-06-07** — Hero section (parallax, heading reveal, scroll indicator)
- [x] **2026-06-07** — Story section (editorial grid, image mosaic, stats row)
- [x] **2026-06-07** — Chef section (50/50, inner parallax, timeline)
- [x] **2026-06-07** — Signature Dishes section (interactive list + AnimatePresence image swap)
- [x] **2026-06-07** — Reservation section (form, wine toggle, success state)
- [x] **2026-06-07** — Gallery section (editorial grid, lightbox)
- [x] **2026-06-07** — Contact section (editorial type, details grid)
- [x] **2026-06-07** — Footer (minimal, Michelin notation)
- [x] **2026-06-07** — TypeScript clean (0 errors after Framer Motion v12 variant fix)
- [x] **2026-06-07** — Project audit + `main.md` created

---

## Changelog

### v0.1.45 — 2026-12-30 — закреплённая навигация и кнопка «Наверх»
- **Шапка:** `PublicHeader` в варианте `solid` (все внутренние страницы) был `relative` и уезжал при прокрутке; теперь `sticky top-0 z-50`. Вариант `overlay` на главной уже был `fixed`. Побочный плюс: на внутренних страницах бургер-кнопка теперь доступна при открытом мобильном меню (раньше меню z-40 перекрывало шапку z-30).
- **Панели категорий `/menu` и `/delivery`:** `sticky top-[var(--public-header-h)]` вместо `top-0`, помечены `data-sticky-categories`. `--public-header-h = calc(5rem + 1px)` объявлена в `globals.css` (высота шапки h-20 + рамка); там же `scroll-padding-top` для нативных переходов по `#якорям`.
- **Переходы и подсветка:** `lib/stickyOffset.ts` (`getStickyOffset`) читает высоту шапки и панели категорий из DOM; вместо констант 150/140 px его используют `smoothScrollTo` в `MenuCatalog` и `DeliveryMenuGrid` и хук `useActiveCategory` (раньше порог 220 px). Заголовок категории встаёт ровно под панелью с зазором 16 px при любой ширине (на узком экране панель выше: поиск под чипами).
- **`app/components/BackToTop.tsx`:** круглая бронзовая кнопка 48 px со стрелкой, справа внизу, подключена один раз в `layout.tsx`, на `/admin` не показывается; проп `threshold` (по умолчанию 500 px). Появляется после 500 px, скрывается наверху, плавный скролл (мгновенный при `prefers-reduced-motion`, анимация появления отключается). Не перекрывает: закреплённые снизу элементы помечены `data-bottom-float` (корзина `CartBar`, кнопка звонка `MobileContactCTA`) — кнопка поднимается над ними; z-30 ниже мобильного меню, корзины и шапки; при фокусе в поле ввода (клавиатура на телефоне) скрыта; отступы учитывают `env(safe-area-inset-*)`. `viewport-fit=cover` не включался (изменил бы вёрстку всего сайта), поэтому на iPhone safe-area сейчас даёт 0, а кнопка опирается на системные панели Safari.
- **Затронуто минимально:** в `CartBar.tsx` и `MobileContactCTA.tsx` добавлен только атрибут `data-bottom-float`; логика корзины, iiko, backend, БД не менялись.
- **Проверено:** `tsc`, `lint`, `build`; Chromium на 1440, 820 и 390 px: шапка прижата (top=0) на `/`, `/menu`, `/delivery`, `/promotions`, `/privacy`, `/login`; панель категорий начинается ровно под шапкой (81 px) без перекрытия; кнопка «Наверх» появляется после 900 px прокрутки, по клику возвращает в 0 и прячется; на главной при ширине < 1024 стоит над кнопкой звонка.

### v0.1.44 — 2026-12-30 — новый телефон ресторана
- Номер для связи с рестораном: **+7 968 457-00-00** (`tel:+79684570000`). Заменён прежний +7 995 555-22-27 во всех местах сайта: контакты, подвал, плавающая кнопка звонка на мобильном, страницы ошибок, политика конфиденциальности, JSON-LD `telephone`. Прежний номер заказчик отводит под открытие шлагбаума у въезда; на сайте он не публикуется (место для него пока не определено).

### v0.1.43 — 2026-12-30 — правки заказчика: шеф-команда, имя, МЦК, адрес, позиционирование, hero
- **Команда кухни:** карточка «Абдулла Сезгин» убрана из `Chef.tsx` (фото у неё не было, в хранилище ничего не удалялось; `public/chef/ergun-dayi.jpg` — фото Эргюна Даи, осталось). Сетка команды `sm:grid-cols-3` → `sm:grid-cols-2`, чтобы две карточки заняли ширину ровно. Новый шеф не придумывался.
- **Имя:** в коде было «Рюстем Умидович» → «Рустам Умидович Гафуров» (написание «Рустем» в коде не встречалось, исправлено фактическое «Рюстем»).
- **МЦК:** «м. Дубровка» / «у метро Дубровка» → «МЦК Дубровка» / «у МЦК Дубровка»: шапка, hero, подвал, контакты (бейджи, абзац, подпись на карте, блок «Как добраться»), `lib/seo.ts` (title, description), метаданные `/menu` и `/promotions`, alt-тексты OG/Twitter. Картинки `opengraph-image.png` и `twitter-image.png` пересобраны: на них была вшита подпись «Метро Дубровка» (теперь «МЦК Дубровка», Inter Light, тот же цвет и положение).
- **Адрес:** «ТЦ «Мозаика»» → «ТРЦ «Мозаика», 3-й этаж» (контакты, подвал, JSON-LD `streetAddress`, SEO-описание, бейдж «Отдельный вход»). Остальное в адресе не менялось.
- **Позиционирование:** «восточная традиция» убрана из hero (подзаголовок: «Международная команда кухни. Соберите свой обед сами.»), цитаты в «Истории» («…там, где опыт разных стран встречается в современной подаче») и итоговой фразы «Команды кухни» («Международный опыт. Современная Gastromania.»). Названия, составы и описания блюд из iiko не затронуты. Биографии людей (Турция, Катар и т.д.) — фактические, оставлены.
- **Hero:** по второму уточнению заказчика «Где Ремесло Становится Искусством» заменено временным «Здесь будет ваш слоган» в той же трёхстрочной вёрстке и типографике (Здесь / будет ваш — курсивом золотым / слоган). Та же временная фраза поставлена в подвале вместо «Где ремесло становится искусством.». После утверждения слогана заменить оба места.
- **Не менялись:** iiko и расписание, Supabase/RLS, авторизация, бронирование/Telegram, корзина и заказы, оплата, DNS/Cloudflare, наработки Yandex Cloud.
- **Проверено:** `tsc`, `npm run lint`, `npm run build` чистые, 17 тестов iiko; на локальной production-сборке 4 ширины (1440, 820, 390, 360): старых формулировок нет, горизонтальной прокрутки и обрезаний заголовка нет.

### v0.1.42 — 2026-12-30 — интеграция iiko выложена на production
- Выполнено: резервная копия боевой базы (восстановление проверено), миграция `20261211100000` применена, commit и push в `main`, деплой Vercel, первый импорт меню (109 блюд, 6 категорий, 14 в стопе, 95 видимых; повторный импорт без дублей), включено расписание pg_cron (`iiko-menu-full` каждые 10 мин, `iiko-stoplist` каждые 2 мин).
- Проверено на боевом сайте: `/`, `/menu` (110 карточек = 109 блюд, одно в двух категориях; 0 битых фото; граммовки нет), `/delivery` (стоп-блюда скрыты), десктоп и мобильная ширина без ошибок консоли; `/admin` и `/account/orders` без входа ведут на `/login`; `/api/iiko/sync` без токена и с неверным токеном даёт 401; секреты в HTML отсутствуют; тестовая бронь дошла до Telegram (200) и удалена, броней снова 14.
- Данные клиентов сохранены: orders 2, order_items 3, reservations 14, profiles 2, auth.users 2, ручные блюда 9.
- Не проверено: `/admin/menu` и личный кабинет под реальной сессией; создание заказа и оплата (по условию не выполнялись).
- Runbook, порядок и откат: `docs/iiko-production-deploy.md`. DNS, Cloudflare, домен и настройки iiko не менялись; ресурсы Yandex Cloud не создавались.

### v0.1.41 — 2026-12-14 — подготовка к переносу на Yandex Cloud (локально, без развёртывания)
- **Документация:** `docs/yandex-cloud-migration.md` (аудит зависимостей, совместимость self-hosted Supabase, сравнение конфигураций и стоимости, постоянное хранение, резервные копии, план переноса данных, порядок миграции и откат, риски, открытые вопросы) и `deploy/README.md` (порядок первого запуска).
- **Изменения кода (минимальные, поведение на Vercel не меняется):** `next.config.ts` — `output: "standalone"` включается только при `NEXT_OUTPUT=standalone`, хост Storage для `next/image` берётся из `NEXT_PUBLIC_SUPABASE_URL` (плюс `IMAGE_EXTRA_ORIGINS` для старых ссылок в базе), жёстко прописанный облачный адрес убран; `proxy.ts` — `api/health` исключён из matcher; новый `app/api/health/route.ts` (`/api/health` — живость без авторизации; `?deep=1` — путь до базы, требует `Authorization: Bearer CRON_SECRET`); `.gitignore` — боевые `deploy/env/*` и ключи бэкапов вне git.
- **Новые файлы:** `Dockerfile` (три этапа, непривилегированный пользователь, HEALTHCHECK), `.dockerignore`, `docker-compose.yml` (app, nginx, certbot; тома кеша картинок, сертификатов, кеша nginx), `deploy/compose/single-vm.yml` и `data-vm.yml`, `deploy/nginx/` (лимиты частоты, кеш статики, потоковая отдача без буферизации, наружу только `/auth/v1`, `/rest/v1`, `/storage/v1`), `deploy/env/*.example`, `deploy/supabase-env-notes.txt`, `deploy/scripts/` (`gen-secrets.sh`, `init-tls.sh`, `render-sql.sh`), `deploy/backup/` (`backup.sh`, `restore-verify.sh`, `lib.sh`, `crontab.example`), `deploy/sql/` (`manifest.sql`, `post-restore.sql`, `telegram-webhook.sql.template`).
- **Исторические миграции не менялись.** Адреса и ключи окружения вынесены в шаблоны и переменные.
- **Проверено:** `tsc`, `eslint`, обычная сборка, 17 тестов iiko; сборка standalone в копии, повторяющей контекст Docker (без `.env*`, `scripts/`, `supabase/`, `deploy/`): успешно, standalone 42 МБ; запуск сервера из неё: `/` 200, видео отдаётся, `/api/health` 200, `?deep=1` 401 без токена и 503 при недоступном Supabase, `Cache-Control: no-store`; хост из `NEXT_PUBLIC_SUPABASE_URL` проходит проверку шаблонов `next/image`, чужой хост и чужой путь отсекаются; `gen-secrets.sh` (подписи JWT сверены независимо), `render-sql.sh`, SQL-файлы на PGlite (9 проверок); `bash -n` всех скриптов; YAML compose разобран.
- **Найдено по ходу:** в Next.js 16 любая причина отказа оптимизатора, включая «адрес разрешился в приватный IP» (VPN на машине разработчика), даёт один текст `"url" parameter is not allowed`. Это объясняет прежние отказы `/_next/image` при включённом VPN: различать по логу сервера.
- **Не проверено (нет Docker, nginx, shellcheck, rclone на машине разработки):** `docker build` и `compose up`, `nginx -t`, `init-tls.sh`, `backup.sh`, `restore-verify.sh` в работе, образ Supabase, Edge Function и `pg_net` в self-hosted.
- **Сохранность:** все незакоммиченные изменения (iiko и подготовка переезда) сохранены архивом рядом с проектом (`Сайт для Gastromania.резерв-2026-12-14.tar.gz`, без секретов, `.git` и исходников видео); коммитов нет.

### v0.1.40 — 2026-12-11 — интеграция внешнего меню iiko (локально, без применения к production)
- **Архитектура:** iikoCloud (только чтение) → серверная синхронизация (`lib/iiko/*`, service_role) → Supabase → сайт. Записи в iiko нет: нет ни одного метода изменения меню, заказов или оплаты. Секреты (`IIKO_*`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`) только серверные, без `NEXT_PUBLIC_`; в ошибках и логах они не печатаются (токен кешируется в памяти инстанса, из текста ошибок значения секретов вычищаются).
- **Миграция `20261211100000_iiko_menu_sync.sql` (идемпотентная, не применена):** колонки iiko в `menu_items` (`source`, `iiko_key`, `iiko_product_id`, `iiko_size_id`, `iiko_menu_item_id`, `iiko_sku`, `iiko_weight`, `iiko_measure_unit`, `iiko_modifiers`, `iiko_in_menu`, `iiko_stopped`, `iiko_stock_balance`, `site_hidden`, даты синхронизации); таблицы `menu_categories`, `menu_item_categories` (реальные группы iiko, отдельно от маркетинговой `menu_items.category`), `menu_sync_runs` (журнал и блокировка); функции `start_menu_sync`, `finish_menu_sync`, `apply_iiko_menu`, `apply_iiko_stoplist`, `get_public_menu` (выдаются только `service_role`, кроме публичной `get_public_menu`). **`create_order()`, `admin_update_order_items()`, `order_items`, `favorites` не менялись.**
- **Ключевое решение — `is_active` вычисляется триггером** для блюд iiko: `есть в меню iiko AND NOT в стопе iiko AND NOT скрыто на сайте`. Поэтому `/delivery`, `create_order()` и админка, уже читающие `is_active`, автоматически учитывают стоп-лист iiko, а «включить» блюдо из стопа вручную физически нельзя. Тот же триггер блокирует ручное изменение данных iiko (название, цена, фото, описание, флаги iiko), создание и удаление блюд iiko запросами от имени пользователя сайта; `service_role` и SQL Editor проходят. Админу остаются локальные настройки `available_for_delivery` и `site_hidden`; синхронизация их не перезаписывает.
- **Синхронизация (`lib/iiko/`):** `client.ts` (авторизация v2, кеш токена, таймаут 20 с, до 3 попыток при 429/5xx/сети), `normalize.ts` (чистые функции, 17 юнит-тестов), `sync.ts` (`runFullSync`, `runStopListSync`). Одна транзакция на запуск (`apply_iiko_menu`): либо всё, либо ничего. Защиты: пустой ответ и «нет видимых позиций» отклоняются; сокращение меню более чем вдвое отклоняется (ручной запуск может подтвердить); отсутствие `itemsGroups` / `terminalGroupStopLists` — ошибка формата, а не «пустое меню»; один запуск за раз (уникальный индекс, зависший >10 мин снимается). При любой ошибке в базе остаётся прежнее меню, блюда не скрываются.
- **Правила данных:** ключ строки `productId` (для многоразмерных `productId:sizeId`), один продукт в нескольких группах = одна карточка и несколько связей (так лежит «Картофель бэби с курдюком»); исчезнувшие позиции получают `iiko_in_menu = false` и остаются в базе, при возвращении восстанавливаются; позиция без цены скрывается с предупреждением; не-https фото отбрасываются; нет фото/описания/веса — `null`, ничего не выдумывается. Стоп: остаток ≤ 0; положительный остаток блюдо не блокирует.
- **Граммовка не показывается намеренно.** В данных iiko `weight` — число (30–695), а единица у всех блюд «порц» или «шт» (у продукта, не у веса). По правилу ТЗ граммы из порции не выводятся. `lib/menu/format.ts → portionLabel` показывает вес только для явно массовых/объёмных единиц (г, кг, мл, л). Нужен ответ владельца (см. вопросы).
- **`/menu`:** страница в стиле сайта (крем `#F5F0E8`, Playfair, бронза), липкая горизонтальная навигация по категориям (прокручивается внутри себя, страница не ползёт по горизонтали вплоть до 320 px), поиск по названию и составу (ё=е), карточки с фото, составом и ценой, недоступные блюда — приглушённое фото и пометка «Временно нет в наличии», заглушка вместо недоступного фото, skeleton-загрузка, состояния «ошибка» и «меню скоро появится». Подсветка текущей категории по положению секций (`useActiveCategory`, IntersectionObserver запаздывал на длинной странице). Пункт «Меню» добавлен в `PublicHeader` (десктоп и мобильное меню) и в `sitemap`.
- **`/delivery`** читает тот же `get_public_menu()` (одна база блюд), показывает блюда с `available && available_for_delivery`, сгруппированные по категориям iiko. **Если новой схемы в базе ещё нет или меню не синхронизировано, остаётся прежний запрос к `menu_items`** — работающая доставка не пропадёт до первого импорта. Корзина, `create_order()` и серверный пересчёт цены не менялись.
- **`/admin/menu`:** панель «Синхронизация с iiko» (кнопка, время последнего обновления меню, число блюд, стоп-лист, скрытые, категории, предупреждения iiko, журнал последних 10 запусков, сообщение о последней ошибке); блюда iiko показаны только для просмотра с бейджем «iiko» и локальными флагами «В доставке» / «Скрыть на сайте»; раздел «Убраны из меню iiko»; прежние ручные блюда вынесены в отдельный раздел (редактирование и удаление сохранены). Кнопка «Добавить блюдо» убрана, `/admin/menu/new` перенаправляет назад, редактирование блюда iiko перенаправляет в список. Ручной запуск проверяет роль admin на сервере (`syncMenuFromIiko`). Счётчик стоп-листа на дашборде не считает блюда, убранные из меню iiko.
- **Расписание:** `supabase/scheduled/iiko-sync-schedule.sql` (pg_cron + pg_net, выполняется вручную): полное меню раз в 10 минут, стоп-лист раз в 2 минуты на `GET|POST /api/iiko/sync?kind=full|stoplist` с заголовком `Authorization: Bearer <CRON_SECRET>`; без `CRON_SECRET` endpoint отвечает 503, с неверным — 401. **cron в `vercel.json` намеренно не добавлен:** тариф проекта определить не удалось, а на Hobby частое расписание ломает деплой. `/api/` закрыт в `robots.txt`.
- **Фото:** `**.selstorage.ru` добавлен в `images.remotePatterns` (хранилище Selectel; 25 из 25 проверенных ссылок отдали `image/jpeg`). Файлы весят 0,8–1,1 МБ каждый, поэтому показываются только через оптимизатор Next; `images.minimumCacheTTL` = 7 дней (имена файлов — хеши содержимого). `dangerouslyAllowLocalIP` включён только вне production (VPN на машине разработчика подменяет DNS на «приватные» адреса).
- **Прочее:** `tsconfig.json` — `allowImportingTsExtensions` (для `node --test` и скриптов); `package.json` — скрипты `test:iiko` и `iiko:dry-run`; `.env.example` дополнен; `scripts/test-iiko.ts` переведён на v2-авторизацию; `scripts/iiko-dry-run.ts` — сухой прогон на живом iiko без записи.
- **Проверено:** `tsc`, `eslint`, `npm run build` чистые. 17 юнит-тестов нормализации. Миграция на реальном Postgres (PGlite, 58 проверок): применение и повторное применение, первичный импорт, повторный без дублей, изменение цены/названия/фото, сохранение локальных флагов, новые блюда, скрытие и возврат, стоп-лист (в т.ч. остаток >0, `sizeId`), отказ при пустом и урезанном ответе, атомарность при битых данных, блокировка параллельных запусков и снятие зависшего, запрет правок данных iiko для роли authenticated, невозможность обойти стоп-лист, сохранность `order_items` после скрытия блюда. Playwright (Chromium) на живых данных iiko (109 блюд, 110 карточек, 9 в стопе): `/menu` и `/delivery` на 1440/820/390/320 без горизонтального скролла и ошибок консоли, навигация, поиск, пустой результат, подсветка категории, корзина, мобильное меню. Endpoint: 401/503, секреты в ответах не найдены.
- **Не проверено (нужен вход под admin и боевая база):** внешний вид и работа `/admin/menu` под реальной сессией, ручная синхронизация из админки, запись в боевой Supabase, расписание pg_cron, работа оптимизатора фото на Vercel (локально проверялась только разрешённость адреса), вход под customer и оформление реального заказа с блюдом iiko.

### v0.1.39 — 2026-10-09
- **Шапка на hero читается на любом фоне** (`PublicHeader.tsx`). Над hero (до скролла на 60 px) под шапкой появляется мягкий тёмный градиент (`from-[#0A0A0A]/75` → прозрачный, высота 128–144 px), у текста лёгкая тень, прозрачность ссылок поднята с 70% до 90%. При скролле градиент плавно исчезает, шапка становится плотной как раньше. Подпись под логотипом и «Брони» над hero светлее (`#C9AE86`), после скролла возвращаются к `#8C7355`. Активный пункт остался прежним золотым. Заодно исправлен hover у «Брони»: на тёмной шапке он становился чёрным и пропадал, теперь кремовый (на светлых внутренних страницах по-прежнему чёрный).
- **Время брони 10:00–23:00, шаг 30 минут** (27 слотов). `TIME_SLOTS` теперь строится функцией в `reservation/utils.ts`, тот же список использует серверная проверка. Раньше сервер вообще не проверял время.
- **Гости 1–20** (`GUEST_COUNTS`, `MAX_GUESTS = 20`). Лимит 6 был только в UI (`utils.ts` и текст слева); в базе `party_size int not null` без check-ограничений, поэтому **миграции и изменения в Supabase не потребовались**. Сервер проверяет целое число от 1 до 20 и отдаёт понятное сообщение, если больше (позвонить). С 7 гостей под полем появляется подсказка «Для больших компаний условия бронирования подтверждаются менеджером ресторана.», отправку она не блокирует.
- **Тексты слева в блоке брони:** убраны «начиная с 19:00» и «до шести гостей», вместо них «с 10:00 до 23:00» и фраза про большие компании.
- **Список времени перекрывался полем «Гости».** Причина: каждая обёртка поля анимируется framer-motion и образует свой слой, поздний по DOM сосед рисовался поверх `z-20` открытого списка. Исправление: обёртки Даты, Времени и Гостей получают `relative has-[[aria-expanded=true]]:z-30`, то есть слой поля поднимается, пока внутри открыт popover. `Dropdown` теперь держит выбранный пункт в видимой области списка (крутит только сам список, не страницу), `max-h-60`, `overscroll-contain`.
- **Не менялось (осознанно):** Telegram-функция и админка выводят «N гостей» без склонения («1 гостей»). Это было и раньше, на работу с числами больше 6 не влияет. Edge Function не трогалась, повторного деплоя не требует.
- **Проверено:** `tsc`, `eslint`, `npm run build` чистые. Playwright на production-сборке, ширины 375/390/430/768/1024/1366/1440/1920: 27 слотов, 20 вариантов гостей, выбор 23:00 и 12 гостей сохраняется, список времени кликабелен и лежит поверх «Гостей», календарь поверх соседних полей, горизонтального скролла нет. Серверная валидация проверена напрямую: 09:30, 23:30, 21 и 0 гостей, 2.5 гостя отклоняются. **Реальная бронь не отправлялась** (боевая БД и Telegram персонала).
- **Локальная особенность:** при включённом VPN `next start` не грузит hero-фон с Unsplash (`resolved to private ip 240.0.0.x`, защита Next от SSRF), в консоли 400 на `/_next/image`. На проде картинка отдаётся (200). Для скриншотов шапки подставлялась настоящая картинка с прода.

### v0.1.38 — 2026-10-09
- **Фото шефа Эргюна Даи в секции «Шеф-повар»** (`Chef.tsx`). Текстовый плейсхолдер «ЭД» заменён на реальный портрет (`public/chef/ergun-dayi.jpg`, 1254×1254, 88 КБ, исходник из папки `Фото_Эрдюган_Дайи`). `next/image` с `fill`, `sizes` 50vw на десктопе и 100vw на мобильном, `object-top` (лицо в верхней части кадра). На мобильном пропорция 4:5, на десктопе колонка тянется до высоты текста. Подпись с именем стоит на тёмном градиенте снизу, потому что фото на белом кителе. Анимация появления сохранена. Остальной компонент не менялся.
- **Из присланных четырёх фото использовано одно.** Не взяты: фото с логотипом MasterChef (чужой телебренд, в биографии шефа про шоу ничего нет) и два фото кухни с Рюстемом Умидовичем и ещё одним поваром (Эргюна на них не опознать). Фото с Рюстемом можно использовать для его карточки в «Команде кухни», если владелец подтвердит.
- **Проверено:** `tsc`, `eslint`, `npm run build` чистые. На production-сборке портрет загружается, горизонтального скролла нет на 1440 и 390 px.

### v0.1.37 — 2026-10-09
- **Production SEO и служебные страницы.** Задача из пункта 2 и 3 списка запуска (`gastromania-tasks.md`, Блок 23). Оплата, auth, RLS, БД не затрагивались.
- **`lib/seo.ts` (новый)** — одно место для production-домена (`https://гастромания.москва`), названия, описания, списка индексируемых путей, `NO_INDEX` и `pageMetadata()`. `SITE_ORIGIN` — тот же адрес в punycode: Next приводит `metadataBase` к punycode в canonical и `og:url`, поэтому и `robots.txt`, и `sitemap.xml`, и JSON-LD используют его же, а не смесь двух написаний.
- **`metadataBase`** задан в `app/layout.tsx`. Описание главной сокращено с ~190 до ~130 символов (иначе обрезается в выдаче), убрана фраза про «международную команду» из мета-описания.
- **Canonical** — у `/`, `/delivery`, `/promotions`, `/privacy` (через `pageMetadata`). У noindex-страниц canonical не задаётся: общий canonical `/` в корневом layout дал бы ложный адрес всем страницам.
- **`app/robots.ts`** — `Allow: /`, `Disallow: /admin, /account, /checkout, /auth/`, `Sitemap`. `/login`, `/register`, `/forgot-password`, `/reset-password` не закрыты в robots **намеренно**: у них `noindex`, а закрытый от обхода URL робот не откроет и noindex не увидит. Директива `Host:` не используется (Яндекс отказался от неё в 2018).
- **`app/sitemap.ts`** — 4 страницы: `/`, `/delivery`, `/promotions`, `/privacy`. `lastmod` только у `/privacy` (22.08.2026, дата в тексте страницы); у остальных не указан, реальной даты изменения нет, дату сборки подставлять было бы неправдой.
- **`noindex, nofollow`** на `/login`, `/register`, `/forgot-password`, `/reset-password`, `/checkout`, а также на всём `/admin` и `/account` (через metadata в layout).
- **Open Graph и Twitter card** (`summary_large_image`) для всех индексируемых страниц. **Найдено при проверке собранного HTML:** страница с собственным `openGraph` теряет `og:image` из файла `opengraph-image.png` (Next не подмешивает его), поэтому `pageMetadata()` указывает картинки явно. Без этого `/delivery`, `/promotions`, `/privacy` шарились бы без превью.
- **Иконки (временные, на основе существующего бренда):** знак «G» бронзой `#8C7355` на `#0A0A0A` как тонкая геометрическая линия (дуга и перекладина, без шрифта). Файлы: `app/icon.svg`, `app/favicon.ico` (16/32/48, заменил стандартную иконку Next.js), `app/apple-icon.png` (180, без скругления: iOS скругляет сам). Финального брендового логотипа нет — заменить файлами тех же имён.
- **OG-картинка 1200×630** (`app/opengraph-image.png`, `app/twitter-image.png`, alt-тексты): wordmark GASTROMANIA, знак G и строка «Ресторан в Москве · метро Дубровка». Отрисована из SVG один раз, шрифты в репозиторий не добавлялись. Содержит только реальные факты.
- **`app/not-found.tsx`** — в стиле сайта, с общей шапкой и футером, кнопки «На главную» и «Доставка». Статус 404 и `noindex` Next добавляет сам.
- **`app/error.tsx`** — «Страница не загрузилась», кнопка «Попробовать снова» (`unstable_retry`, как в документации Next 16), «На главную», реальный телефон, код ошибки (`digest`) для поиска в логах Vercel. **`app/global-error.tsx`** — на случай падения самого корневого layout: вся вёрстка inline, т.к. стили и шрифты там не работают.
- **JSON-LD `Restaurant`** вынесен из корневого layout в `RestaurantJsonLd.tsx` и выводится только на главной (раньше был на каждой странице, включая админку). Добавлены `@id`, `url`, `image`; `<` экранируется. Остались только реальные данные: название, адрес, телефон, круглосуточно. **Не добавлялись** (нет данных): рейтинг, отзывы, кухня, ценовой диапазон, email, соцсети, координаты, индекс.
- **Проверено:** `npm run build` и `lint` чистые. На production-сборке: `/robots.txt`, `/sitemap.xml`, `<head>` 9 страниц, 404 (статус 404, noindex, без горизонтального скролла на 1440 и 390 px), error boundary (статус 500, retry делает новый запрос, «На главную» работает; для проверки использовался временный маршрут, он удалён).

### v0.1.36 — 2026-10-06 (коммит `1578669`, задокументировано 2026-10-09)
- **Responsive-аудит и исправления**, затронуто 14 файлов. Документация к коммиту не обновлялась, запись восстановлена по diff.
- `Hero.tsx`: `h-screen` на `h-dvh`. На мобильном Safari `100vh` считает адресную строку скрытой, и нижняя кнопка «Забронировать столик» могла оказаться под тулбаром. `min-h-[700px]` оставлен. Заодно удалён неиспользуемый импорт `useEffect` (закрыт «Minor 12», lint теперь без warning).
- `Contact.tsx`: колонка заголовка получила `min-w-0` (иначе неразрывное слово «Прочувствуйте.» раздвигало сетку и давало горизонтальный скролл на 320–375 px). Нижняя граница `clamp()` заголовка 3rem → 2.25rem. Отступ сетки `gap-24` только с `xl` (1280px+): на 1024 px 11 промежутков по 96px сами шире контента, секция уезжала вправо.
- `reservation/Calendar.tsx`: выпадающий календарь `w-[min(300px,calc(100vw-5rem))]`, больше не выезжает за правый край на 320 px и не обрезается `overflow-hidden`.
- `min-h-screen` → `min-h-dvh` на `/account/orders`, `/checkout`, `/delivery`, `/forgot-password`, `/login`, `/privacy`, `/promotions`, `/register`, `/reset-password`, а также в `AdminShell.tsx` и `app/admin/layout.tsx`.
- Задел по «Найдено по ходу» от 2026-08-09 (~20 px горизонтального скролла на мобильном): часть случаев закрыта правкой Contact, остальные не перепроверялись.

### v0.1.35 — 2026-09-23
- **`/account/orders` разделён на две вкладки** — «Актуальные заказы» (new/accepted/preparing/ready/out_for_delivery) и «История заказов» (delivered/cancelled). По умолчанию открыты актуальные; у каждой вкладки своё понятное пустое состояние; сортировка от новых к старым. Вкладки на мобильном занимают ширину пополам, на десктопе сжимаются по содержимому.
- **Человекочитаемые статусы приведены к ТЗ** (`constants.ts`): `accepted → Принят рестораном`, `out_for_delivery → В пути`, `failed → Ошибка оплаты`, `refunded → Возврат`, `cancelled (оплата) → Оплата отменена`. У отменённого заказа статус оплаты не показывается — красное «Ожидает оплаты» рядом с «Отменён» только пугало бы.
- **«Подробнее»** раскрывает позиции с количеством/ценой/суммой, разбивку «Блюда / Доставка / Итого», адрес, комментарий и дату оформления. Если заказ правил ресторан — аккуратная отметка «Заказ был изменён рестораном по согласованию» (факт берётся из `order_revisions`, RLS отдаёт клиенту только ревизии его собственных заказов).
- **«Повторить заказ»** в истории — копирует состав в корзину, но **не создаёт заказ**: каждая позиция сверяется с текущим `menu_items` (существует, `is_active = true`, `available_for_delivery = true`), берётся **текущая** цена, а не старый `unit_price`; количество сохраняется; недоступные позиции не добавляются, а перечисляются пользователю поимённо. Если добавилось всё — переход на `/delivery`; если часть — остаёмся на странице, чтобы сообщение успели прочитать. Позиции кладутся поверх текущей корзины, а не вместо неё — уже набранное молча терять нельзя. Ни `payment_status`, ни `order_status`, ни `total`, ни `delivery_fee` из старого заказа не копируются.
- Не тронуты: отмена заказа клиентом, RLS, `/admin/orders`, платёжная архитектура.
- **Найдено и исправлено при визуальной проверке:** в развёрнутой карточке дублировались список позиций и строка «Итого» (краткая сводка + та же информация в деталях).
- Проверено: `npm run build`/`lint` чистые. Вёрстка проверена на 390px и 1440px через временную превью-страницу с мок-данными (customer-сессии в этой среде нет) — страница удалена сразу после проверки, в проект не попала.

### v0.1.34 — 2026-09-23
- **Дефолт `available_for_delivery` перевёрнут на `true`** — новая миграция `20260923110000_menu_delivery_default_true.sql`. Причина: возим почти всё, а заводить каждое блюдо и не забывать включать галочку оказалось неудобно — блюдо молча не появлялось в доставке. Теперь недоставочные позиции админ выключает вручную.
- Миграция — ровно один `alter column ... set default true`. Существующие строки не трогаются: Postgres при смене дефолта их не переписывает, поэтому у блюд, где сейчас `false` (в том числе выставленный вручную после 20260923100000), `false` и остаётся. Массового `update` намеренно нет. Предыдущая миграция не переписывалась.
- `MenuItemForm.tsx` — переключатель «Доступно для доставки» включён по умолчанию в форме создания. В форме редактирования показывается реальное значение из БД: `initial` там всегда приходит настоящим boolean, поэтому `?? true` срабатывает только для создания и не подменяет существующий `false`.
- `create_order()` и фильтр `/delivery` не менялись — условие осталось `is_active = true` + `available_for_delivery = true`.
- Проверено: `npm run build`/`lint` чистые.

### v0.1.33 — 2026-09-23
- **Доступность блюда в доставке перестала быть категорией.** Раньше `/delivery` показывал только `category = 'delivery'`, то есть категория работала техническим флагом — реальные блюда («узбекский», «фирменные блюда», десерты) в доставку попасть не могли, не сломав свою настоящую категорию.
- **Новая миграция `20260923100000_menu_available_for_delivery.sql`:** колонка `menu_items.available_for_delivery boolean not null default false`; бэкфилл `true` для всех блюд с `category = 'delivery'` (ничего не теряется); партиальный индекс под запрос витрины; `create_order()` пересоздана — теперь принимает позицию только если `is_active = true` **и** `available_for_delivery = true`, с уточнённым текстом ошибки. Сигнатура функции не менялась, поэтому хватило `create or replace` без `drop`.
- Бэкфилл написан как `... where category = 'delivery' and available_for_delivery = false` — повторный прогон миграции не «воскресит» флаг, снятый вручную в админке.
- **`/admin/menu`** — в форме создания и редактирования появился переключатель «Доступно для доставки» с пояснением, что стоп-лист сильнее. В списке блюд у доставочных позиций появился бейдж «Доставка».
- **`/delivery`** фильтрует по `available_for_delivery = true` + `is_active = true`. Стоп-лист по-прежнему сильнее флага: снятое с продажи блюдо не показывается даже помеченным доступным для доставки — это же условие продублировано внутри `create_order()`.
- Категория `'delivery'` осталась в `MENU_CATEGORIES` **только** ради уже существующих блюд, которым её проставили, пока она была флагом: убрать значение из списка — значит сломать их редактирование (серверная `validate()` отвергла бы неизвестную категорию). Подпись помечена как «(старая категория)». Реальный список категорий («узбекский», «десерты» и т.д.) ждёт решения владельца — придумывать его за него нельзя.
- **`admin_update_order_items()` намеренно не трогал:** он по-прежнему проверяет только `is_active`, без `available_for_delivery`. Админ правит состав заказа по согласованию с клиентом — запрет добавить недоставочное блюдо заблокировал бы легитимную замену «по договорённости». Если владелец захочет ужесточить — это отдельная правка одной строки.
- Проверено: `npm run build`/`lint` чистые; ни одного оставшегося фильтра по `category = 'delivery'` в коде; `/delivery` до применения миграции деградирует мягко («Не удалось загрузить меню», HTTP 200, без падения).

### v0.1.32 — 2026-09-23
- **Единая публичная навигация.** `Navigation.tsx` (только главная) заменён на `PublicHeader.tsx` с двумя вариантами: `overlay` — прежняя прозрачная шапка поверх hero со скролл-затемнением, подсветкой активной секции и плавным скроллом по якорям; `solid` — светлая шапка в потоке документа для всех внутренних страниц, якоря ведут на главную (`/#story`). На 9 внутренних страницах удалён дублированный мини-хедер с единственной ссылкой «На главную» — из него нельзя было попасть ни в меню, ни в акции, ни в кабинет.
- Состояние сессии для шапки вынесено в `lib/auth/publicNav.ts` (`getPublicNavState()`) — серверное определение, как и раньше, flicker «Войти → Аккаунт» не вернулся (проверено: текст шапки идентичен до и после гидратации на всех страницах). Аккаунт ведёт в `/admin` для admin и в `/account/orders` для customer; «Выйти» есть на всех публичных страницах, не только в `/admin`.
- Побочный эффект, принятый осознанно: `/privacy` стал `ƒ` (dynamic) вместо `○` (static) — как и `/` в v0.1.30, серверное чтение сессии требует cookies на каждый запрос.
- **Полноценная корзина на `/delivery`.** `CartBar` из статичной полоски стал раскрывающейся панелью: количество ±, удаление позиции, `quantity → 0` убирает позицию, «Очистить корзину» с подтверждением, живой пересчёт «Блюда / Доставка / Итого» (включая бесплатную доставку от порога) и предупреждение о недоборе минимальной суммы. Состав по-прежнему в `localStorage`, поэтому переживает переходы между страницами. На мобильном название позиции занимает отдельную строку — иначе сжималось до «Кебаб а…».
- **`/checkout`** — добавлена кнопка «← Вернуться к корзине». Количество ±/удаление там уже были; до `create_order()` состав остаётся корзиной и правится свободно.
- **Отмена неоплаченного заказа клиентом.** Новая миграция `20260921100000_customer_cancel_order.sql` с `cancel_own_order()` (security definer): проверяет `auth.uid()`, владение заказом (`profile_id = auth.uid()`, что заодно отсекает гостевые заказы), `order_status = 'new'` и `payment_status = 'pending'`, после чего меняет **только** `order_status` на `cancelled`. Клиент не получает никакого общего UPDATE на `orders` — RLS не менялась, единственная update-политика там по-прежнему `orders_admin_manage`. Заказ не удаляется: отменённый остаётся в истории.
- `/account/orders` — кнопка «Отменить заказ» с подтверждением «Отменить заказ #XXXX?», показывается ровно при `new` + `pending`. У оплаченного заказа самостоятельной отмены нет (дальше возврат средств — отдельный процесс после подключения провайдера). Отменённый заказ помечен бейджем «Отменён» и приглушён; статус оплаты у него скрыт — красное «Ожидает оплаты» рядом с «Отменён» только пугало бы.
- **Admin order editing (v0.1.31) не тронут:** RPC `admin_update_order_items()`, revision history, обязательное «Согласовано с клиентом», reason_code/reason_note, серверный пересчёт по `menu_items.price`, ограничение статусов `new`/`accepted`, отсутствие прямого UPDATE/DELETE на `order_items` — всё как было, ни один файл `app/admin/orders/*` в этой задаче не редактировался.
- Проверено: `npm run build`/`lint` чистые. Корзина проверена живьём на 390px и 1440px (Playwright, состав засеян в localStorage — в БД нет блюд с `category='delivery'`): ±, удаление, `quantity → 0`, очистка с подтверждением, пересчёт итогов, исчезновение панели при опустошении, консоль чистая. Шапка проверена на `/`, `/promotions`, `/delivery`, `/checkout`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/privacy` — все отдают полный набор ссылок, flicker отсутствует, мобильное меню открывается.
- **По ходу:** билд однажды упал с «next/font/google queries have exactly one entry» — это оказался повреждённый кэш Turbopack (dev-сервер был убит прямо перед сборкой), а не ошибка кода; `rm -rf .next` + пересборка всё починили. Сеть до Google Fonts при этом была доступна.
- Платёжный провайдер не подключался.

### v0.1.31 — 2026-09-19
- **Согласованное изменение состава заказа администратором** (сценарий: позиции нет в наличии, сотрудник созвонился с клиентом, согласовал замену). Платёжный провайдер не подключался, fake-возврат/fake-доплата не реализовывались.
- **Новая миграция `20260919100000_admin_order_editing.sql`:**
  - Таблица **`order_revisions`** — история правок: `order_id`, `changed_by` (→ profiles), `reason_code` (CHECK: `item_unavailable`/`customer_requested_swap`/`quantity_change`/`other`), `reason_note`, `customer_confirmed`, `old_items`/`new_items` (jsonb-снэпшоты состава), `old_total`/`new_total`, `old_comment`/`new_comment`, `created_at`. Старый состав не уничтожается — он лежит в `old_items` каждой ревизии.
  - `orders.paid_amount` (сколько реально оплачено, независимо от последующих правок `total_amount`) и `orders.pending_balance_amount` (непогашенная разница: `> 0` — нужна доплата, `< 0` — нужен возврат, `0` — расчёт закрыт).
  - **RPC `admin_update_order_items()`** (`security definer`) — единственный путь изменить состав существующего заказа, по образцу уже существующей `create_order()`: принимает только `menu_item_id`+`quantity`, цену читает сама из `menu_items` и проверяет `is_active`, сама пересчитывает subtotal/total, сама пишет снэпшот в `order_revisions`, сама считает финансовую разницу. Передать цену с клиента структурно невозможно — такого параметра у функции нет.
- **Закрыт ранее найденный пробел из production-аудита (Блок 13):** `order_items_admin_manage`/`order_items_admin_delete` (прямой UPDATE/DELETE на `order_items` для admin в обход пересчёта) удалены. Их ничто не использовало; теперь, когда появился первый реальный редактор состава, они бы стали обходным путём мимо RPC. После этой миграции у `order_items` осталась единственная политика — `select`; вся запись только через `create_order()`/`admin_update_order_items()`.
- **Гейт согласования:** без `customer_confirmed = true` RPC выбрасывает исключение и ничего не сохраняет — это не только UI-проверка, а условие в самой функции. Причина изменения обязательна; при `other` обязателен и текст причины.
- **Ограничения по статусу:** состав редактируется только в `new`/`accepted`. Для `preparing`/`ready`/`out_for_delivery`/`delivered`/`cancelled` кнопка не показывается (`constants.ts`) **и** RPC отказывает независимо от UI.
- **Финансовая разница (payment_status не трогается вообще):** при `paid` и `new_total ≠ old_total` считается `pending_balance_amount = new_total − paid_amount` и показывается в `/admin/orders` отдельным баннером «Нужно вернуть клиенту X ₽» / «Требуется доплата X ₽». `payment_status` остаётся `paid` — автоматическое «закрытие» финансового вопроса не делается. `paid_amount` самоинициализируется значением `total_amount` до первой правки (до этой фичи ничто не могло изменить total после оплаты, значит это и есть оплаченная сумма), поэтому повторные правки считают разницу от реально оплаченного, а не от промежуточного тотала. Для `pending`-заказов разница не ведётся — новый total просто становится суммой будущей оплаты (требование 7).
- **UI `/admin/orders`:** кнопка «Изменить заказ», редактор состава (quantity ±, удаление, добавление из активного меню, правка комментария), выбор причины, чекбокс согласования, «Было → Станет → Разница», отдельный экран подтверждения перед сохранением, сворачиваемая «История изменений» с диффом «Было/Стало» по каждой ревизии. Позиции, которых больше нет в активном меню, показываются отдельно помеченными («будет удалено») — молча их терять нельзя.
- **Telegram для изменения заказа не подключался** (требование 8) — никаких новых триггеров на `orders` не добавлено.
- Проверено: `npm run build`/`lint` чистые. **Живьём не проверялось** — миграция ещё не применена к БД, и в этой среде нет ни admin-сессии, ни доступа к живой базе (та же известная граница, что и во всех предыдущих задачах). Ручной чек-лист — в `gastromania-tasks.md`, Блок 17.

### v0.1.30 — 2026-09-15
- **Auth navigation UX-баг исправлен: убран flicker «Вход → Аккаунт», добавлен logout в публичную навигацию, admin теперь ведёт в `/admin` а не всегда в `/account/orders`.**
- **Корень flicker'а:** `Navigation.tsx` определял сессию собственным client-side `useEffect` (`supabase.auth.getUser()` после монтирования) — первый рендер всегда показывал «Вход», через мгновение подменялся. Исправлено переносом определения сессии на сервер: `app/page.tsx` стал `async`, сам вызывает `supabase.auth.getUser()` + читает `profiles.role` (тот же паттерн, что уже в `app/admin/layout.tsx`) и передаёт `accountHref`/`accountLabel`/`isLoggedIn` в `Navigation` пропсами. Client-side `useEffect` для этого убран из `Navigation.tsx` целиком — определять больше нечего, всё уже пришло с сервера. **Живым тестом подтверждено** (`curl` на raw HTML + Playwright до/после hydration): текст хедера идентичен на `domcontentloaded` и после `networkidle`, для анонимного визитора «Вход» присутствует в исходном HTML с первого байта, «Аккаунт»/«Выйти» отсутствуют полностью.
- **Компромисс, принятый осознанно:** `/` стал `ƒ` (dynamic) вместо `○` (static prerendered) — серверное определение сессии требует обращения к cookies на каждый запрос. Владелец явно предпочёл этот вариант («сначала корректно определить сессию server-side») лёгкому клиентскому фиксу («нейтральное состояние до hydration»).
- **`accountHref` теперь учитывает роль**, не только факт сессии — раньше и customer, и admin оба вели на `/account/orders` (баг: admin никогда не подсказывался идти в `/admin` через этот пункт меню). Теперь `canAccessAdminPanel(profile.role)` (`lib/auth/roles.ts`, не менялся) решает: `/admin` для admin, `/account/orders` для customer.
- **`app/admin/LogoutButton.tsx` стал переиспользуемым** — добавлен опциональный `className` (по умолчанию — прежние светлые классы, `/admin` и экран «Доступ запрещён» не изменились визуально ни на пиксель), редирект после `signOut()` сменён с `/login` на `/` (не только для нового публичного вызова — единая точка правды для logout, поведение одинаковое везде, а не два похожих, но разных компонента). `/admin` по-прежнему требует новый вход сразу после выхода — это гарантирует сам `signOut()` (инвалидирует refresh-токен) + `router.refresh()`, а не то, куда именно редиректим.
- **Публичная навигация теперь показывает «Аккаунт» + «Выйти» рядом** (не спрятано внутри `/admin`) — desktop и mobile меню, тем же `LogoutButton` с классами под тёмную тему вместо светлой.
- Проверено живьём (anon-состояние — то, что реально исправлялось): raw HTML содержит «Вход» с первого байта, `/admin` без сессии по-прежнему `307` на `/login?next=/admin`, консоль браузера чиста (кроме уже известного sandbox-специфичного Unsplash-400, не связан с этой правкой). **Логированное состояние (Аккаунт/Выйти для реального customer/admin, клик по «Выйти», после-logout поведение) не проверено живьём** — как и во всех предыдущих auth-задачах этого проекта, нет доступа к реальным учётным данным в этой среде. Логика идентична уже проверенной `admin/layout.tsx`, дополнительно защищена build/lint и структурным ревью, но финальный живой прогон — за владельцем (короткий чек-лист в отчёте).
- Проверено: `npm run build`/`lint` чистые.
- Payment provider не трогал, auth/RLS-архитектуру не менял — только откуда берётся и куда передаётся уже существующее знание о сессии/роли.

### v0.1.29 — 2026-09-15
- **Закрыт production-gap: полноценная регистрация customer.** До этого `/login` пускал только уже существующих пользователей — создать аккаунт можно было только вручную в Supabase Dashboard. Добавлены `/register`, `/forgot-password`, `/reset-password`, `/auth/confirm` (route handler). Backend/RLS/архитектура не менялись — вся защита (role='customer' по умолчанию, защита от самоповышения) уже существовала и просто используется как есть.
- **`/register`** (`RegisterForm.tsx`) — имя/email/пароль/подтверждение пароля/согласие с `/privacy` (переиспользован существующий `ConsentCheckbox`, `FieldShell`, иконки — ни одного нового UI-примитива). `supabase.auth.signUp()` без передачи роли — структурно невозможно создать admin через публичную форму: `handle_new_user()` (20260802000002) не читает role из meta, колонка `profiles.role` сама берёт `default 'customer'` из схемы (20260801000001). Профиль создаётся существующим триггером, вручную не дублировался.
- **Flow после регистрации определяется по факту ответа Supabase, а не жёстко закодирован** — `data.session` есть → подтверждение email отключено, сразу сессия и redirect на `next`; `data.session` нет → показывается «Проверьте почту», пользователь не считается вошедшим. **Живым тестированием с реальным Supabase-проектом подтверждено: подтверждение email включено** (обнаружено косвенно — все попытки регистрации пытались отправить письмо и уткнулись в лимит встроенного email-провайдера, см. ниже).
- Отдельно обработан задокументированный anti-enumeration нюанс Supabase: `signUp()` на уже зарегистрированный email при включённом подтверждении возвращает не ошибку, а `user.identities: []` без сессии — без отдельной проверки это выглядело бы как обычный «проверьте почту» для дубля. Показывается «Этот email уже используется».
- **Пароль:** минимум 8 символов, без надуманных требований к спецсимволам — ровно как просил владелец.
- **Человеческие ошибки** вместо технических Supabase-текстов: неверный email/пароль, email не подтверждён, email уже используется, пароль слишком простой, превышен лимит попыток — везде на русском, без stack trace.
- **`/forgot-password` + `/reset-password` + `/auth/confirm`** — стандартный для `@supabase/ssr` (v0.12.4, PKCE-совместимый) паттерн: `resetPasswordForEmail()` → письмо со ссылкой на `/auth/confirm?token_hash=...&type=recovery` → Route Handler делает `verifyOtp({token_hash, type})` server-side (может писать cookies, в отличие от рендера Server Component) → устанавливает настоящую сессию → redirect на `/reset-password` → `updateUser({password})`. `/reset-password` без активной сессии (устаревшая/чужая ссылка) показывает «Ссылка недействительна» вместо формы, а не молча отдаёт форму без защиты.
- **`/forgot-password` намеренно не раскрывает, существует ли email** — один и тот же ответ «если аккаунт существует, письмо отправлено» независимо от результата, **кроме** превышения лимита писем — эту ошибку показываем честно (не зависит от конкретного email, ничего не палит).
- **Найдено живым тестированием (важно для продакшена):** реальная попытка регистрации на живом Supabase-проекте уткнулась в `429 over_email_send_rate_limit` — у встроенного email-провайдера Supabase по умолчанию очень низкий лимit (гостевой SMTP без кастомной настройки). Заодно нашёл и исправил реальный баг: catch-блок при выброшенном (не возвращённом через `{error}`) исключении показывал жёсткий fallback-текст вместо прогона через `mapAuthError()` — теперь и `RegisterForm`, и `ResetPasswordForm`, и `ForgotPasswordForm` показывают понятное «Слишком много попыток» в обоих случаях (возврат ошибки и выброс исключения).
- `LoginForm.tsx` — добавлены «Нет аккаунта? Зарегистрироваться» и «Забыли пароль?», оба с сохранением `next`. Логика входа не менялась.
- Проверено живьём на реальном Supabase-проекте (не мокано): форма регистрации отправляет реальный `signUp()`, ответ подтвердил confirm-email включён; повторная попытка входа тем же (не созданным из-за rate-limit) email вернула «Неверный email или пароль» — подтвердило, что неудавшаяся из-за лимита регистрация не оставляет висячих неподтверждённых строк в `auth.users`. Client-side валидация (короткий пароль, несовпадение паролей) проверена без обращения к сети. Responsive 390px/1440px — все 4 новых экрана. **Полный цикл клика по письму подтверждения не проверялся** — нет доступа к реальному почтовому ящику в этой среде; тоже самое для входа существующим admin-аккаунтом — нет его учётных данных здесь, нужна ручная проверка владельцем.
- Проверено: `npm run build`/`lint` чистые, все 23 маршрута (было 19) собираются.
- **Ручной шаг в Supabase Dashboard** (детали — в отчёте владельцу): проверить Site URL / Redirect URLs включают `/auth/confirm` для текущего dev/production-домена; при регулярном использовании — настроить кастомный SMTP (лимита встроенного не хватит на реальный трафик регистраций/восстановлений пароля).
- Payment provider не трогал.

### v0.1.28 — 2026-09-12
- **Storage security hardening** — закрыт один из пунктов "B" из production-readiness чеклиста (v0.1.27): `menu-images`/`promo-images` bucket'ы принимали файл любого типа/размера. RLS (кто пишет — только `is_admin()`) не менялась и уже была корректна; добавлено ограничение ЧТО можно писать.
- **Новая идемпотентная миграция `20260912100000_storage_upload_limits.sql`** — `update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array[...]` на оба существующих bucket'а (не создаёт новых, не переписывает `20260911160000`/`20260911180000`). Лимит 5 МБ — с запасом под неотредактированное фото с телефона (текущее использование — превью ≤80px в админке, ≤1200px на публичных страницах), при этом ограничивает worst-case злоупотребление. MIME: `image/jpeg`, `image/png`, `image/webp`, `image/avif`.
- **Проверено перед написанием миграции, что она не сломает текущую загрузку**: оба `ImageUpload.tsx` вызывают `supabase.storage.from(...).upload(path, file, ...)`, передавая браузерный `File` напрямую — `@supabase/storage-js` в этом случае заворачивает его в `FormData` (не в `text/plain` по дефолту, который используется только для raw-строк/потоков), так что реальный `file.type` браузера доходит до Storage backend как есть. Существующие уже загруженные объекты не затрагиваются — Supabase Storage применяет `file_size_limit`/`allowed_mime_types` только к новым upload/update запросам, не ретроактивно.
- **`app/admin/menu/ImageUpload.tsx` и `app/admin/promotions/ImageUpload.tsx`** — добавлена client-side проверка (UX-подсказка, не защита): `accept` инпута сужен с `image/*` до точного списка 4 форматов; до отправки в Storage проверяются `file.type` (понятная ошибка «Неподдерживаемый формат…») и `file.size` (понятная ошибка «Файл слишком большой. Максимум 5 МБ.») — реальное ограничение остаётся в Storage, эти проверки только избавляют от лишнего round-trip к серверу на явно невалидном файле.
- Попутно (та же пара файлов, тот же повод) — `app/admin/promotions/ImageUpload.tsx:71` `alt=""` заменён на `alt="Текущее изображение"` — пропущен в аудите v0.1.27 (тот форк проверил `admin/menu/ImageUpload.tsx`, но не нашёл отдельный promotions-файл).
- **Не тронуто по прямой инструкции**: payment provider, `order_items_admin_manage`/`_delete` policy, работающая auth/orders/reservations-логика.
- Проверено: `npm run build`/`lint` чистые. **Миграция ещё не применена к живой БД** — ручной шаг для владельца, как и все предыдущие миграции в этом проекте (см. `gastromania-tasks.md`, «Ручной шаг» в конце Блока 14).

### v0.1.27 — 2026-09-12
- **Production-readiness audit** всего продукта (14 маршрутов, публика + admin) — навигация/auth/RLS, честность контента, media, брони/заказы, SEO/accessibility. Payment provider не подключался. Полный список находок — в отдельном отчёте владельцу; здесь только то, что реально исправлено.
- **Найден и исправлен реальный content-баг: `Reservation.tsx` всё ещё содержал остатки вымышленного копенгагенского концепта**, пропущенные в проходе v0.1.21 (тот трогал Contact/Footer/Hero/Chef/Story, но не Reservation): цены дегустационного меню в датских кронах («2 800 DKK», «1 400 DKK»), заголовок «Столик **на восемнадцать**» (вымышленная вместимость, противоречит реальному лимиту в 6 гостей чуть ниже) и упоминание закрытых дней («со вторника по субботу»), не подтверждённое владельцем и оптически спорящее с реальными часами «Круглосуточно» (v0.1.25). Убрал блок `details` (цены/длительность/дресс-код — ни один факт не подтверждён), переписал заголовок на «Столик / для вас / уже ждёт.», убрал упоминание конкретных дней недели (оставил только подтверждённые факты: начало в 19:00, до 6 гостей).
- **Найдены и исправлены 5 файлов с забытой датой основания «С 2018 года»** в дублирующихся header-блоках (`login`, `privacy`, `checkout`, `delivery`, `account/orders`) — заменено на «Москва · м. Дубровка», как в Navigation/Footer.
- **`app/privacy/page.tsx`** — фраза «если в будущем появится личный кабинет» была устаревшей (личный кабинет и привязка брони к аккаунту через `profile_id` уже реализованы, см. `reservation/actions.ts`) — переписана в настоящем времени.
- 3 мелких `alt=""` в admin (`admin/menu/page.tsx`, `admin/promotions/page.tsx`, `admin/menu/ImageUpload.tsx`) заменены на осмысленный alt.
- `Footer.tsx` — контраст ссылки «Конфиденциальность» поднят с `/25` до `/55` (WCAG AA для единственной функциональной legal-ссылки в футере).
- **Осознанно НЕ тронуто (архитектура, зафиксировано для отдельного решения):** Storage bucket'ы `menu-images`/`promo-images` созданы без `file_size_limit`/`allowed_mime_types`; `order_items_admin_manage`/`_delete` дают admin прямой UPDATE/DELETE на `order_items` в обход `create_order()` (не эксплуатируется ни одним текущим UI, но теоретически может рассинхронизировать `subtotal`); `metadataBase`/canonical не заданы (нужен реальный production-домен, инвентировать нельзя); OG-`image` отсутствует (нет реального фото).
- Проверено: `npm run build`/`lint` чистые. Полный production-readiness чеклист (A/B/C/D/E) — в отчёте владельцу и в `gastromania-tasks.md`.

### v0.1.26 — 2026-09-12
- **`Story.tsx` — блок «Ритуал и Место» переделан с 3 broken-image Unsplash-плейсхолдеров на реальное видео Gastromania.** Левый большой тайл «Кухня Gastromania» (`aspect-[16/10]`, col-span-2) — фрагмент `КУХНЯ_ШЕФ_Повар 1.mp4` 0.0–9.0с (9с, общий план работы кухни: огонь, нарезка, шеф, разлив масла). Правый верхний «Сезонные ингредиенты» — фрагмент `Десерты_драфт.mp4` 4.0–9.0с (5с, крупные планы кремовой отсадки/ягод). Правый нижний «Процесс приготовления» — отдельный, не пересекающийся по кадрам фрагмент того же `КУХНЯ_ШЕФ_Повар 1.mp4` 9.0–14.0с (5с, шпажка с гарниром, огонь, соус). Ни один фрагмент не повторён между тремя тайлами. Все клипы — H.264/`yuv420p`, `scale=720:1280`, `crf 26`, `faststart`, без звука (`-an`), + свой JPG-постер (для «Процесс приготовления» постер подобран вручную на кадре с огнём — midpoint попадал на кадр с сырым мясом крупным планом, для статичного превью неаппетитно).
- Добавлен всегда видимый (не только по hover) градиентный overlay + подпись на каждом тайле — раньше в этом блоке подписей не было вообще, только `alt`-текст. Grid-композиция не менялась (тот же `grid lg:grid-cols-3` + `flex-col` для правой колонки).
- **Найден и исправлен баг с мобильной вёрсткой этого блока** (не только новый — тот же паттерн был и в старой Image-версии): на mobile правая колонка не растягивалась под высоту левого тайла (grid `align-items:stretch` работает только внутри одной grid-строки, а на мобильном экране колонка уже не в одной строке с большим тайлом), из-за чего `flex-1`-дети без явной высоты схлопывались почти до нуля — второй и третий тайл существовали в DOM, но были практически невидимы. Исправлено — `aspect-[16/10] lg:aspect-auto` на этих двух тайлах, задаёт реальную высоту на мобильном и не мешает `flex-1` на десктопе.
- Ленивая загрузка — тот же `{imgInView && <video>}` (переиспользован существующий `useInView` секции) + явный `play()` в ref-колбэке; подтверждено — 0 `<video>` в DOM до скролла, все 3 монтируются и играют только при попадании блока во вьюпорт.
- Проверено: `npm run build`/`lint` чистые. Playwright 1440/390 — все 3 видео `paused:false`/`readyState:4` после скролла на обеих ширинах; на mobile подтверждён порядок «один большой блок + два под ним» после фикса layout-бага.
- Unsplash больше нигде в `Story.tsx` не используется.

### v0.1.25 — 2026-09-12
- **Реальные часы работы от владельца: круглосуточно.** `Contact.tsx` — блок «Часы работы» заменил честный плейсхолдер «Уточняется» на «Круглосуточно» (тем же визуальным стилем, что «Адрес»/«Метро», а не курсивным serviceholder-стилем). `app/layout.tsx` JSON-LD `Restaurant` получил `openingHoursSpecification` (все 7 дней, `00:00`–`23:59`), meta-description дополнено «Работаем круглосуточно». `gastromania-tasks.md` — пункт «Режим работы ресторана» убран из списка недостающих данных.
- **Осознанно не тронуто:** слоты бронирования (`reservation/utils.ts`, `TIME_SLOTS` 19:00–21:30) — это окно организованных броней, отдельная бизнес-логика, не факт «когда ресторан открыт»; трогать без отдельного запроса не стал.
- Проверено: `npm run build`/`lint` чистые.

### v0.1.24 — 2026-09-12
- **`Gallery.tsx` переписан в живую видео-галерею** — владелец счёл предыдущую версию (3 видео-тайла + 3 статичных poster-кадра как "фото") слабой и случайной. Вместо статичных постеров — 8 коротких (5–6с) смысловых сцен, вырезанных из 4 исходных видео (`atmosphere`/`kitchen`/`desserts`/`coffee`), не половинным делением по времени, а по реальным границам сцен внутри монтажа (найдены через покадровый контакт-лист, 1 кадр/сек, на все 4 исходника). Точки in/out и итоговые размеры — в отдельном отчёте перед этим коммитом (в диалоге с владельцем). Клипы вырезаны из **исходных** (ещё не пережатых) файлов на Desktop, не из уже сжатых версий — чтобы не терять качество на двойном перекодировании.
- Каждый клип: H.264/`yuv420p`, `scale=720:1280`, `crf 26`, `preset medium`, `movflags +faststart`, **без звуковой дорожки** (`-an` — сайт всегда рендерит видео `muted`, звук не нужен). Плюс собственный JPG-постер на каждый (кадр внутри клипа, не всегда середина — для `kitchen-action` постер подобран вручную, чтобы не попасть на смазанный кадр в движении).
- Grid-композиция сохранена тем же словарём spans, что был (один большой 2×2-якорь, один высокий 1×2, один широкий 2×1, остальные 1×1) — просто расширена под 8 тайлов вместо 6.
- Убраны 3 неудачных статичных poster-тайла (Интерьер/Блюда/Кухня из v0.1.23.1) и 3 старых полноразмерных gallery-видео (`gastromania-atmosphere.mp4`/`-coffee.mp4`/`-desserts.mp4`, ~15MB) — заменены новыми короткими клипами в `public/videos/gallery/`. Старые файлы физически удалены (не использовались больше нигде — проверено `grep`).
- **Лайтбокс и вся фото-логика Gallery удалены** — с уходом последнего фото-тайла (`Image`, `AnimatePresence`, keyboard-nav, `useState`/`useEffect` для диалога) код стал бы мёртвым; тайлы теперь только видео, hover уже показывает подпись, отдельный полноэкранный режим не запрашивался.
- Ленивая загрузка не изменилась по механике — тот же `{inView && <video>}` (переиспользован `useInView({once:true})`) плюс явный `play()` в ref-колбэке (см. v0.1.23) — подтверждено: 0 `<video>`-элементов в DOM до скролла к галерее, все 8 монтируются и начинают воспроизведение только при попадании секции во вьюпорт, ни один не грузится при первой отрисовке `/`.
- Проверено: `npm run build`/`lint` чистые (по ходу поймал и убрал свой же неиспользуемый `ease` в новом `Gallery.tsx`). Playwright 1440/390 — все 8 видео подтверждены `paused:false`/`readyState:4` после скролла на обеих ширинах, до скролла — 0 видео-элементов. Console `400` (4 шт, Hero+Story Unsplash) — тот же известный sandbox-баг, не новый и не в рамках этой правки.
- **Не трогал Hero** (остаётся статичным изображением, как и просили) и backend/auth/orders/RLS/payment/Telegram.

### v0.1.23 — 2026-09-12
- **Реальный телефон `+7 995 555-22-27`** добавлен как кликабельная `tel:+79955552227` ссылка в четырёх местах: `Contact.tsx` (новый блок «Телефон» между «Адрес» и «Метро»), `Footer.tsx` (под адресом), `app/layout.tsx` JSON-LD (`Restaurant.telephone`), и новый `MobileContactCTA.tsx` — плавающая круглая кнопка-звонок, видна только на мобильной ширине (`lg:hidden`), фиксирована `bottom-6 right-6`, не влияет на layout других секций. Проверено: старый датский номер/email (`+45 12 34 56 78`, `reservations@gastronomia.dk`) оставался в `app/privacy/page.tsx` (не был задет в v0.1.21) — найден через `grep` по всему `app/`, убран; реального email от владельца по-прежнему нет, поэтому строку с email не заменил на выдумку, а убрал целиком, оставив только телефон.
- **5 реальных видео с Desktop** — сначала предварительный анализ (ffprobe: разрешение/fps/кодек/длительность/размер каждого исходника), затем перекодировка через `ffmpeg` (H.264/AAC, `scale=720:1280`, `crf 26`, `preset medium`, `movflags +faststart`) + JPG-постер на каждый — общий вес вырос с нативных ~78MB (при `crf 23`/1080p) до **~26MB на все 5** после A/B/C-тестирования настроек, что комфортно укладывается в `public/videos/` без раздувания деплоя (отдельный сторонний видео-хостинг не понадобился). Один общий уровень качества оказался достаточным — отдельный «облегчённый мобильный» вариант не понадобился.
  - **Важная самокоррекция по ходу задачи:** первый проход анализа (по 1-2 кадрам на файл) ошибочно принял 5 видео за случайные склейки разных сцен и решил, что `Кофейня_драфт.mp4` снята в чужом кафе — на основе этого владельцу был задан вопрос, и получен ответ «резать по сценам». После этого был сделан плотный покадровый (каждые 2 сек) контакт-лист по всем 5 файлам — выяснилось, что все они являются профессионально смонтированными промо-роликами с внутренними склейками по смыслу (не случайными), а `ESPRESSO.RU` на кадре — часть экосистемы Gastromania (подтверждено владельцем отдельно), и `Сопровождающее.mp4` содержит графику с реальным телефоном ресторана, подтверждающую подлинность. Ошибка была явно сообщена владельцу, вопрос переспрошен — итоговое решение: **использовать все 5 целиком, без нарезки**.
  - Размещение (подтверждено владельцем): `Сопровождающее.mp4` → `Contact.tsx`, заменил текстовый плейсхолдер карты (API карты по-прежнему не подключён — не было необходимости) на видео проезда/парковки с градиентом и подписью адреса поверх. `КУХНЯ_ШЕФ_Повар 1.mp4` → новая кинематографическая полоса в `Chef.tsx` между био шефа и сеткой «Команда кухни» (портрет-плейсхолдер «ЭД» не тронут — видео не выдаёт себя за портрет шефа). `Сопровождающее_Драфт 2.mp4`/`Кофейня_драфт.mp4`/`Десерты_драфт.mp4` → три плитки в `Gallery.tsx` (Атмосфера/Кофейня/Десерты), заменили 3 из 6 Unsplash-плейсхолдеров; оставшиеся 3 (Интерьер/Блюда/На кухне — реальных фото под них пока нет) остались как честные плейсхолдеры с пометкой «(временное фото)» в `alt`, только у заменённых тайлов эта пометка убрана.
  - **Производительность:** ни одно видео не грузится на `/` сразу — каждое смонтировано в DOM только через `{inView && <video>}` (переиспользован существующий паттерн `useInView({once:true})`), `preload="none"`, так что байты видео не запрашиваются, пока секция не появится во вьюпорте. Hero остаётся статичным изображением — подходящего видео для этого места не нашлось, по решению владельца.
  - **Найден и исправлен реальный баг:** атрибут `autoPlay` на условно смонтированном `<video>` ненадёжно срабатывал в headless Chromium (видео догружалось — `readyState 4` — но оставалось на паузе); подтверждено, что это не политика браузера (ручной `video.play()` через консоль срабатывал мгновенно без ошибки). Исправлено явным вызовом `el.play().catch(() => {})` в ref-колбэке на все 5 `<video>` — подстраховка поверх атрибута `autoPlay`, не замена (poster остаётся видимым фолбэком, если `play()` всё же будет заблокирован политикой реального браузера).
  - Лайтбокс `Gallery.tsx` (клик → полноэкранный просмотр) теперь работает только по фото-плиткам — видео-плитки уже показывают движение инлайн, отдельный полноэкранный режим для них не добавлялся.
- Проверено: `npm run build`/`lint` чистые (тот же единственный существующий warning в `Hero.tsx`, новых ошибок нет). Playwright на 1440px и 390px — все 5 видео подтверждены `paused:false`/`readyState:4` на обеих ширинах, 3 `tel:` ссылки найдены на странице, отсутствие layout shift проверено визуально, мобильная плавающая кнопка звонка видна и не перекрывает контент. Console-ошибки `400` на Unsplash — тот же известный sandbox-DNS баг из v0.1.21 (не связан с этой правкой, не реальный баг).
- **Не подключался платёжный провайдер, не трогался backend/auth/orders/RLS/Telegram.** Видео и постеры (~26MB суммарно) ещё не закоммичены — ждут подтверждения владельца перед commit.

### v0.1.22 — 2026-09-12
- **`SignatureDishes` скрыт с публичной главной**, по прямому решению владельца сразу вслед за v0.1.21 — описывал вымышленные блюда нордической кухни, не соответствующие реальной (турецкой/ближневосточной) команде. `app/page.tsx` больше не рендерит `<SignatureDishes />` — **компонент не удалён**, файл и вся его архитектура (интерактивный список, sticky-панель фото, снэпшот layout под мобильный/десктоп) остаются нетронутыми для будущего реального меню.
- Починены два прямых следствия скрытия секции (не более того — не расширял правку сверх необходимого): пункт «Меню» (`href="#dishes"`) убран из `Navigation.tsx`, «Посмотреть меню» убрано из `CallToAction.tsx` — обе ссылки вели бы в никуда (якорь `#dishes` больше не существует на странице). Не заменил их на дубли `/delivery` — там уже есть отдельный пункт «Доставка»/кнопка «Заказать доставку», указывать на то же самое дважды было бы лишним. Заголовок CTA-блока поправлен под новый состав кнопок («Стол, меню или доставка» → «Стол или доставка»).
- `gastromania-tasks.md`, Блок 12 — добавлена задача 12.11 «вернуть `SignatureDishes` после реального меню», с явным чек-листом (реальные блюда, снова включить импорт, по желанию вернуть пункты меню в навигацию/CTA).
- Проверено: `npm run build`/`lint` чистые.

### v0.1.21 — 2026-09-12
- **Публичный контент и production polish — вне очереди, по прямому запросу владельца.** Заменён почти весь вымышленный демо-контент (Копенгаген, три звезды Мишлен, вымышленный шеф «Элара Восс», World's 50 Best, «100 км радиус закупок», «18 гостей», выдуманные email/телефон/соцсети) на реальные факты о ресторане. Backend (auth/admin/orders/RLS/payment-архитектура/Telegram) не тронут — только публичные страницы и контент. Платёжный провайдер не подключался.
- **`app/components/Chef.tsx` — полностью переписан.** Реальный шеф Эргюн Даи, биография — точный текст владельца без изменений (только разбит на абзацы). **Фото шефа нет — сознательно не использован stock/AI-портрет** (это было бы хуже, чем совсем без фото): вместо `<Image>` — премиальный текстовый плейсхолдер (моно-инициалы «ЭД» на тёмном фоне, те же пропорции grid/aspect, что и у фото) — замена на реальное фото потом будет заменой одного элемента, не переделкой layout. Добавлена секция «Команда кухни» — три карточки (Рюстем Умидович, Хайри Алпарслан, Абдулла Сезгин), тоже без фото. Убрана вымышленная «timeline» (Kikunoi/Geranium/2018) — реальных дат основания нет.
- **`app/components/Story.tsx` — About/концепция переписаны.** Текст про «поле → кухню → стол», «100 км радиус», «один приём гостей» — убран (ничего из этого не соответствует реальному ресторану). Заменён на текст о международной команде (страны из био шефов), гастрономии, гостеприимстве — без дат/наград/фамилий владельцев. **«Awards row»** (3 звезды Мишлен / 18 гостей / #4 World's 50 Best / 100 км) удалён целиком — вместо выдумывания замены поставлена **реальная** география команды (Турция/Катар/ОАЭ и Оман/Украина/Ирак/Россия) в том же визуальном ритме.
- **`app/components/Contact.tsx` — переписан под реальный адрес.** Москва, ул. 7-я Кожуховская 9, ТЦ «Мозаика», м. Дубровка, три преимущества локации (рядом с метро / отдельный вход через трап / собственная парковка) — все три факта от владельца, не выдуманы. Часы работы — честно `«Уточняется»`, не подставлены вымышленные (в отличие от старого «Вторник–Суббота, 19:00»). Fake email/phone (`reservations@gastronomia.dk`, датский номер) и мёртвые ссылки на Instagram/Pinterest (`href="#"`) — удалены целиком, не заменены на другие выдумки. Добавлен плейсхолдер под карту (без подключения Яндекс.Карт или другого API — не было необходимости, задача явно просила не тащить лишнюю интеграцию).
- **`app/components/Footer.tsx`** — «Копенгаген · С 2018 года» → «Москва · м. Дубровка»; «Три звезды Мишлен» (полностью выдумано) убрано, вместо него — реальный адрес; «Gastromania ApS» (датское юрлицо, неверная юрисдикция) → просто «Gastromania» (тем же принципом честности, что уже применялся в `/privacy` для реквизитов юрлица); мёртвые ссылки «Пресса»/«Доступность» (`href="#"`, никуда не ведущие) удалены — остался только рабочий `/privacy`.
- **`app/components/Hero.tsx`** — эйбрow «Три звезды Мишлен · Копенгаген» → «Москва · м. Дубровка»; подзаголовок «Восемнадцать гостей, одно вечернее видение» (выдуманная вместимость) → про международную команду; нижний правый блок «Дегустационное меню · 18 блюд · 4,5 часа» (полностью выдуман) — удалён целиком, заменить нечем, пока нет реального меню.
- **`app/components/SignatureDishes.tsx`** — точечно тронута только CTA-строка: убрана выдуманная «18 БЛЮД» и поправлен реальный баг (кнопка называлась «Полное меню», но вела на `#reservation`, а не на меню — переименована в «Забронировать столик», чтобы текст соответствовал месту назначения). **Сами карточки блюд (авангардная нордическая кухня — морской ёж, гранитный бульон, ферментированные сливки) намеренно не тронуты** — они не просто демо-контент, а описывают полностью другую кухню, чем у реальной команды (турецкая/ближневосточная, судя по био шефов). Переписать своими выдуманными блюдами означало бы нарушить тот же принцип «не выдумывать факты» — нужно либо реальное меню, либо явное решение владельца скрыть секцию. Отмечено как открытый вопрос в `gastromania-tasks.md` (Блок 12).
- **`app/components/Gallery.tsx`** — те же 6 Unsplash-плейсхолдеров (не менялись — реальные фото/видео у владельца есть, но ещё не переданы в проект), подписи переведены с вымышленной нордической поэзии («Первый Снег», «Камень и Берег») на честные генерические категории (Интерьер/Атмосфера/Блюда/На кухне/Сервировка), плюс `alt`-текст явно помечает «временное фото» — структура теперь прямо соответствует тому, что просил владелец (Hero media/Интерьер/Атмосфера/Блюда/Галерея), готова принять реальные категоризированные фото без переделки.
- **`app/components/Navigation.tsx`** — состав пунктов: Главная (скролл наверх)/О ресторане/Меню/Акции/Доставка, отдельно CTA «Брони» (тот же визуальный вес, что был у старой кнопки «Забронировать столик» — просто переименован, не задвоен отдельным пунктом навигации) и **новый пункт «Аккаунт»/«Вход»** — читает сессию на клиенте (`supabase.auth.getUser()`, только для выбора текста/ссылки, ничего не меняет и не пишет) и ведёт на `/account/orders`, если пользователь уже вошёл, иначе на `/login`. Admin-ссылок в публичной навигации не было и не появилось.
- **`app/promotions/page.tsx` (новая)** — публичная страница активных акций, понадобилась под пункт «Акции» в навигации (иначе он вёл бы в никуда). Та же логика «сейчас активна» (is_active + окно `starts_at`/`ends_at`), что уже используется в счётчике `/admin`-дашборда — никаких новых RLS-политик, `promo_public_read` уже это разрешала.
- **`app/components/CallToAction.tsx` (новый компонент)** — блок «Готовы начать?» перед `Footer`: Забронировать стол / Посмотреть меню / Как добраться (все три — скролл по текущей странице) / Заказать доставку (`/delivery`). Без телефона и соцсетей — их всё ещё нет.
- **`app/layout.tsx`** — `title`/`description`/OpenGraph под реальный адрес и локацию; добавлен базовый JSON-LD `Restaurant` (`@type: Restaurant`, имя + адрес + `areaServed`) — **никакого `aggregateRating`/`review`**, потому что реальных данных для этого нет. Фавикон не менялся — нового лого не появилось.
- **Найденный по ходу реальный баг сети песочницы (не код-баг):** первый визуальный прогон домашней страницы через Playwright показал console-ошибки `400` на все Unsplash-изображения — `images.unsplash.com` резолвится в приватный IP (`240.0.0.142`) при DNS-запросе из процесса `next dev` в этой sandboxed-среде, и встроенная SSRF-защита Next.js Image Optimizer отказывается проксировать такой ответ. Прямой `curl` до того же URL из этой же сессии отдаёт `200` — значит проблема в сетевом пути конкретно dev-сервера в этой песочнице, не в коде и не в самом Unsplash. На реальном Vercel-деплое такого не будет (DNS резолвится нормально). Не пытался «чинить» — это не баг, который можно починить в коде.
- Проверено: `npm run build`/`lint` чистые. Playwright на 390/768/1440 — Hero, About, Chef (+ команда), Contact (+ преимущества + карта-плейсхолдер), CTA, Footer, `/promotions` — все читаются, вёрстка не ломается, реальные факты отображаются корректно (текст виден несмотря на баг с Unsplash-картинками выше). **Полный список того, что ещё нужно от заказчика — в `gastromania-tasks.md`, Блок 12.**

### v0.1.20 — 2026-09-11
- `/admin/orders` — визуальное разделение по `payment_status`. Новый `PaymentStatusBadge.tsx` — 5 отдельных цветовых состояний (pending/paid/failed/refunded/cancelled), чистая презентационная логика без интерактивности (менять `payment_status` из UI и раньше было нельзя — `orders_guard_payment_status`, v0.1.17 — сейчас только визуал сверху).
- `pending` получил отдельную, самую громкую подачу — сплошной красный баннер на всю ширину карточки, «⚠ НЕ ОПЛАЧЕН», а не просто значок в углу, как остальные три неоплаченных статуса (`failed`/`refunded`/`cancelled` — своя более спокойная плашка тем же принципом «не начинать приготовление», но без сплошной заливки). `paid` — компактный зелёный бейдж в шапке карточки, раньше при оплаченном заказе статус оплаты вообще не показывался явно.
- `OrderStatusControl.tsx` **не тронут** — вся логика "смена статуса только при оплате, иначе доступна только отмена" сохранена как есть, по прямому требованию.
- Мелкие мобильные правки: `overflow-hidden` на карточке (чтобы баннер не вылезал за скруглённые углы), `truncate` на длинных email/названиях позиций, шапка карточки в колонку на узких экранах вместо сжатия в одну строку.
- Telegram-шаблон (`telegram-notify/index.ts`) — **сверен с чек-листом этого запроса, не менялся.** Уже покрывает всё: номер заказа, клиент, телефон, адрес, позиции с количеством, subtotal по позициям и общий, доставка, итог, комментарий, время, явная отметка «✅ Оплата подтверждена» — готов с v0.1.18/19, всё ещё не подключён ни к какому триггеру.
- Проверено: `npm run build`/`lint` чистые. Визуально в браузере на живой сессии `/admin/orders` не проверял — нет доступа с admin-сессией из этой среды; полагался на код-ревью и то, что build/typecheck проходят.

### v0.1.19 — 2026-09-11
- Человекочитаемый номер заказа. `supabase/migrations/20260911250000_order_number.sql` — `orders.order_number` (`integer`, `unique`, `default nextval(orders_order_number_seq)`, старт с 1001), `orders.id` (uuid) остаётся техническим — FK (`order_items.order_id`) продолжают строиться через него. Безопасный бэкфилл для уже существующих заказов (в базе как минимум один — ручной тест владельца из v0.1.18): нумерует по `created_at` от старого к новому начиная с 1001, затем двигает sequence за пределы выданных значений, чтобы следующий реальный заказ не столкнулся с бэкфилленным номером.
- `create_order()` пришлось пересоздать с новым типом возврата (`uuid` → `jsonb`, `{order_id, order_number}`) — Postgres не даёт поменять возвращаемый тип через `create or replace`, только `drop` + заново. Сам номер клиент передать не может — это `default` на колонке, а не параметр функции.
- UUID убран из customer-facing экранов: checkout success показывает `#{order_number}`, как и `/account/orders`, `/admin/orders`, `telegram-notify` (функция не подключена к триггеру, но обновлена заранее — то же правило, что и раньше: не переделывать её при реальном подключении).
- Проверено: `npm run build`/`lint` чистые. `curl` на `/`, `/delivery`, `/checkout` — без регрессий. Живой прогон с реальным заказом не делал — миграция ещё не применена.

### v0.1.18 — 2026-09-11
- **Блок 6 (кроме подключения провайдера) — корзина, checkout, безопасное создание заказа, `/account/orders`, `/admin/orders`.** Задача 6.5 закрыта — это был блокер, отдельно оговорённый владельцем перед началом блока.

**6.5 — безопасное создание заказа (главное в этой сессии)**
- `supabase/migrations/20260911240000_secure_order_creation.sql` — функция `public.create_order()` (`security definer`), единственный путь записи в `orders`/`order_items`. Принимает только `menu_item_id`+`quantity` по каждой позиции плюс контактные данные — ни цены, ни `total_amount`, ни `payment_status` среди параметров нет вообще, их неоткуда передать с клиента. Внутри: подряд для каждой позиции читает `menu_items` (обязательно `is_active = true`, иначе — исключение «Блюдо больше недоступно»), считает `subtotal`, суммирует, сверяет с `delivery_settings.min_order_amount`, считает `delivery_fee` (с учётом `free_delivery_from`), пишет `orders` (`payment_status='pending'`, `order_status='new'`), затем `order_items` — снэпшот `name`/`unit_price`/`quantity`/`subtotal` на момент заказа.
- **Прямые небезопасные INSERT убраны:** `drop policy "orders_insert_any"` и `drop policy "order_items_insert_any"` — тот самый пробел, отмеченный как открытый вопрос в v0.1.17. Теперь `grant execute on function create_order(...) to anon, authenticated` — единственный способ для клиента создать заказ.
- `orders.guest_email` — колонки не было вовсе (только у `reservations`), а форма checkout её запрашивает; добавлена.

**Корзина и публичные страницы**
- `lib/cart/CartContext.tsx` — React Context + `localStorage`, без внешних зависимостей (соответствует решению проекта «никаких UI-библиотек»). Хранит `menuItemId`/`name`/`price`/`imageUrl`/`quantity` — `price` только для отображения, `create_order()` его игнорирует и пересчитывает сам.
- `app/delivery/page.tsx` — публичная страница, читает `menu_items` (`category='delivery'`, `is_active=true`) через уже существующую RLS-политику `menu_public_read`, без новых политик. `DeliveryMenuGrid.tsx` (добавление в корзину/степпер количества), `CartBar.tsx` (закреплённая внизу панель с суммой и переходом на checkout, скрыта при пустой корзине).
- `app/checkout/page.tsx` + `CheckoutForm.tsx` — сводка корзины (количество/удаление), поля имя/телефон (`PhoneField`, переиспользован из `reservation/`)/email (подставляется из `profiles.email`, если есть сессия)/адрес/комментарий, `ConsentCheckbox` (тоже переиспользован без изменений). Итог на экране — **только предпросмотр**: реальная сумма всегда только та, что вернул `create_order()`. Кнопка отправки блокируется, если сумма корзины меньше `min_order_amount` или доставка выключена (`delivery_settings.is_delivery_enabled`) — сервер проверяет то же самое ещё раз внутри RPC, экран это не единственная защита.
- **После успешного заказа** — не редирект, а состояние прямо на странице: номер заказа + «Для завершения оформления требуется онлайн-оплата» (провайдера ещё нет — ничего похожего на «оплачено» не показывается и не может быть показано, `payment_status` остаётся `pending`).
- `app/components/Navigation.tsx` — добавлен пункт «Доставка» → `/delivery`. **Попутно найденный и исправленный баг:** остальные пункты навигации — это `#`-якоря на одной странице (`document.querySelector('#story')` и т.д.); `document.querySelector('/delivery')` — синтаксически невалидный CSS-селектор, бросил бы исключение прямо в `useEffect` при монтировании. `handleLinkClick` и эффект с `IntersectionObserver` теперь различают `#`-якоря и обычные роуты.

**`/account/orders` — личный кабинет покупателя**
- `app/account/layout.tsx` (новый) — гард на любого авторизованного пользователя (не только admin, в отличие от `app/admin/layout.tsx`), тот же приём с `x-pathname` из `proxy.ts` для точного `next=` после логина.
- `app/account/orders/page.tsx` — список своих заказов с составом. RLS уже была верной с прошлой сессии (`orders_select_own_or_admin`/`order_items_select_own_or_admin`, `profile_id = auth.uid() or is_admin()`) — новых политик не потребовалось, только интерфейс.

**`/admin/orders`**
- Список с фильтрами по `order_status` (все 7 значений + «Все»), видно всё, что просил владелец: номер, дата, клиент, телефон, адрес, состав, суммы, `payment_status`, `paid_at`, комментарий.
- `OrderStatusControl.tsx` — меняет только `order_status` (реальная защита `payment_status` — триггер `orders_guard_payment_status` из v0.1.17, эта проверка тут лишняя подстраховка). **Пока `payment_status != 'paid'` — обычный select недоступен вообще**, единственное действие — «Отменить заказ»: UI-уровневая реализация правила «кухня не начинает заказ, пока не оплачен» (не отдельный DB CHECK — такой constraint сломал бы легитимный возврат после доставки, см. рассуждение в v0.1.17). Неоплаченные заказы дополнительно выделены рамкой и баннером.

**Telegram — по-прежнему не подключён, специально**
- Функция `telegram-notify` не менялась в этой сессии (уже готова с v0.1.17: ждёт перехода `payment_status` в `'paid'`, сама подтягивает `order_items`). Триггер на `orders` **не создавался** — подключать раньше провайдера бессмысленно и рискованно (неоплаченные заказы просто никогда не породили бы событие, проверить дошло бы сообщение или нет было бы нечем).

**Сознательно не сделано / известные ограничения**
- Провайдер не подключён, `payment_status` никогда не станет `'paid'` в этой сборке — соответствует прямому указанию не делать fake payment.
- Часы работы кухни (`delivery_settings.kitchen_opens`/`kitchen_closes`) **не проверяются** при оформлении — ни на клиенте, ни в `create_order()`. Не было явно указано в списке требований этой сессии, а придумывать поведение (что считать «сейчас»: серверное время, время браузера гостя?) без ответа на этот вопрос не стал.
- Зона/радиус доставки — показывается информационно (список районов из `delivery_settings.zones`), адрес гостя **не сверяется** с ним программно. Гео-модели в схеме нет (только плоский список названий районов), сверка потребовала бы либо геокодирования, либо доверия свободному тексту — ни то, ни другое не выглядело правильным решением без обсуждения.
- Гость (без регистрации) не может вернуться на `/account/orders` за своим заказом — у него нет сессии, `profile_id` в его заказе `null`. Тот же, уже известный компромисс, что и раньше принимался для брони гостем.
- Проверено: `npm run build`/`lint` чистые — по ходу поймал настоящую ошибку линта (новое правило `react-hooks/set-state-in-effect` на гидратации корзины из `localStorage`; это легитимный «запускается один раз при монтировании» паттерн, а не тот антипаттерн, который правило ловит — точечно подавлено одной строкой с комментарием, не глобально). `curl` без сессии: `/delivery` и `/checkout` — `200` (публичные), `/account/orders` и `/admin/orders` — `307` на точный `/login?next=...`. Playwright, мобильная ширина 390px — пустые состояния `/delivery` и `/checkout` рендерятся корректно, консоль браузера чистая. **Реального заказа никто не оформлял** — в БД пока нет ни одного блюда с `category='delivery'`, создать тестовые данные я не могу (нет доступа к живой БД); миграция `20260911240000` не применена.

### v0.1.17 — 2026-09-11
- **Архитектурная сессия, вне очереди задач, по прямому запросу владельца.** Зафиксирована финальная модель ролей (`admin`/`customer`), схема `orders`/`order_items` под онлайн-оплату, защитные триггеры. Никакой платёжный провайдер не подключён, `/admin/orders` не построен — сознательно, так велел владелец.

**1. Роли: admin/customer, manager/waiter/courier убраны**
- `supabase/migrations/20260911210000_simplify_roles_to_admin_customer.sql` — существующие строки сначала перемаплены (`manager` → `admin`, у него и так был полный доступ; `waiter`/`courier` → `customer`, они не давали доступа ни к чему), затем CHECK на `profiles.role` ужесточён обратно до `('customer','admin')`. Тем же динамическим поиском constraint'а, что и раньше.
- `supabase/migrations/20260911220000_replace_is_staff_with_is_admin.sql` — `is_staff()` (admin OR manager, была введена в 20260911140000) больше не нужна. Все политики, которые на неё ссылались — `reservations_select_own_or_admin`/`reservations_admin_manage`, `menu_public_read`/`menu_admin_write`, `promo_public_read`/`promo_admin_write`, `delivery_admin_write`, плюс шесть storage-политик на `menu-images`/`promo-images` — пересозданы на `is_admin()`. Функция `is_staff()` удалена (`drop function`) — порядок операций важен: сперва снять с неё все зависимости (иначе `DROP FUNCTION` падает), потом дропнуть.
- `lib/auth/roles.ts` — `ADMIN_PANEL_ROLES = ['admin']`, `ALL_ROLES` — только `customer`/`admin`.
- **UI-чистка вслед за упрощением:** `AdminShell.tsx` и `app/admin/page.tsx` (дашборд) раньше скрывали пункт «Пользователи» от `manager` через `adminOnly`-фильтр — теперь эта развилка бессмысленна (кто угодно, кто вообще попал в `/admin`, уже `admin`), фильтр убран, `AdminShell` больше не принимает `role` как проп. Комментарии в `app/admin/{reservations,menu,users}/{page,actions}.tsx`, упоминавшие `is_staff()`/`manager`, поправлены на актуальное состояние (исторические упоминания в более старых записях этого changelog **не трогал** — это факт истории, а не текущее состояние).
- Защита от самоповышения роли (`guard_profile_role_change`, Блок 7.7) и защита последнего admin'а — **не тронуты, продолжают работать** ровно так же под новой моделью.

**2. Архитектура заказов и онлайн-оплаты (`orders`/`order_items`)**
- `supabase/migrations/20260911230000_orders_payment_architecture.sql`:
  - `orders.status` → переименован в **`order_status`** (со старым CHECK `new/in_progress/delivered/cancelled` → новым `new/accepted/preparing/ready/out_for_delivery/delivered/cancelled`) — явно развели «статус кухни/доставки» и «статус оплаты», их больше не спутать.
  - `orders.items` (jsonb-блок) **удалена** — заменена нормализованной таблицей `order_items` (`menu_item_id` → `set null`, не `cascade`, чтобы удаление блюда из меню не портило историю заказа; `name`/`unit_price`/`quantity`/`subtotal` — снэпшот на момент заказа, независимый от текущих `menu_items.price`).
  - Новые колонки `orders`: `payment_status` (`pending|paid|failed|refunded|cancelled`, default `pending`), `provider_payment_id`, `paid_at`, `delivery_fee` (снэпшот стоимости доставки на момент оформления — независим от последующих правок `delivery_settings`), `comment` (в исходной схеме Блока 2 отсутствовала вовсе, а Telegram-сообщение о заказе должно её показывать — как у `reservations`).
  - `payment_method` — CHECK теперь разрешает только `'online'` (было `default 'on_delivery'` без CHECK вовсе). Ослабить можно будет отдельной миграцией, если оплата при получении когда-нибудь понадобится.
  - **`orders_guard_payment_status`** — `BEFORE UPDATE`-триггер: если меняется `payment_status` или `paid_at`, а `auth.role() <> 'service_role'` — исключение. Реальная гарантия того, что «клиент не должен иметь возможность напрямую менять payment_status» — не на уровне приложения, а на уровне БД; не обходится ни через `orders_admin_manage` (она осталась на `is_admin()`, но эта проверка её не заменяет — работает поверх, для любого запроса, включая admin через обычный клиент). Будущий контролируемый refund-flow (упомянутый владельцем) тоже должен будет идти через service_role-контекст, а не через обычную сессию администратора — иначе тот же триггер его заблокирует.
  - `order_items` — RLS включена: `select` своё-или-admin (через `exists`-подзапрос к `orders`, т.к. прямого `profile_id` в этой таблице нет), `update`/`delete` только `is_admin()`. **`insert` — `with check (true)`, тем же принципом, что уже был у `orders_insert_any`/`reservations_insert_any` (гость оформляет без регистрации).**
- **Незакрытый архитектурный вопрос, явно вынесенный в `gastromania-tasks.md` (задача 6.5), не решён сейчас по прямому указанию владельца не строить checkout:** `with check (true)` на `order_items`/`orders` сам по себе не мешает клиенту с publishable-ключом вставить строку с произвольной ценой в обход сервера — RLS это не JS-код, «сервер посчитает сумму» ничего не гарантирует, пока единственный путь записи не станет security-definer RPC (или другим механизмом, закрывающим именно вставку, а не только доверяя тому, что вызовется правильный Server Action). Это нужно решить до того, как форма оформления заказа станет доступна гостям, не раньше.
- `types/database.ts` — правлен вручную (миграции ещё не применены к живой БД): `orders` под новую форму, новый блок `order_items`. Как и с `profiles.email` в Блоке 7.7 — после применения миграций стоит перегенерировать, разница должна быть нулевой.

**3. Telegram под новую схему, триггер по-прежнему не подключён**
- `supabase/functions/telegram-notify/index.ts` переписан: `formatOrder` теперь **async** и сама делает отдельный запрос к `order_items` (payload Database Webhook несёт только строку `orders`, вложенные строки другой таблицы в нём никогда не бывает) — через `createClient` из `npm:@supabase/supabase-js@2` с `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`. **Это не новый секрет, который нужно заводить руками** — Supabase сама прокидывает обе переменные в рантайм каждой Edge Function по умолчанию; `service_role` тут в *серверной* (не Next.js) среде, категориально другой контекст, чем правило 8 из `gastromania-tasks.md`.
- `formatMessage` теперь триггерит заказ не на `INSERT`, а на переход `payment_status` в `'paid'` (`UPDATE`, с проверкой `old_record.payment_status !== 'paid'`, чтобы не спамить на каждое последующее изменение `order_status`) — ровно то, что просил владелец: уведомление только после подтверждённой оплаты.
- Сообщение включает номер заказа, имя, телефон, адрес, состав (из `order_items`), сумму блюд отдельно от доставки, итог, отметку об оплате, комментарий, время.
- **Триггер на `orders` по-прежнему не создан** — по прямому указанию не подключать Блок 6 сейчас. Когда он появится (задача 6.10 в `gastromania-tasks.md`) — это будет одна новая миграция (`pg_net`-триггер на `update`, тем же паттерном, что у `reservations` в 20260822090000), саму функцию переделывать не придётся.

**4. Документация**
- `gastromania-spec.md` — SQL-блок `orders` переписан под новую схему, добавлен блок `order_items`, RLS-раздел дополнен политиками `order_items` и триггером `orders_guard_payment_status`, абзац «Оплата» в Этапе 5 обновлён (online вместо on_delivery), вопрос 2 из «Решить до старта» отмечен решённым (один сотрудник = один `admin`).
- `gastromania-tasks.md` — Блок 6 переписан заново под платёжную архитектуру (задачи 6.5–6.11: security-definer-вопрос, выбор провайдера отдельным пунктом с явной пометкой «требует подтверждения владельца», webhook, Telegram, `/admin/orders`); задача 7.1 указывает на 6.11 вместо дублирования; статусы Блоков 3 и 7.7 поправлены под `admin`/`customer`.
- Прошлые записи этого changelog (v0.1.13, v0.1.14, v0.1.16), где упоминаются `manager`/`is_staff()`, **намеренно не переписаны** — это исторические записи о том, что было сделано на тот момент, переписывать историю задним числом было бы неправильно.

**Проверено:** `npm run build`/`lint` чистые (после каждого смыслового куска — роли, затем orders-архитектура; один цикл, без ошибок ни разу). `curl` без сессии на весь `/admin/*` — прежнее поведение (307 на точный `/login?next=...`), регрессий не внесено. **Ничего из этого не применялось к реальной БД** — все шесть новых миграций (20260911210000–20260911230000) ждут ручного применения; сам checkout/оплата/`/admin/orders` не реализовывались, как и было указано.

### v0.1.16 — 2026-09-11
- Блок 7, задачи 7.4–7.7 — **`/admin/promotions`, `/admin/delivery`, дашборд `/admin`, `/admin/users`.** Закрывает весь Блок 7, кроме 7.1 (`/admin/orders`), который по-прежнему ждёт Блок 6 — заказов не существует, нечего показывать и не с чем проверить.

**7.4 `/admin/promotions`**
- `supabase/migrations/20260911180000_promotions_staff_access.sql` — та же замена `is_admin()` → `is_staff()`, что и в 7.2/7.3, плюс новый bucket `promo-images` (отдельный от `menu-images` — баннеры акций и фото блюд разного назначения, проще чистить порознь).
- `app/admin/promotions/*` — CRUD по образцу `/admin/menu`: список, `new`/`[id]/edit`, `ActiveToggle.tsx`, `DeletePromotionButton.tsx`, `ImageUpload.tsx`. **Осознанно не переиспользовал** уже рабочие `menu/ImageUpload.tsx`/`menu/StopListToggle.tsx` через параметризацию — по явному требованию владельца не трогать уже проверенный `/admin/menu` в рамках этого пакета; вместо общего компонента — два близких файла с разными bucket/лейблами. Обменял немного DRY на нулевой риск регресса в уже принятой функциональности.
- Поля: заголовок, описание, скидка % (необязательно), даты начала/окончания (необязательно, `date`-инпут → `timestamptz` полночь по серверному времени), изображение, статус публикации.

**7.5 `/admin/delivery`**
- `supabase/migrations/20260911190000_delivery_staff_access.sql` — `delivery_admin_write` на `is_staff()`. `delivery_public_read` не трогал — оно и так публичное, staff-доступа не касается.
- Новых колонок не понадобилось — все запрошенные поля уже были в `delivery_settings` с Блока 2: `is_delivery_enabled`, `min_order_amount`, `delivery_fee`, `free_delivery_from`, `kitchen_opens`/`kitchen_closes`, `zones` (jsonb). Часы кухни в шаге владельца не упоминались, но добавил их в форму — это те же две колонки той же таблицы настроек, и они были в исходном тексте задачи 7.5 в `gastromania-tasks.md`; оставить их недоступными в единственной странице настроек этой таблицы было бы странно.
- «Контактный телефон/инструкции» из пожелания владельца — **не добавлял**: колонки нет, явно помечено «если предусмотрено схемой». Не похоже на что-то, без чего доставка не работает — общие контакты ресторана уже есть в `Contact.tsx`.
- `zones` — простой список строк (район добавляется/удаляется как тег), не радиус/гео — так и было закомментировано в исходной миграции («список районов доставки»), придумывать более сложную модель не стал.
- `actions.ts` — `updateDeliverySettings` всегда делает `UPDATE ... where id = 1`, никогда `INSERT` — по конструкции невозможно завести вторую строку настроек через эту форму.

**7.6 Дашборд `/admin`**
- Переписан `app/admin/page.tsx`: вместо карточки «кто я» (которая теперь дублируется шапкой `AdminShell` с кнопкой выхода) — приветствие в одну строку + шесть плиток с реальными счётчиками (`count: 'exact', head: true` — без выборки строк) и блок быстрых переходов. Все числа — живые запросы к Supabase, не заглушки.
- «Активные акции» — не просто `is_active = true`, а с учётом окна `starts_at`/`ends_at` (та же логика, что в описании Этапа 4 `gastromania-spec.md` для публичной страницы `/promotions`, которой пока нет) — иначе плитка врала бы про акции, которые формально включены, но ещё не начались или уже кончились.
- Пункт «Пользователи» в быстрых переходах скрыт для не-admin, тем же принципом, что и в `AdminShell`.

**7.7 `/admin/users` — самая чувствительная часть пакета**
- **Реальная уязвимость, найденная и закрытая по ходу подготовки, не гипотетически.** У политики `profiles_update_own` (Блок 2) не было ограничения по колонкам — **любой авторизованный пользователь уже мог выполнить `supabase.from('profiles').update({role:'admin'}).eq('id', ownId)` собственным клиентским ключом и назначить себе роль admin**, RLS это не запрещала. Обнаружилось только сейчас, при подготовке страницы управления ролями — строить UI для смены ролей и не закрыть очевидный путь самоповышения было бы безответственно. Закрыто триггером `guard_profile_role_change` (`supabase/migrations/20260911200000_profiles_admin_management.sql`) — именно триггером, а не одной RLS `with check`, потому что нужно сравнение с OLD-строкой (`new.role <> old.role`), а `with check` видит только NEW.
- Тот же триггер не даёт понизить **последнего** администратора — ни через интерфейс, ни прямым запросом в обход UI. Проверка есть и в `actions.ts` (для понятной ошибки в интерфейсе), и в самом триггере (настоящая гарантия, а не только на уровне приложения).
- **Email без service_role.** `auth.users.email` не виден обычному клиенту ни при какой роли — единственный API-путь к нему без прямого доступа к БД это Supabase Admin API, которому нужен `service_role`. В проекте `service_role` не заведён нигде (ни `.env.local`, ни Vercel) — заводить его специально ради одного поля означало бы новый секрет того же класса, что уже один раз реально утёк (v0.1.10). Вместо этого — колонка `public.profiles.email`, которую наполняет `handle_new_user` при регистрации и держит в актуальном состоянии новый триггер `on_auth_user_email_updated` (на `update of email on auth.users`) — это внутрибазовая синхронизация в момент срабатывания триггера, не API-вызов, `service_role` тут вообще не участвует. Для пользователей, заведённых до этой миграции, — разовый SQL-бэкфилл прямо в тексте миграции (это тоже не через API — миграция выполняется с полными правами в самой базе, как и все остальные миграции проекта).
- `types/database.ts` **правлен вручную** — миграция ещё не применена к живой БД, поэтому `supabase gen types` сейчас вернул бы схему без `profiles.email` и сборка не прошла бы typecheck. Добавлено вручную под ожидаемую схему; после применения миграции стоит перегенерировать по факту, разница должна быть нулевой.
- `profiles_select_own_or_admin` (Блок 2) **не трогал** — она и так на `is_admin()`, не `is_staff()`, а именно это и нужно: manager не должен видеть список чужих профилей, как и просил владелец. Раньше вообще ни у кого, кроме владельца своей строки, не было права на `UPDATE` чужого профиля — добавлена новая политика `profiles_admin_update_any` (`is_admin()`), без неё admin не смог бы сохранить смену роли через обычный клиентский запрос.
- `AdminShell` — пункт «Пользователи» скрыт для не-admin (принимает `role` от `layout.tsx`); сама страница `/admin/users` всё равно перепроверяет роль на сервере независимо от того, показан пункт меню или нет.
- **Найдено, не чинил (вне рамок):** `profiles_update_own` по-прежнему не ограничивает `email`/`full_name`/`phone` по отдельности — пользователь может сам переписать себе отображаемый `email` в `profiles` (не настоящий auth-email, только то, что видит персонал в списке). Не эскалация прав, просто неточность отображения; в `role` эта дыра не пускает — его защищает отдельный триггер.
- Проверено: `npm run build`/`lint` чистые после каждого из 4 блоков (один type-error на `number | null` в `delivery/actions.ts` найден и исправлен по ходу). `curl` без сессии на все новые маршруты (`/admin/promotions`, `/admin/promotions/new`, `/admin/promotions/[id]/edit`, `/admin/delivery`, `/admin/users`) — точный `307` на `/login?next=...`. Playwright — `/login` без ошибок консоли на мобильной ширине. **Полный цикл на реальных данных (акции, доставка, дашборд, смена ролей) не проверялся живьём** — нет тестовой сессии в этой среде; четыре новые миграции ещё не применены к БД.

### v0.1.15 — 2026-09-11
- Блок 7, задача 7.3 — **`/admin/menu`: полный CRUD блюд, загрузка фото, крупный тумблер стоп-листа.**
- **`supabase/migrations/20260911160000_menu_admin_access.sql`** — тот же пробел, что и с `reservations` (см. v0.1.14): `menu_public_read`/`menu_admin_write` проверяли только `is_admin()`. Хуже, чем в брони: `menu_public_read` без `is_staff()` вообще не давал менеджеру увидеть неактивные (86'd) блюда — то есть найти блюдо, чтобы снять его со стоп-листа, было бы нечем. Обе политики переведены на `is_staff()`. Там же — новый bucket `menu-images` в Supabase Storage (публичный на чтение; запись/изменение/удаление — только `is_staff()`), плюс политики на `storage.objects`.
- **`next.config.ts`** — домен `rqiqqeuqjgvlvngdhlhj.supabase.co` (путь `/storage/v1/object/public/**`) добавлен в `images.remotePatterns` — без этого `next/image` отказывался бы отдавать загруженные фото блюд.
- **`app/admin/menu/ImageUpload.tsx`** — загрузка идёт прямо из браузера в Storage через уже существующий `lib/supabase/client.ts` (сессия пользователя), без прокладки через server action — файл не проходит через сервер Next.js. Правда обеспечивает не код, а RLS-политика `menu_images_staff_write`.
- **`app/admin/menu/actions.ts`** — `createMenuItem`/`updateMenuItem`/`toggleMenuItemActive`/`deleteMenuItem`, у каждого своя серверная проверка роли и валидация (цена/категория/название) — тот же принцип «не доверяем клиенту», что и в `reservation/actions.ts` и `admin/reservations/actions.ts`. `toggleMenuItemActive` — отдельный экшен от полного сохранения, специально ради задачи «снять со стоп-листа за несколько секунд».
- **`app/admin/menu/StopListToggle.tsx`** — крупный (64×36px) переключатель с текстовым лейблом и цветом (зелёный/красный), а не мелкий чекбокс — по прямому требованию спеки. Оптимистичное обновление с откатом при ошибке.
- **`app/admin/menu/MenuItemForm.tsx`**, **`DeleteMenuItemButton.tsx`**, **`app/admin/menu/page.tsx`** (список по категориям), **`app/admin/menu/new/page.tsx`**, **`app/admin/menu/[id]/edit/page.tsx`** — создание/редактирование через отдельные страницы, не модалки (модалка требовала бы своего focus-trap/`aria-modal`, как в лайтбоксе галереи, — отдельная страница проще и не хуже на мобильном). Категория — фиксированный `<select>` по четырём значениям из `gastromania-spec.md` (`signature`/`business_lunch`/`banquet`/`delivery`), не свободный текст — опечатка молча вырезала бы блюдо из публичной страницы меню (Блок 4, ещё не сделан).
- **`app/components/reservation/FieldShell.tsx`** — `icon` стал необязательным (`icon?: ReactNode`), рендерится только если передан. Для полей вроде цены или порядка сортировки нет естественной иконки — проще расширить существующий компонент, чем городить второй.
- `AdminShell.tsx` — добавлен пункт навигации «Меню».
- **Сознательно не сделано:** публичная сторона (`/menu`, Блок 4) не тронута — по-прежнему хардкод в `SignatureDishes.tsx`; теперь, когда есть `/admin/menu`, владелец может внести реальные блюда с ценами через интерфейс, и это как раз снимает блокер «нужно реальное меню с ценами» перед Блоком 4.
- Проверено: `npm run build`/`lint` чистые. `curl` без сессии на все новые маршруты (`/admin/menu`, `/admin/menu/new`, `/admin/menu/[id]/edit`) — `307` на точный `/login?next=...`. **Полный цикл (загрузка фото, сохранение, тумблер, удаление на реальных данных) не проверялся живьём** — нет тестовой сессии в этой среде; обе миграции (`20260911160000` и более ранняя `20260911140000`, если ещё не применена) нужно применить в Supabase.

### v0.1.14 — 2026-09-11
- Блок 7, задача 7.2 — **`/admin/reservations`: список броней, смена статуса, фильтр по дате.** Сделано вне порядкового номера (7.1 `/admin/orders` блокирован отсутствием Блока 6) по прямому запросу владельца, сразу после подтверждённой ручной проверки Блока 3.
- **`supabase/migrations/20260911140000_reservations_staff_access.sql`** — новая функция `public.is_staff()` (`role in ('admin','manager')`), переписаны политики `reservations_select_own_or_admin`/`reservations_admin_manage` под неё вместо `is_admin()`. **Реальный пробел, найденный при подготовке к задаче:** `/admin` уже одинаково открыт `admin` и `manager` на уровне Next.js-гарда (Блок 3), но RLS на `reservations` до этой миграции проверяла только `role = 'admin'` — менеджер прошёл бы гард страницы, но не увидел бы ни одной брони. `is_admin()` не трогали — она используется в политиках других таблиц (`menu_items`, `promotions`, `orders`, `delivery_settings`), куда доступ `manager` пока не запрашивался; новая `is_staff()` — отдельная функция специально ради этого.
- **`app/admin/AdminShell.tsx`** (новый) — общая шапка/навигация для всего `/admin/*` (вордмарк, ссылки «Обзор»/«Брони», кнопка выхода). Вынесена из `app/admin/layout.tsx` в момент появления второй настоящей страницы под `/admin` — с одной страницей (Блок 3) у каждой странице был свой полноэкранный wrapper, со второй это перестало иметь смысл. `app/admin/page.tsx` упрощён — отдаёт только карточку профиля, обёртку и шапку теперь даёт `AdminShell`.
- **`app/admin/reservations/page.tsx`** — серверный компонент, читает `reservations` через RLS (никакого admin-only RPC), сортировка по `reserved_at` по возрастанию (ближайшая бронь сверху — не порядок вставки), опциональный фильтр `?date=YYYY-MM-DD` по границам календарного дня. Повторно проверяет пользователя и роль сама (не полагается только на `layout.tsx` — см. комментарий в файле, ссылка на предупреждение Next.js про partial rendering между страницами одного layout).
- **`app/admin/reservations/ReservationsTable.tsx`** — мобильные карточки, не таблица (специально: с телефона неудобно читать широкую таблицу). Смена статуса — `<select>` с оптимистичным обновлением и откатом при ошибке, без отдельной кнопки «Сохранить».
- **`app/admin/reservations/actions.ts`** — server action `updateReservationStatus`, проверяет роль ещё раз сама (RLS — настоящий барьер, эта проверка только даёт понятную ошибку в интерфейсе вместо сырой ошибки Postgres).
- **`app/admin/reservations/DateFilter.tsx`** — нативный `<input type="date">` вместо кастомного календаря из `reservation/Calendar.tsx` — для админ-инструмента это осознанно проще и лучше работает на мобильном, чем поддержка ещё одного кастомного попапа.
- **Найдено и исправлено по ходу, не заводя в «Найдено по ходу» (напрямую мешало текущей задаче):** редирект неавторизованного в `app/admin/layout.tsx` был жёстко `'/login?next=/admin'`, независимо от того, на какую вложенную страницу человек на самом деле шёл — с появлением `/admin/reservations` это стало заметно (после входа с брони человека кидало на `/admin`, а не обратно). Server Component layout не получает текущий путь напрямую, поэтому `proxy.ts` теперь прокидывает его через заголовок `x-pathname` (`NextResponse.next({ request: { headers } })`), а `layout.tsx` читает его через `headers()` и строит точный `next=`. Проверено `curl`: `/admin/reservations` без сессии → `307` на `/login?next=/admin/reservations` (раньше было `/login?next=/admin`).
- **Сознательно не сделано:** счётчики на `/admin` (задача 7.6), `/admin/orders` (7.1, ждёт Блок 6). У `AdminShell` нет подсветки активного пункта навигации — не критично для двух пунктов, добавить тривиально, когда пунктов станет больше.
- Проверено: `npm run build`/`lint` чистые. `curl` по всем маршрутам (`/`, `/privacy`, `/admin`, `/admin/reservations`, `/login`) — ожидаемые коды. Playwright-скриншот `/login` на мобильной ширине (390px) — без ошибок консоли. **Полный цикл списка броней (реальные данные, смена статуса, фильтр по дате) не проверялся живьём** — нет тестовых броней/сессии в этой среде; миграция `20260911140000` ещё не применена к БД.

### v0.1.13 — 2026-09-11
- Блок 3, задачи 3.1, 3.2 (частично), 3.3 (частично) — **вход email+пароль через Supabase Auth и защита `/admin`.**
- `app/login/page.tsx` + `app/login/LoginForm.tsx` — страница входа в стиле сайта (та же визуальная система, что у `/privacy` и карточки бронирования: светлая секция `#F5F0E8`, белая карточка формы, `FieldShell` для полей). Форма переиспользует `FieldShell`, `MailIcon`, `isValidEmail` из `app/components/reservation/` — новый только `LockIcon`, добавлен в общий `icons.tsx`. Клиентская валидация (пусто/формат email), состояния `idle|loading|error`, ошибки Supabase (`Invalid login credentials` и т.п.) переведены на русский понятным текстом. `next` из query-параметра валидируется (`safeNextPath`) перед редиректом — без этого параметр из URL мог бы увести на внешний адрес.
- `supabase/migrations/20260911100000_expand_profile_roles.sql` — CHECK на `profiles.role` расширен с `'customer'|'admin'` до `'customer'|'admin'|'manager'|'waiter'|'courier'` (идемпотентно, тем же паттерном, что и миграция Блока 9 — динамический поиск constraint'а по определению, а не по имени). **`types/database.ts` теперь отстаёт от реальной схемы** (типизирован как `role: string`, так что расхождение не ломает типы, но `supabase gen types` стоит перегенерировать при случае).
- `lib/auth/roles.ts` (новый) — `ADMIN_PANEL_ROLES = ['admin', 'manager']` и `canAccessAdminPanel()`. На этом этапе `/admin` открыт только этим двум ролям; `waiter`/`courier` — валидные значения колонки на будущее, доступа никуда не дают.
- `app/admin/layout.tsx` — серверная проверка на каждый рендер: нет пользователя → `redirect('/login?next=/admin')`; есть пользователь, но роль не в `ADMIN_PANEL_ROLES` → рендерится экран «Доступ запрещён» вместо `children` (не редирект — так решил владелец в этом запросе, в отличие от исходного текста задачи 3.2/Готово-критерия в `gastromania-tasks.md`, который предполагал редирект на главную); admin/manager → доступ. Чтение профиля работает под обычной RLS (`profiles_select_own_or_admin` уже разрешает `auth.uid() = id` для любой роли), без дополнительных политик.
- `app/admin/page.tsx` — временная страница: имя (или «Без имени», если `full_name` пусто), email, человекочитаемая роль, кнопка «Выйти». Дублирует проверку из layout (см. комментарий в файле — ссылка на предупреждение Next.js о partial rendering: layout не гарантированно перевыполняется при клиентской навигации между будущими `/admin/*` страницами, поэтому каждая страница должна проверять себя сама).
- `app/admin/LogoutButton.tsx` — клиентский `supabase.auth.signOut()` + редирект на `/login` + `router.refresh()`.
- **`proxy.ts`** (корень проекта, новый файл) — **важная находка при подготовке к задаче:** в Next.js 16 `middleware.ts` переименован в `proxy.ts` (`export function proxy(...)` вместо `export function middleware(...)`) — подтверждено по `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md`, как и предупреждает `AGENTS.md` про breaking changes этой версии. Файл делает **только обновление сессии** (вызывает `supabase.auth.getUser()` в контексте, который умеет писать cookies) — без него `lib/supabase/server.ts`'s `setAll` молча не срабатывает при рендере Server Component (см. комментарий в этом файле от Блока 2), и после первого истечения access-token'а следующее обновление могло бы использовать уже использованный rotating refresh-token и тихо разлогинивать пользователя. Никакой редирект-логики в `proxy.ts` нет — она вся в `app/admin/layout.tsx`, согласно собственному принципу проекта («Middleware это удобство, реальная защита в layout и в RLS»). Добавлено сверх буквального списка шагов в запросе владельца, но необходимо, чтобы «вход» был действительно рабочим, а не ломался через час.
- **Сознательно не сделано в этой задаче:** `app/account/layout.tsx` (раздела `/account` ещё нет — Блок 8); кнопка входа/выхода и имя пользователя в общей `Navigation.tsx` (задача 3.4 — не входила в шаги запроса); redirect (вместо отказа) для обычных пользователей, ушедших на `/admin`, — эта часть исходного Готово-критерия задачи 3.2 заменена на явный запрос владельца показывать «Доступ запрещён» на месте.
- Проверено: `npm run build` и `npm run lint` чистые (тот же единственный предсуществующий warning). Вручную: dev-сервер + `curl` — `GET /admin` без сессии отдаёт `307` на `/login?next=/admin`; Playwright-скриншот `/login` — форма рендерится корректно, консоль браузера чистая. Полный цикл вход → `/admin` → выход не проверялся живьём — нет тестовых учётных данных в Supabase (см. «Ручные шаги» в отчёте владельцу); миграция `20260911100000` ещё не применена к БД.

### v0.1.12 — 2026-09-11
- Блок 9, задачи 9.1, 9.2, частично 9.3/9.4 — **Telegram-уведомления о новой брони работают и проверены в бою.** Эта работа была начата вне процесса (файлы `supabase/functions/telegram-notify/index.ts` и миграция `20260822090000_telegram_notify_webhook.sql` лежали незакоммиченными и незадокументированными с прошлой сессии); по подтверждению владельца — доведена до конца в рамках этой сессии.
- **Переписана миграция `20260822090000_telegram_notify_webhook.sql`:** исходный вариант использовал `supabase_functions.http_request` — этот триггер никогда не мог сработать на этом проекте, т.к. схемы `supabase_functions` в БД не существует. Живая (уже работающая, настроенная владельцем вручную через SQL Editor) реализация использует `pg_net` → `net.http_post()`. Миграция переписана под это: `create extension if not exists pg_net`, функция `public.notify_telegram_on_reservation()` (`security definer`) вызывает `net.http_post` с заголовком `Authorization: Bearer <legacy anon JWT>` — именно legacy JWT-формат ключа (`Project Settings → API → Legacy anon key`), не новый `sb_publishable_...` (не JWT, не проходит проверку на шлюзе Edge Function) и не `service_role`. Значение получено напрямую от владельца и вставлено как есть, по его явному решению — это публичный/клиентский по природе ключ (как `NEXT_PUBLIC_SUPABASE_ANON_KEY`), не `service_role`, поэтому коммит в репозиторий не нарушает правило 8 из `gastromania-tasks.md`.
- Миграция сделана идемпотентной: `create extension if not exists`, `create or replace function`, `drop trigger if exists` + `create trigger` — повторный прогон не упадёт и не создаст дублирующий триггер.
- **Найден и исправлен реальный баг сборки, не связанный напрямую с задачей, но блокирующий любой `npm run build` из-за этих же файлов:** `tsconfig.json` включал `**/*.ts` по всему проекту без исключения `supabase/functions/` — Next.js пытался типизировать Deno-рантайм edge-функции (`Cannot find name 'Deno'`) как часть Node/браузерного проекта. Добавлено `supabase/functions` в `exclude`.
- `supabase/functions/telegram-notify/index.ts` не менялся — код уже был написан корректно (валидация формы payload, `formatReservation`/`formatOrder`, HTML-экранирование, секреты `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` только через `Deno.env`/`supabase secrets set`, не в репозитории).
- **Что не сделано осознанно:** триггер на `orders` (вторая часть задачи 9.3) не добавлен — таблица `orders` существует с Блока 2, но реальных заказов ещё нет (Блок 6 не начат), проверить нечем. `formatOrder` в edge-функции уже готов к этому моменту, подключается одной дополнительной миграцией по образцу этой, без изменений в самой функции.
- Проверено: `npm run build` (после фикса `tsconfig.json`) и `npm run lint` чистые (тот же единственный предсуществующий warning — неиспользуемый `useEffect` в `Hero.tsx`). Работу самого триггера/Telegram-доставки проверить локальной сборкой нельзя — по словам владельца, живой тест (реальная бронь → сообщение в Telegram) уже проходил на текущей (не идемпотентной) версии триггера в БД; повторное применение переписанной миграции остаётся на владельце.

### v0.1.11 — 2026-08-22
- Блок 5, задачи 5.2 и 5.4 — **Блок 5 закрыт полностью**, подтверждено владельцем через Supabase Table Editor.
- `app/components/reservation/ConsentCheckbox.tsx` (новый) — обязательный чекбокс согласия на обработку ПД, кастомный (бронзовая заливка + белая галочка), со ссылкой на `/privacy`, открывающейся в новой вкладке (форма client-only, переход по ссылке в текущей вкладке стёр бы введённые данные). Валидация на клиенте и в server action.
- `app/privacy/page.tsx` (новый) — страница политики конфиденциальности, 10 разделов, полностью в дизайн-системе сайта. Юридические реквизиты (ИНН/ОГРН/адрес) честно помечены как «будут опубликованы после оформления юрлица», не выдуманы.
- `actions.ts` — `consent_at` теперь пишется явным серверным `new Date().toISOString()` в момент успешной валидации, а не дефолтом колонки `now()` — раньше это было формально «время вставки строки», а не «момент согласия».
- `Footer.tsx` — «Конфиденциальность» ведёт на `/privacy` вместо `href="#"`.
- **Два реальных бага найдены и исправлены при разработке:** (1) галочка в чекбоксе не появлялась визуально — `peer-checked:opacity-100` был на SVG, вложенном на уровень глубже, чем позволяет Tailwind `peer` (матчит только прямых соседей); переведено на управление через React `checked`-проп напрямую. (2) На мобильном слово «конфиденциальности» в H1 обрезалось за края экрана — добавлен `break-words`.
- Проверено: `npm run build`/`lint` чистые; Playwright — блокировка отправки без согласия, клик по ссылке политики не переключает чекбокс, успешная отправка передаёт `consentGiven: true` в лог сервера без ошибок, мобильная версия `/privacy` без горизонтальной обрезки.

### v0.1.10 — 2026-08-22
- Блок 5, задача 5.1 (частично 5.3) — **бронирование пишет в Supabase**. `app/components/reservation/actions.ts` — новый Server Action `submitReservation`: серверная валидация (имя/телефон/дата/время/гости обязательны, email проверяется форматом, если указан — зеркалит клиентскую `validate()`, т.к. фронтенду не доверяем), читает текущую сессию через `supabase.auth.getUser()` для `profile_id`, вставляет в `reservations` со статусом `"new"`.
- **Решение по статусу:** в задаче просили `pending`, но `CHECK`-ограничение в применённой миграции (`20260801000001_create_core_tables.sql`) допускает только `new|confirmed|cancelled|completed`. Показал находку, владелец подтвердил — используем `'new'` (семантически то же самое, без миграции БД).
- `Reservation.tsx`: состояния `idle|loading|success|error` вместо одного `submitted`. Кнопка блокируется на время отправки (`disabled` + спиннер) и защищена от повторного клика двумя способами — атрибут `disabled` и ранний `return` внутри `handleSubmit`; экспериментально проверено (см. ниже) — три быстрых клика дают ровно один `POST`. При успехе форма очищается и показывается карточка «Спасибо»; при ошибке — баннер с понятным текстом, данные гостя не стираются.
- `lib/supabase/client.ts` и `server.ts` типизированы дженериком `Database` из `types/database.ts` (был долг из v0.1.3 — «не входило в рамки 2.5»).
- **Найден и исправлен реальный баг вне первоначального плана:** `handleSubmit` не оборачивал вызов `submitReservation` в `try/catch` — если сервер-экшен бросает исключение (а не возвращает `{ok:false}`), кнопка зависала на «Отправляем…» навсегда. Поймано при тестировании с намеренно сломанным Supabase URL, не гипотетически. Исправлено.
- **Найдена и устранена утечка секрета, не связанная напрямую с задачей, но обнаруженная по ходу.** В `.env.local` (и, соответственно, в переменных окружения Vercel, куда они были скопированы в задаче 2.1) значения были перепутаны: `NEXT_PUBLIC_SUPABASE_URL` содержал publishable-ключ, а `NEXT_PUBLIC_SUPABASE_ANON_KEY` — похоже на **secret-ключ** (аналог `service_role` в новом формате ключей Supabase, `sb_secret_...`), опубликованный под `NEXT_PUBLIC_*` — то есть потенциально вшитый в клиентский JS-бандл продакшена. Владелец перегенерировал ключи в Supabase Dashboard до того, как я продолжил работу. Также обнаружилось, что присланный владельцем project URL содержал опечатку (переставлены два символа) — сверил с `supabase/.temp/linked-project.json` и живым HTTP-ответом, подтвердил правильный `ref` перед использованием. Переменные на Vercel (Production/Development) обновлены на корректные значения, продакшен пересобран через `vercel redeploy` (без выкладки неподтверждённой ветки) — старое значение больше не в собранном бандле. Preview-переменные по-прежнему не выставлены (CLI-квирк, тот же что в v0.1.7 — `git_branch_required` даже при указанной команде для «all Preview branches»; не блокирует эту задачу).
- Проверено: `npm run build` и `npm run lint` чистые (тот же единственный предсуществующий warning). Полный ручной прогон через Playwright — успешная отправка (запись подтверждена косвенно: `POST / 200`, никаких ошибок в логе сервера, экран «Спасибо» появляется только при `result.ok === true`; **визуальная проверка в Supabase Table Editor остаётся на владельце** — не входит в мои возможности), невалидный email блокируется на клиенте без обращения к серверу, пустая форма — все 5 обязательных полей подсвечиваются с понятным текстом, реальный сетевой сбой (временно битый URL) корректно приводит к баннеру ошибки с сохранением введённых данных.
- Не сделано в этой задаче (сознательно, по её рамкам): чекбокс согласия на обработку ПД и `consent_at` (задача 5.2), страница `/privacy` (задача 5.4), Telegram-уведомления, админка, доставка.

### v0.1.9 — 2026-08-22
- Полная визуальная переработка секции «Бронирование» — премиальная карточка вместо блёклых underline-полей. Новые файлы в `app/components/reservation/`: `FieldShell` (общая карточка поля — рамка/радиус/тень/hover/focus), `Calendar` (собственный попап-календарь без зависимостей, закрытые дни вт–сб исключены), `Dropdown` (универсальный listbox для времени и гостей, полная клавиатурная навигация), `PhoneField` (маска `+7 (___) ___-__-__`), `icons.tsx`, `utils.ts`.
- Состав полей приведён к ТЗ: Имя, Телефон, Email (необязательно), Дата, Время, Гости, Комментарий (счётчик 240 символов). Убран переключатель «Винная пара» из формы (не входил в список полей ТЗ, к состоянию не был подключён — терять нечего); сам факт остался в блоке деталей слева.
- Состояние формы типизировано под колонки таблицы `reservations` из спеки — заложено специально, чтобы v0.1.10 не пришлось переформировывать форму.
- Кнопка отправки — 56px, hover-увеличение и тень, нажатие с пружинным сжатием (Framer Motion).
- Найденный и исправленный на месте баг: `overflow-hidden`-подобная проблема с шевроном dropdown, наезжающим на двухстрочный плейсхолдер в узкой 3-колоночной сетке — перекомпоновано в 2 колонки (Дата+Время / Гости на всю ширину).
- Проверено: `npm run build` и `npm run lint` чистые; вручную проверено на desktop/tablet/mobile через Playwright.
- Ветка `feature/reservation-redesign` также включает отдельный коммит, убирающий кастомный курсор (был добавлен в `feature/creative-polish` для визуальной полировки, по отдельному запросу владельца удалён из обеих веток, чтобы не всплыл при будущем мёрдже).

### v0.1.8 — 2026-08-09
- Точечный фикс вне очереди `gastromania-tasks.md` (по прямому запросу владельца, не Блок 4.1 — данные `dishes` остались хардкодом): `SignatureDishes.tsx` — sticky-панель с фото теперь реально работает на мобильном.
  - Настоящая причина полной поломки: `overflow-hidden` на `<section id="dishes">` — любой не-`visible` overflow на предке ломает `position: sticky` у потомков. Убрано с секции; локальный клиппинг (нужен был только чтобы гасить `x`-смещение анимации входа у бейджа в хедере и у кнопок списка) перенесён точечно на эти два элемента.
  - На мобильном `order-1`/`order-2` меняют визуальный порядок (фото → список), `ResizeObserver` на списке прокидывает его высоту в `min-height` обёртки фото — иначе панели физически не из чего «отлипать».
  - Обнаружилось: с длинным описанием блюда панель фото была почти той же высоты, что и список — окно для sticky-эффекта получалось нулевым. Решение (подтверждено владельцем): на мобильном sticky-панель показывает только фото + название + сезон (компактно), полное описание блюда переехало отдельным блоком под список. На десктопе всё как было — описание внутри sticky-панели.
  - Проверено: `npm run build` и `npm run lint` чистые (тот же единственный предсуществующий warning); поведение проверено через Playwright — панель фиксируется на `top: 112px` и корректно отпускается, тап по пункту списка меняет фото/подпись, пока панель зафиксирована.
  - Найдено по ходу, не входило в задачу: на мобильном при загрузке страницы есть ~20px горизонтального скролла, не связанного с этим компонентом (подтверждено скрытием `#dishes` целиком — сдвиг остаётся) — похоже, от `x`-смещений анимации входа в другой секции. Записано в `gastromania-tasks.md` → «Найдено по ходу».

### v0.1.7 — 2026-08-02
- Блок 2, задача 2.5 — **Блок 2 закрыт**. Все три миграции (2.2–2.4) применены владельцем проекта в Supabase Dashboard и вручную проверены: тестовый пользователь → профиль создаётся автоматически, RLS работает (чужие брони/заказы не видны обычному пользователю, админ видит всё).
- Сгенерирован `types/database.ts` (`supabase gen types typescript --project-id rqiqqeuqjgvlvngdhlhj --schema public`) — типы для всех 7 таблиц и функции `is_admin`, подтверждают, что живая схема совпадает с миграциями.
- Ещё не сделано: `.env.local` — переменные `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY` до сих пор пустые (см. `gastromania-tasks.md` → «Найдено по ходу»); `lib/supabase/client.ts`/`server.ts` пока не типизированы через `Database` — не входило в рамки 2.5.
- Проверено: `npm run build` и `npm run lint` чистые (тот же единственный предсуществующий warning).

### v0.1.6 — 2026-08-02
- Блок 2, задача 2.4: `supabase/migrations/20260802000002_profile_on_signup.sql` — функция `public.handle_new_user()` (`security definer`, `set search_path = public`) + триггер `on_auth_user_created` (`after insert on auth.users`), создаёт строку в `public.profiles` при регистрации, подтягивая `full_name`/`phone` из `raw_user_meta_data`, если переданы при signup; `role`/`created_at` берутся по дефолтам таблицы. Этого триггера не было в SQL-блоке `gastromania-spec.md` — стандартный паттерн Supabase ("Managing User Data"), адаптирован под структуру `profiles` из задачи 2.2.
- Проверено: `npm run build` и `npm run lint` чистые (тот же единственный предсуществующий warning). Миграции 2.2–2.4 ещё не применены к Supabase — следующий шаг: ручное применение и проверка в Dashboard (контрольная точка «Остановка» в `gastromania-tasks.md`), затем коммит.

### v0.1.5 — 2026-08-02
- Блок 2, задача 2.3: `supabase/migrations/20260802000001_add_rls_policies.sql` — функция `public.is_admin()` (`security definer`, проверяет `role = 'admin'` в `profiles`), `enable row level security` на всех 7 таблицах, все политики из `gastromania-spec.md`: свои/админ доступ к `profiles`; публичное чтение активных `menu_items`/`promotions` + полный доступ админу; вставка `reservations`/`orders` кем угодно, чтение своего или всё админу; `favorites` только свои; `delivery_settings` — чтение всем, запись админу.
- Проверено: `npm run build` и `npm run lint` чистые (тот же единственный предсуществующий warning). Миграция ещё не применена к Supabase — вместе с 2.2 и 2.4 идёт на общую проверку в Dashboard (контрольная точка «Остановка» в `gastromania-tasks.md`).

### v0.1.4 — 2026-08-01
- Блок 2, задача 2.2: `supabase/migrations/20260801000001_create_core_tables.sql` — все 7 таблиц из `gastromania-spec.md` (Этап 3): `profiles`, `menu_items`, `promotions`, `reservations`, `orders`, `favorites`, `delivery_settings`. Без RLS/`is_admin()` — это отдельная миграция, задача 2.3. Добавлена сидовая строка `insert into delivery_settings (id) values (1)`, чтобы синглтон-таблица настроек доставки не была пустой для `/admin/delivery` (задача 7.5); только дефолты таблицы, без выдуманного контента.
- Проверено: `npm run build` и `npm run lint` чистые (тот же единственный предсуществующий warning). Миграция ещё не применена к Supabase — применение и ручная проверка идут после задач 2.2–2.4 вместе (контрольная точка «Остановка» в `gastromania-tasks.md`).

### v0.1.3 — 2026-08-01
- Блок 2, задача 2.1: установлены `@supabase/supabase-js` и `@supabase/ssr`; добавлены `lib/supabase/client.ts` (браузерный клиент через `createBrowserClient`) и `lib/supabase/server.ts` (серверный клиент через `createServerClient`, `cookies()` из `next/headers` — асинхронный API в этой версии Next.js, `getAll`/`setAll` вместо deprecated `get`/`set`/`remove`); созданы `.env.local` (пустые значения, ключи вставляет владелец) и `.env.example`; создан `.gitignore` (в проекте его не было вообще — как и самого git-репозитория).
- Проверено: `npm run build` и `npm run lint` чистые (тот же единственный предсуществующий warning, что и в v0.1.2).

### v0.1.2 — 2026-08-01
- Блок 1 из `gastromania-tasks.md` (быстрые правки): убран неиспользуемый импорт `motion` в Footer.tsx; год копирайта динамический; глобальная поддержка `prefers-reduced-motion` (CSS media query + `MotionConfig reducedMotion="user"` в новом `app/components/MotionProvider.tsx`, параллакс в Hero/Chef обнуляется через `useReducedMotion`); лайтбокс галереи — Escape/стрелки/focus trap/`aria-modal`/`role="dialog"`/возврат фокуса, миниатюры стали `motion.button` вместо `div` (были недоступны с клавиатуры); все `<img>` и `motion.img` (Hero, Story, Chef, SignatureDishes, Gallery) переведены на `next/image` — в Hero использован `preload` вместо `priority` (в Next.js 16 `priority` deprecated).
- Проверено: `npm run build` и `npm run lint` чистые (0 ошибок; 1 предсуществующий warning — неиспользуемый `useEffect` в Hero.tsx, не входил в задачу, записан в `gastromania-tasks.md` → «Найдено по ходу»).

### v0.1.1 — 2026-06-16
- Full Russian localization: all 9 components (Navigation, Hero, Story, Chef, SignatureDishes, Reservation, Gallery, Contact, Footer) translated to Russian.
- `lang="en"` → `lang="ru"` in layout.tsx; metadata (title/description/OG) translated.
- Brand name "Gastromania" kept in Latin script. Location (Copenhagen), chef name, and concept kept as-is — only text translated, not localized to a different city/context.
- Verified: TypeScript clean, dev server renders Russian text correctly.

### v0.1.0 — 2026-06-07
- Initial build. All 9 sections + layout + design system.
- Approved by project owner.

---

## Architectural Decisions

**Decision: No UI component library**
All components are handwritten. Reasoning: UI libraries impose visual and structural constraints that conflict with bespoke luxury design. Every pixel must be intentional.

**Decision: Framer Motion v12 variant pattern**
Transitions are defined on individual `motion.*` elements, not inside variant state objects. This is required by Framer Motion v12's stricter TypeScript types. Easing arrays must be cast `as [number, number, number, number]`.

**Decision: CSS utility classes over Tailwind for recurring patterns**
`.heading-editorial`, `.label-refined`, `.img-zoom`, `.nav-link`, `.refined` live in `globals.css`. Avoids repeating long Tailwind class strings for brand-critical typographic styles.

**Decision: `useInView` with `once: true`**
Animations trigger once on scroll entry, never on scroll out. This is appropriate for a marketing page — re-triggering would be jarring.

**Decision: External Unsplash images**
Currently using Unsplash for placeholder photography. In production these must be replaced with commissioned photography and served from the project's own domain or a CDN.

**Decision: Single-page architecture**
All sections are on one page with smooth scroll navigation. No routing needed for this phase. If a blog, press page, or private dining page is added, Next.js App Router page routing should be used.
