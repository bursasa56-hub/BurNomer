# Дизайн: Боевой пропуск (пасс) + скидки на товары

Дата: 2026-12-18
Статус: одобрено пользователем (с дополнением — скидки)

## 1. Обзор

Месячный боевой пропуск: 100 уровней, XP с заданий (1000 XP = 1 уровень), два трека
наград (бесплатный / платный за 1000⭐), задания ежедневные и еженедельные, сборка
пасса через админку, уведомление при старте, шаг в обучении. Плюс отдельная
подсистема: админские скидки на любой товар магазина и на пасс.

### Ключевые решения (согласованы с пользователем)

- Старая система уровней от круток (`levelFromSpins`, 50 круток = 1 лвл) **полностью
  заменяется** на XP-систему. XP дают только задания.
- Награды уровней выдаются **вручную** — кнопка «Собрать» внизу плитки, когда
  награда доступна.
- Конец пасса → **полный сброс** (XP, уровень, премиум, незабранные награды сгорают).
- Ежедневные задания: **весь пул активен каждый день**; пул расширен новыми квестами.
- Недельный квест «выполни все дейлики» → формулировка «**Выполни 6 ежедневных
  заданий за один день**» (12 квестов в пуле).
- Пасс доступен **только в основном режиме** (в розыгрыше раздела нет).
- Премиум покупается за 1000⭐ (цена настраивается в админке) в пассе или магазине;
  покупка ретроактивна — все пройденные премиум-уровни становятся доступны к сбору.
- Скидки: админ ставит % на любой товар магазина (включая прокрутку колеса) и на
  пасс; старая цена зачёркивается, пишется новая. Скидка на время или «пока не
  отменю» вручную.

## 2. Уровни и XP

- XP хранится в `users.pass_xp` (INTEGER, default 0).
- `passLevelFromXp(xp) = Math.min(Math.floor(xp / 1000) + 1, 100)` — в shared.
- 99 000+ XP = 100 лвл (MAX), лишний XP уровни не добавляет.
- `users.level` больше не существует: везде, где использовался `levelFromSpins`,
  уровень считается из `pass_xp`:
  - шапка (`App.tsx` Header: `УРОВЕНЬ {level}`);
  - профиль-ху (ProfileScreen: `УРОВЕНЬ N · XP/1000`, прогресс-бар XP/1000);
  - бейджи продавца на рынке (`market.ts` getMarket/getPlayerProfile);
  - публичный профиль игрока (PlayerProfileScreen).
- `levelSpins`-агрегация из `/api/state` (getSpinsCount + getSeasonSpinsCount) и
  `levelFromSpins` удаляются. Счётчик `user.spins` остаётся только как статистика.

## 3. Схема БД (SQLite, паттерн `addColumnIfMissing` / create-table)

```sql
-- Пассы
CREATE TABLE IF NOT EXISTS passes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  starts_at INTEGER NOT NULL,          -- ms epoch
  ends_at INTEGER NOT NULL,
  premium_price_stars INTEGER NOT NULL DEFAULT 1000,
  status TEXT NOT NULL DEFAULT 'draft' -- draft | active | finished
);

-- Награды уровней: 2 трека × 100 уровней
CREATE TABLE IF NOT EXISTS pass_rewards (
  pass_id INTEGER NOT NULL REFERENCES passes(id),
  level INTEGER NOT NULL,              -- 1..100
  track TEXT NOT NULL,                 -- 'free' | 'premium'
  kind TEXT NOT NULL,                  -- 'money' | 'item'
  value TEXT NOT NULL,                 -- ₽-сумма (money) или ShopItemId (item)
  PRIMARY KEY (pass_id, level, track)
);

-- Прогресс/премиум игрока в пассе (на users — сброс при запуске нового пасса)
ALTER TABLE users ADD COLUMN pass_xp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN pass_premium_pass_id INTEGER; -- = id активного пасса, если премиум куплен
ALTER TABLE users ADD COLUMN streak_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_active_date TEXT;        -- 'YYYY-MM-DD' (серверное время)

-- Забранные награды (claim-once, паттерн task_rewards)
CREATE TABLE IF NOT EXISTS pass_claims (
  user_id INTEGER NOT NULL,
  pass_id INTEGER NOT NULL,
  level INTEGER NOT NULL,
  track TEXT NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, pass_id, level, track)
);

-- Прогресс заданий; period_key: 'd:YYYY-MM-DD' | 'w:YYYY-Wnn'
CREATE TABLE IF NOT EXISTS quest_progress (
  user_id INTEGER NOT NULL,
  period_key TEXT NOT NULL,
  quest_id TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  target INTEGER NOT NULL,
  completed_at INTEGER,                -- NULL = не выполнено
  PRIMARY KEY (user_id, period_key, quest_id)
);

-- Скидки: одна активная на цель (replace при создании новой)
CREATE TABLE IF NOT EXISTS discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target TEXT NOT NULL UNIQUE,         -- 'item:<ShopItemId>' | 'wheel' | 'pass'
  percent INTEGER NOT NULL,            -- 1..99
  ends_at INTEGER,                     -- NULL = бессрочно (до отмены)
  created_at INTEGER NOT NULL
);
```

Запуск нового пасса (админка или планировщик): один транзакционный вызов —
`UPDATE users SET pass_xp = 0, pass_premium_pass_id = NULL, streak_days = 0,
last_active_date = NULL`, старый пасс → `status='finished'`, новый → `active`,
insert pass_rewards. Незабранное старое сгорает (pass_claims прошлых пассов не
учитываются).

## 4. Задания

Модуль `packages/shared/src/quests.ts` — определения (по образцу SOCIAL_TASKS):

```ts
interface QuestDef {
  id: string;
  title: string;       // «Прокрути генератор 50 раз»
  icon: string;
  xp: number;          // 300 daily / 1000 weekly
  target: number;
  /** max-режим: прогресс = максимум, а не сумма (streak, «за 1 день») */
  mode: 'sum' | 'max';
}
DAILY_QUESTS: QuestDef[]   // 12 шт
WEEKLY_QUESTS: QuestDef[]  // 5 шт
```

### Ежедневные (сброс 00:00 серверного времени, 300 XP, target)

Существующие:
1. `spin_50` — Прокрути генератор 50 раз (50)
2. `sell_market` — Продай номер на рынке (1)
3. `slots_200k` — Заработай 200 000₽ на слотах (200 000, ₽-прогресс)
4. `login` — Зайди в игру (1)
5. `buy_market` — Купи номер на рынке (1)
6. `play_30m` — Отыграй 30 минут (30, минуты)

Новые (добавляемые):
7. `collect_income` — Собери доход со слотов (1)
8. `activate_buff` — Активируй любой баф (1)
9. `buy_upgrade` — Прокачай любое улучшение (1)
10. `rare_plate` — Поймай редкий номер или выше (rare+) (1)
11. `equip_plate` — Экипируй номер в слот (1)
12. `sales_100k` — Заработай 100 000₽ с продаж (100 000, ₽-прогресс)

### Еженедельные (сброс понедельник 00:00, 1000 XP)

Существующие:
1. `dailies_6` — Выполни 6 ежедневных заданий за один день (6, mode:max)
2. `spins_500` — Прокрути 500 номеров (500, за неделю)
3. `streak_3` — Заходи в игру 3 дня подряд (3, mode:max — стрик дней)

Новые:
4. `sell_10` — Продай 10 номеров на рынке (10, за неделю)
5. `slots_500k_week` — Заработай 500 000₽ на слотах (500 000, за неделю)

### Трекинг (сервер `apps/server/src/quests.ts`)

- `trackQuest(userId, questId, delta)` — инкремент/максимум, при достижении target:
  `completed_at = now`, `addPassXp(userId, xp)` одной транзакцией. Идемпотентно:
  после completed_at прогресс не пишется.
- Периоды: `periodKey('daily')` = `d:YYYY-MM-DD` по серверному времени;
  `periodKey('weekly')` = ISO-неделя (понедельник — начало).
- Точки вызова (main-режим только; сезонный стейт не трогаем):
  - `spin()` в game.ts → spin_50 (+weekly spins_500), rare_plate если rarity ≥ rare;
  - `sellPlate()` → sell_market, sales_100k (сумма продажи), sell_10;
  - `buyListing()` → buy_market;
  - `collect()` → collect_income, slots_200k / slots_500k_week (сумма собранного);
  - `activateItem()` → activate_buff;
  - покупка апгрейда (upgrades) → buy_upgrade;
  - `setEquip()` → equip_plate;
  - вход в игру (GET /api/state) → login + стрик:
    `last_active_date == вчера → streak_days++`, `== сегодня` → ничего,
    иначе `streak_days = 1`; пишет streak_3 (max);
  - play_30m: клиент раз в минуту пингует `POST /api/presence/playtime`
    (по паттерну presence.ts), сервер копит минуты за сегодня, 30 → выполнено.
  - dailies_6: при каждом выполнении дейлика — счётчик выполненных за сегодня,
    weekly прогресс = max.
- XP начисляется сразу, клиент получает тост (setError-паттерн «Задание
  выполнено: +300 XP») после refresh.

## 5. Экран пасса (UI, мини-апп)

- В ProfileScreen: ху-карточка (аватар/лвл/баланс) — кнопка открытия `section
  'pass'` (вместо 'stats'). Статистика (`ProfileStats`, stat-grid) переезжает
  **под ху-карточку** прямо в overview.
- Новый `PassScreen` (`apps/mini-app/src/screens/PassScreen.tsx`), main-режим
  только (как rewards/promo).
- Структура экрана:
  1. Шапка: название пасса, таймер «до конца: Nд Nч», твой лвл + XP/1000 бар.
  2. **Лента** — горизонтальный скролл, два ряда плиток (premium сверху, free
     снизу), выровнены по уровням:
     - 2 вводные плитки: верхняя «ПЛАТНЫЙ ПРОПУСК» (цена; если куплен — галочка;
       если нет — кнопка «Купить N⭐», старая цена зачёркнута при скидке);
       нижняя — «БЕСПЛАТНЫЙ ПРОПУСК».
     - Плитка уровня: скруглённый квадрат, иконка награды (эмодзи предмета /
       монета для денег), подпись суммы. Нет награды — пустая тусклая.
     - Состояния: «Собрать» (кнопка внизу плитки, если награда доступна),
       галочка (забрано), замок (уровень не достигнут), подсветка текущего.
  3. Панель заданий: секция «Ежедневные» и «Еженедельные»: карточка = иконка,
     название, прогресс-бар (n/target), «+300 XP» / «+1000 XP»; выполнено —
     галочка/тусклое.
  4. Если активного пасса нет — заглушка «Следующий пасс скоро!» (раздел в
     профиле остаётся видимым, задания и лента скрыты).
- Плитка в списках также показывает `data-tut`-атрибуты для обучения.

### Покупка премиума

- `POST /api/pass/premium-invoice` → invoice link XTR на `premium_price_stars`
  (с учётом скидки), payload `pass:<passId>:<tgId>`; webhook bot.ts подтверждает
  → `users.pass_premium_pass_id = passId`. Dev-режим: `POST /api/pass/premium-dev`.
- Карточка «Платный пропуск» в ShopScreen — та же покупка.
- Ретроактивность: все уровни ≤ текущего с premium-наградой получают «Собрать».

## 6. Скидки

Модуль `packages/shared/src/discounts.ts`:

```ts
type DiscountTarget = `item:${ShopItemId}` | 'wheel' | 'pass';
function discountedPrice(baseStars: number, percent: number): number // max(1, round(base*(100-p)/100))
interface DiscountInfo { target; percent; endsAt: number | null; finalPrice: number }
```

- Цели: любой `SHOP_CATALOG` item (11 бафов), `wheel` (прокрутка колеса,
  база 100⭐ / 150⭐ в розыгрыше — процент применяется к актуальной базовой цене),
  `pass` (премиум-пасс, база = premium_price_stars).
- Одна активная скидка на цель: новая перезаписывает старую (upsert по target).
  Активна пока `ends_at IS NULL OR ends_at > now`. Отмена — админом вручную.
- Сервер: активные скидки грузятся в `getState` (`state.discounts: DiscountInfo[]`
  только активные, с finalPrice). Все три покупочных флоу считают цену через
  `discountedPrice`: shop invoice, wheel purchase, pass premium invoice.
- Клиент: в ShopScreen у товара со скидкой — `<s>150⭐</s> 75⭐` (старая зачёркнута,
  новая акцентным цветом); то же на плитке «Платный пропуск» в пассе и карточке
  пасса в магазине; у колеса — на wheel-карточке.
- Админка: секция `discounts`: форма (цель = select из каталога + колесо + пасс,
  percent, срок: «Бессрочно» / дата-время окончания), список активных с таймером
  /«бессрочно», кнопка «Отменить». API: `GET/POST /api/admin/discounts`,
  `DELETE /api/admin/discounts/:id`.

## 7. Админка (сборка пасса)

Секции в AdminScreen (registry): `pass-current`, `pass-next` (draft), `discounts`.

- **pass-current**: лента активного пасса read-only + счётчики (купивших премиум,
  средний лвл). Редактирование наград разрешено и в активном пассе (до конца).
- **pass-next**: создание черновика: название, дата старта, дата конца,
  цена премиума (default 1000), лента-редактор 100 уровней × 2 трека: тап по
  плитке → попап «Добавить награду»: деньги (ввод ₽) / предмет (select из всех
  SHOP_ITEMS, включая promo-only wheel_spin, guarantee_legendary) / пусто.
  Сохранение per-tile: `POST /api/admin/pass/:id/reward {level, track, kind, value}`.
  Кнопки: «Сохранить черновик», «Запустить сейчас» (или автостарт по дате).
- Запуск: транзакция из §3 + broadcast всем игрокам в Telegram (паттерн
  broadcastSeasonStart в notify.ts): «🎉 Новый пасс «{name}»! Выполняй задания,
  качай уровни и забирай награды».
- Планировщик (scheduler.ts tick): draft с `starts_at <= now` → автозапуск +
  уведомление; active с `ends_at < now` → `status='finished'` (XP замораживается
  до запуска следующего).

## 8. Уведомления

- Старт пасса: DM-рассылка всем + в приложении бейдж «НОВЫЙ ПАСС» на ху-карточке
  профиля (пока экран пасса не открыт) — паттерн бейджа daily-награды.
- Выполнение задания: тост «+300/+1000 XP» (setError-канал).
- Доступная к сбору награда: точка/бейдж на ху-карточке (`state.passClaimable`).

## 9. Обучение (Tutorial.tsx)

Текущие шаги 1-9 не меняются (после UPGRADE=9 игрок на экране прокачки). Дальше
обучение **показывает каждую кнопку по пути к пассу**:

- `NAV_PROFILE_BACK = 10` — click, screen 'upgrades', target
  `[data-tut="tab-profile"]`, arriveScreen 'profile': «Теперь про боевой
  пропуск! Нажми «Профиль» внизу экрана».
- `PASS_OPEN = 11` — click, screen 'profile', target
  `[data-tut="profile-hero"]` (гуишка аватар+лвл+баланс), arriveScreen 'pass':
  «Боевой пропуск открывается по этой карточке. Нажми на неё!»
- `PASS_PREMIUM = 12` — spotlight `[data-tut="pass-premium-tile"]`: «Платный
  пропуск: 1000⭐ открывает премиум-награды на всех уровнях» + «Далее».
- `PASS_FREE = 13` — spotlight плитки бесплатного трека: «Бесплатные награды
  получает каждый. Жми «Собрать» на плитке».
- `PASS_LOCK = 14` — spotlight замка: «Уровни с замком ещё не открыты — качай XP».
- `PASS_QUESTS_DAILY = 15` — spotlight панели дейликов: «Ежедневные задания дают
  300 XP. Новые каждый день в 00:00».
- `PASS_QUESTS_WEEKLY = 16` — spotlight недельных: «Недельные задания дают 1000
  XP. Сброс в понедельник».
- `PASS_XP = 17` — spotlight шапки пасса `[data-tut="pass-header"]`: «1000 XP =
  1 уровень. Выполняй задания, качай пасс, забирай награды!» + «Далее».
- `FINISH = 18` (TOTAL = 18) — финальная карточка, текст дополняется: «…Выполняй
  задания, качай пасс и получай ещё больше наград!»

Механика: type `TutorialScreen` расширяется значением `'pass'`; `tutorialNavigate`
в Shell получает открытие секции пасса (arriveScreen 'pass' → `setSection('pass')`
профиля). Шаги-«Далее» — center-карточки с rings (spotlight остаётся на цели).
Навигация внутри тура: бэк-стек уже ведёт игрока по экранам, кольцо подсветки
следует за целью (существующий rAF-трекинг). tutorial_step в БД просто хранит
число; tutorial_done — главный флаг. У пользователей, завершивших обучение,
ничего не меняется.

## 10. API-контракт (мини-апп)

- `GET /api/state` — расширение: `user.level` теперь из pass_xp; поля
  `passClaimable: number`, `passBadge: boolean`, `discounts: DiscountInfo[]`.
- `GET /api/pass` — полный экран: `{pass: {id,name,startsAt,endsAt},
  premium: boolean, premiumPrice, premiumOriginal, xp, level, levels: [{level,
  free: Reward|null, premium: Reward|null, freeClaimed, premiumClaimed}],
  quests: {daily: [{id,title,icon,xp,target,progress,completed}], weekly: [...]},
  streak}` (ленивая загрузка при открытии экрана — паттерн «overview лёгкий»).
- `POST /api/pass/claim {level, track}` — валидация (уровень достигнут, пасс
  активен, не забрано, для premium — куплен) → выдача (money → balance, item →
  grantItem) одной транзакцией + insert pass_claims.
- `POST /api/pass/premium-invoice`, `POST /api/pass/premium-dev` (dev).
- `POST /api/presence/playtime` — минуты игры (play_30m).
- Админ: `GET /api/admin/pass` (current+draft), `POST /api/admin/pass`
  (create/update draft), `POST /api/admin/pass/launch`, `POST /api/admin/pass/:id/reward`,
  `GET/POST/DELETE /api/admin/discounts`. Guard `requireAdmin` как у остальных.

## 11. Edge cases

- Нет активного пасса: `/api/pass` отдаёт `{pass: null}` → заглушка; задания не
  трекаются (hook-вызовы no-op без active pass); XP между пассами сохраняется
  (лвл в шапке не сбрасывается до запуска нового).
- Премиум без активного пасса купить нельзя (плитка покупки скрыта).
- Отмена/изменение награды, которую уже забрали: pass_claims не трогаем.
- 100 лвл: XP копится, уровень стоит на 100, плитка «MAX».
- Сезонный режим: раздела пасса нет; хуки квестов срабатывают только в main store.
- Скидка истекла между показом и покупкой: цена пересчитывается на сервере при
  создании инвойса (истина — сервер).

## 12. Тестирование (node:test, паттерн packages/shared)

- `pass.test.ts`: passLevelFromXp (границы 0/999/1000/99k/кап), claim-идемпотентность.
- `quests.test.ts`: period keys (сутки/ISO-неделя, границы понедельника), sum/max
  режимы, streak-логика (вчера/сегодня/пропуск), dailies_6 max-агрегация.
- `discounts.test.ts`: discountedPrice (округление, min 1, p=99), выбор активной
  скидки, истёкшие не применяются, одна на цель.
- Typecheck: `npm run typecheck`; тесты: `npm run test`.
