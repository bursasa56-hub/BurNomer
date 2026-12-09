# BurNomer 🎰

Telegram-бот с мини-приложением: игра про генерацию автомобильных номеров.
Крути номера, продавай или собирай коллекцию, прокачивай удачу, скорость,
автопрокрутку, автопродажу и слоты.

## Структура

```
apps/
  server/      Fastify + grammY + better-sqlite3 (бот, REST API, статика)
  mini-app/    React + Vite (мини-приложение Telegram)
packages/
  shared/      Игровая логика: редкости, цены, дерево прокачки
```

## Локальная разработка

Требуется Node.js 22+.

```bash
npm install

# Тесты игровой логики
npm test

# Сервер (http://localhost:3000), dev-режим без Telegram
# DEV_MODE=1 — вход как dev-игрок без initData
DEV_MODE=1 npm run dev:server

# Мини-апп (http://localhost:5173, проксирует /api на :3000)
npm run dev:mini-app
```

Открыть мини-апп в браузере можно на `http://localhost:5173` — авторизация
сработает в dev-режиме (`DEV_MODE=1` у сервера). Внутри Telegram мини-апп
поднимается на `https://<домен>/app`.

## Переменные окружения

См. `.env.example`. Ключевые:

- `BOT_TOKEN` — токен от @BotFather
- `BOT_WEBHOOK_URL` — домен для webhook (прод), пусто = long polling (dev)
- `WEBAPP_URL` — ссылка на мини-апп для кнопки в боте
- `SESSION_SECRET`, `BOT_WEBHOOK_SECRET` — случайные секреты
- `DEV_MODE=1` — вход без Telegram (только локально!)

## Деплой на VPS (docker-compose + Caddy)

1. Скопируй репозиторий на сервер, создай `.env` из `.env.example`
2. В `Caddyfile` укажи свой домен (DNS должен указывать на сервер)
3. Запусти: `docker compose up -d --build`
4. Caddy автоматически получит SSL. Установи webhook, один раз открыв
   `https://<домен>/bot/<BOT_WEBHOOK_SECRET>` после старта — или
   `curl "https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<домен>/bot/<SECRET>"`
5. В BotFather: `/setmenubutton` → ссылка на `https://<домен>/app`

## Игровая механика (MVP)

- 5 редкостей: Обычный (1:1.3) → Легендарный (1:1000); удача сдвигает шансы
- Цена = база редкости × модификаторы (пары букв/цифр, симметрия, качество,
  старость) × множитель кода региона
- Прокрутка: 2 500 ₽, кулдаун 10 с (ветка Скорости снижает, в конце ×2/×3/×4)
- Номера в слотах (старт 2) приносят 0.5% цены в час
- Ветки прокачки: Скорость, Удача, Автопрокрутка, Автопродажа, Слоты
