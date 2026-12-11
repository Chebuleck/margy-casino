# Слоты 67

Казино внутри экосистемы Margy: вход через Margy ID, фишки 1:1 с коинами, пять игр и прозрачная математика. Бэкенд — Cloudflare Worker, база — D1, фронтенд — статический SPA в Material Design 3.

## Игры

- **Crash** — множитель растёт, успей забрать до краша. Потолок 1000x.
- **Dice** — порог 2–98, шанс от 2% до 98%, множитель считается от шанса.
- **Mines** — поле 5×5, 1/3/5/10 мин, множитель за каждую открытую клетку.
- **Slots** — три барабана, выплаты за 2 и 3 одинаковых, RTP ≈ 94.8%.
- **Roulette** — американская с двумя нулями (0 и 00, 38 карманов), ставки на число, цвет, чётность, дюжину и колонку.

Преимущество дома 3% в Crash/Dice/Mines, 2.7% в рулетке, ~5% в слотах.

## Экономика

- 1 фишка = 1 коин Margy ID.
- Пополнение: коины списываются из кошелька через `coins/spend`, фишки зачисляются в казино.
- Ставки и выигрыши — внутри приложения, без обращения к Margy на каждый спин.
- Вывод: заявка, фишки блокируются, коины начисляются через `coins/grant` из бюджета приложения. Комиссия случайно выбирается каждый час из диапазона 2–10% и фиксируется в заявке.
- Если бюджета приложения не хватает, заявка встаёт в FIFO-очередь и выплачивается автоматически, когда резерв восстанавливается (проигрыши игроков, комиссии, пополнение владельцем).
- Резерв считается как `бюджет − все фишки − заявки в очереди`. Ниже резерва выводить нельзя, ставки при отрицательном резерве блокируются.

## Стек

- Cloudflare Workers + D1, cron каждые 2 минуты для очереди.
- Vanilla SPA без сборки, MD3-токены, тёмная зелёная тема Margy.
- Node 22 для тестов и локального сервера.

## Локально

```bash
npm ci
npm run dev:local
```

`npm run dev:local` поднимает `http://127.0.0.1:8787` на `node:sqlite`, создаёт `dev.db` и включает демо-режим (`MOCK_MARGY=1`). На экране входа появится демо-вход по имени. Демо-коины начисляются кнопкой в кошельке.

Локальные переменные разработки — в `.dev.vars` (не коммитится). В проде секреты (`TOKEN_KEY`, `MARGY_CLIENT_ID`, `MARGY_CLIENT_SECRET`) задаются только через `wrangler secret put`, этот файл на сервер не деплоится:

```
MOCK_MARGY=1
TOKEN_KEY=<32 байта base64>
```

## Тесты

```bash
npm test
```

42 теста: математика игр (RTP, распределения), честность (HMAC-поток), шифрование токенов, почасовая комиссия вывода 2–10%, API (вход, депозит, идемпотентность, все игры, комиссия вывода, очередь, лимиты, rate-limit, защита маленького банка, рейтинг дня, 401) и парсинг профиля Margy ID (значки, рамка, шрифт).

## Деплой

1. Создать D1:

```bash
npx wrangler d1 create margy-casino
```

2. Подставить выданный `database_id` в `wrangler.toml`.

3. Применить схему:

```bash
npx wrangler d1 execute margy-casino --remote --file=./schema.sql
```

4. Задать секреты:

```bash
npx wrangler secret put MARGY_CLIENT_ID
npx wrangler secret put MARGY_CLIENT_SECRET
npx wrangler secret put TOKEN_KEY
```

`TOKEN_KEY` — 32 случайных байта в base64 (`openssl rand -base64 32`).

5. Задеплоить:

```bash
npx wrangler deploy
```

6. В Margy ID создать приложение с redirect URI `https://<worker>/auth/callback` и скоупами `profile tiktok rewards coins:grant coins:spend`. Выдать приложению бюджет коинов.

GitHub Actions: `CI` гоняет тесты на push и PR, `Deploy` запускается вручную и требует секреты `CLOUDFLARE_API_TOKEN` и `CLOUDFLARE_ACCOUNT_ID`.

## Android

В `android/` лежит Kotlin-оболочка для Margy Store: WebView открывает прод-сайт, OAuth Margy ID остаётся внутри приложения, внешние ссылки уходят в браузер.

Сборка из исходников (нужны JDK 17 и Android SDK с platform 35):

```bash
cd android
sh build.sh
```

Без ключа подписи получится `build/sloty67-1.0-unsigned.apk`. Для подписанного релиза задай свой keystore вне git:

```bash
KEYSTORE=/path/to/release.jks KEYSTORE_PASS=... KEY_PASS=... KEY_ALIAS=sloty67 sh build.sh
```

## Переменные

| Переменная | По умолчанию | Смысл |
|---|---|---|
| `MARGY_ID_URL` | `https://id.narez.xyz` | OAuth-провайдер |
| `MARGY_CLIENT_ID` | — | ID приложения |
| `MARGY_CLIENT_SECRET` | — | секрет приложения |
| `MARGY_SCOPES` | `profile tiktok rewards coins:grant coins:spend` | скоупы |
| `APP_URL` | из запроса | публичный адрес для redirect |
| `TOKEN_KEY` | — | ключ AES-GCM для access-токенов |
| `MIN_BET` / `MAX_BET` | 5 / 100 | ставки |
| `DAILY_WAGER` | 5000 | дневной лимит оборота |
| `MAX_WIN` | 2000 | максимум выигрыша за раунд |
| `MIN_DEPOSIT` / `MIN_WITHDRAW` | 50 / 50 | границы операций |
| `WITHDRAW_FEE_BPS` | не задана | только для тестов; без неё комиссия вывода случайно меняется каждый час в диапазоне 2–10% |
| `MOCK_MARGY` | 0 | демо-режим без Margy ID |

## Безопасность

- Access-токены Margy хранятся в D1 в AES-GCM, сессии — HttpOnly cookie, в базе только sha256 хеш.
- `client_secret` не попадает в браузер, все вызовы Margy идут с воркера.
- Проверка Origin на `/api/*`, идемпотентность операций по `idem`.
- Лимиты: ставка, дневной оборот, максимальный выигрыш, самоисключение на 24 часа.
- 18+, виртуальные коины, не деньги.

## Честность

Серверный seed генерируется на раунд, хеш показывается до расчёта, seed — после. Поток чисел: `HMAC-SHA256(serverSeed, clientSeed:nonce:block)`, по 8 hex на число. Клиентский seed меняется игроком, nonce растёт с каждым раундом. На странице «Честность» браузер пересчитывает результат и сверяет хеш.

## Структура

```
src/index.js      роутер, OAuth, сессии, кошелёк, резерв, игры
src/games.js      математика игр
src/fair.js       HMAC-поток и хеши
src/margy.js      клиент Margy ID
src/crypto.js     AES-GCM, cookie, id
public/           SPA: index.html, style.css, app.js
android/          Kotlin WebView-приложение для Margy Store
schema.sql        таблицы D1
local/env.mjs     D1-шим и тестовый клиент
test/             unit и API тесты
```

## Лицензия

Copyright (C) 2026 Слоты 67 contributors. Этот проект распространяется под лицензией GNU GPL версии 3 или новее (GPL-3.0-or-later) — см. файл `LICENSE`. Код открыт для изучения и использования, но производные версии при распространении обязаны оставаться открытыми под той же лицензией.
