# Battle Pass + Shop Discounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Месячный боевой пропуск (100 уровней, XP с заданий, free/premium треки, админ-сборка) + админские скидки на товары магазина и пасс.

**Architecture:** Server-authoritative как весь проект: SQLite-таблицы `passes/pass_rewards/pass_claims/quest_progress/discounts`, XP и премиум — колонки на `users`. Shared-пакет содержит чистую логику (уровни, квесты, периоды, скидки). Клиент — новый `PassScreen` с двухрядной горизонтальной лентой, панелью заданий; редактор в админке переиспользует `PassStrip`.

**Tech Stack:** TypeScript ESM monorepo (npm workspaces), Fastify 4 + better-sqlite3, grammY, React 18 + Vite + plain CSS, node:test.

**Spec:** `docs/superpowers/specs/2026-12-18-battle-pass-design.md` — исполнители читают и спеку, и план.

## Global Constraints

- XP_PER_LEVEL = 1000, MAX_PASS_LEVEL = 100, `passLevelFromXp(xp) = min(floor(xp/1000)+1, 100)`
- Дейлики 300 XP (12 шт), недельные 1000 XP (5 шт), все активны всегда
- Премиум 1000⭐ по умолчанию (цена в админке), покупка ретроактивна
- Старт нового пасса: `UPDATE users SET pass_xp = 0, pass_premium_pass_id = NULL, streak_days = 0, last_active_date = NULL`
- Квесты трекаются ТОЛЬКО в main-режиме (гейт `store.market`) и только при активном пассе
- Периоды: daily `d:YYYY-MM-DD` (серверное локальное время), weekly `w:YYYY-Wnn` (ISO, понедельник)
- Скидка: одна активная на цель (`item:<id>` | `wheel` | `pass`), percent 1..99, `endsAt` NULL = бессрочно; `discountedPrice = max(1, round(base*(100-p)/100))`
- UI на русском; деньги ₽ через `formatMoney`, звёзды «⭐»
- Старая система уровней от круток удаляется полностью (`levelFromSpins`, `opts.levelSpins`)
- Комментарии в коде — на английском (стиль репозитория); НЕ добавлять комментарии сверх необходимости
- better-sqlite3 НЕ поддерживает вложенные транзакции: `db.transaction(...)` нельзя вызывать внутри другой транзакции
- Тесты: `npm run test -w @burnomer/shared`, `npm run test -w @burnomer/server`; типы: `npm run typecheck`
- Серверные тесты: первой строкой файла `process.env.DB_PATH = ':memory:';` ДО импорта db
- Пасс существует только в main-режиме (в розыгрыше секции нет, хуки не срабатывают)

---

### Task 1: Shared-пакет — pass.ts, quests.ts, discounts.ts (+ тесты)

**Files:**
- Create: `packages/shared/src/pass.ts`
- Create: `packages/shared/src/quests.ts`
- Create: `packages/shared/src/discounts.ts`
- Create: `packages/shared/src/pass.test.ts`
- Create: `packages/shared/src/quests.test.ts`
- Create: `packages/shared/src/discounts.test.ts`
- Modify: `packages/shared/src/index.ts` (3 строки экспорта в конец)

**Interfaces:**
- Produces (используют все следующие таски): `XP_PER_LEVEL`, `MAX_PASS_LEVEL`, `passLevelFromXp(xp: number): number`, `PassRewardKind`, `PassTrack`, `PassRewardDef { kind; value: string }`, `PassLevelRewards { level; free: PassRewardDef | null; premium: PassRewardDef | null }`, `PassInfo`, `PassQuestState`, `PassScreenData`, `rewardIcon`, `rewardLabel`; `QuestDef`, `DAILY_QUESTS`, `WEEKLY_QUESTS`, `ALL_QUESTS`, `questPeriodKey(scope, now?)`; `DiscountTarget`, `DiscountInfo { target; percent; endsAt: number | null }`, `discountedPrice(base, percent)`, `priceWithDiscount(base, list, target)`, `discountFor(list, target)`, `DISCOUNT_TARGET_OPTIONS`.

- [ ] **Step 1: Написать падающие тесты**

`packages/shared/src/pass.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { XP_PER_LEVEL, MAX_PASS_LEVEL, passLevelFromXp, rewardIcon, rewardLabel } from './pass.js';

test('passLevelFromXp: 1000 XP per level, cap at MAX', () => {
  assert.equal(passLevelFromXp(0), 1);
  assert.equal(passLevelFromXp(999), 1);
  assert.equal(passLevelFromXp(XP_PER_LEVEL), 2);
  assert.equal(passLevelFromXp(99_000), 100);
  assert.equal(passLevelFromXp(500_000), MAX_PASS_LEVEL);
  assert.equal(passLevelFromXp(-5), 1);
});

test('reward helpers: money and item', () => {
  assert.equal(rewardIcon({ kind: 'money', value: '50000' }), '💰');
  assert.equal(rewardIcon({ kind: 'item', value: 'luck_x2' }), '🍀');
  assert.equal(rewardLabel({ kind: 'money', value: '50000' }), '50 000 ₽');
  assert.equal(rewardLabel({ kind: 'item', value: 'luck_x2' }), 'Зелье удачи ×2');
});
```

`packages/shared/src/quests.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAILY_QUESTS, WEEKLY_QUESTS, questPeriodKey } from './quests.js';

test('quest pools: 12 daily x300, 5 weekly x1000, unique ids', () => {
  assert.equal(DAILY_QUESTS.length, 12);
  assert.equal(WEEKLY_QUESTS.length, 5);
  assert.ok(DAILY_QUESTS.every((q) => q.xp === 300));
  assert.ok(WEEKLY_QUESTS.every((q) => q.xp === 1000));
  const ids = new Set([...DAILY_QUESTS, ...WEEKLY_QUESTS].map((q) => q.id));
  assert.equal(ids.size, 17);
});

test('daily period key rolls over at midnight (local)', () => {
  assert.equal(questPeriodKey('daily', new Date(2026, 11, 18, 23, 59)), 'd:2026-12-18');
  assert.equal(questPeriodKey('daily', new Date(2026, 11, 19, 0, 0)), 'd:2026-12-19');
});

test('weekly period key: Monday start, ISO week', () => {
  assert.equal(questPeriodKey('weekly', new Date(2026, 11, 16, 12, 0)), 'w:2026-W51');
  assert.equal(questPeriodKey('weekly', new Date(2026, 11, 20, 23, 59)), 'w:2026-W51');
  assert.equal(questPeriodKey('weekly', new Date(2026, 11, 21, 0, 0)), 'w:2026-W52');
});
```

`packages/shared/src/discounts.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discountedPrice, priceWithDiscount, discountFor, DISCOUNT_TARGET_OPTIONS } from './discounts.js';

test('discountedPrice: rounds, never below 1', () => {
  assert.equal(discountedPrice(1000, 50), 500);
  assert.equal(discountedPrice(150, 33), 101);
  assert.equal(discountedPrice(1, 99), 1);
});

test('priceWithDiscount picks the ACTIVE discount for the target', () => {
  const list = [
    { target: 'item:luck_x2' as const, percent: 50, endsAt: null },
    { target: 'wheel' as const, percent: 20, endsAt: Date.now() + 1000 },
    { target: 'wheel' as const, percent: 30, endsAt: Date.now() - 1000 },
  ];
  assert.equal(priceWithDiscount(50, list, 'item:luck_x2'), 25);
  assert.equal(priceWithDiscount(100, list, 'wheel'), 80);
  assert.equal(priceWithDiscount(100, list, 'pass'), 100);
});

test('discountFor returns undefined for expired; target options include wheel and pass', () => {
  assert.equal(discountFor([{ target: 'pass', percent: 10, endsAt: Date.now() - 1 }], 'pass'), undefined);
  assert.ok(DISCOUNT_TARGET_OPTIONS.some((o) => o.target === 'wheel'));
  assert.ok(DISCOUNT_TARGET_OPTIONS.some((o) => o.target === 'pass'));
});
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `npm run test -w @burnomer/shared`
Expected: FAIL — cannot find module './pass.js' (и соседние)

- [ ] **Step 3: Реализация `pass.ts`**

```ts
import { SHOP_ITEMS, formatMoney } from './shop.js';

export const XP_PER_LEVEL = 1000;
export const MAX_PASS_LEVEL = 100;

export type PassRewardKind = 'money' | 'item';
export type PassTrack = 'free' | 'premium';

/** value: money amount (₽) or ShopItemId — stored as TEXT in the DB */
export interface PassRewardDef {
  kind: PassRewardKind;
  value: string;
}

export interface PassLevelRewards {
  level: number;
  free: PassRewardDef | null;
  premium: PassRewardDef | null;
}

export interface PassInfo {
  id: number;
  name: string;
  startsAt: number;
  endsAt: number;
  premiumPriceStars: number;
}

export interface PassQuestState {
  id: string;
  title: string;
  icon: string;
  xp: number;
  target: number;
  progress: number;
  completed: boolean;
}

/** Full payload for GET /api/pass */
export interface PassScreenData {
  pass: PassInfo | null;
  premium: boolean;
  /** current premium price incl. discount + the original for the strikethrough */
  premiumPrice: number;
  premiumOriginal: number;
  xp: number;
  level: number;
  levels: PassLevelRewards[];
  /** "level:track" strings already claimed by this player */
  claimed: string[];
  quests: { daily: PassQuestState[]; weekly: PassQuestState[] };
  streak: number;
}

export function passLevelFromXp(xp: number): number {
  if (xp <= 0) return 1;
  return Math.min(Math.floor(xp / XP_PER_LEVEL) + 1, MAX_PASS_LEVEL);
}

export function rewardIcon(reward: PassRewardDef): string {
  if (reward.kind === 'money') return '💰';
  return SHOP_ITEMS[reward.value as ShopItemId]?.icon ?? '🎁';
}

export function rewardLabel(reward: PassRewardDef): string {
  if (reward.kind === 'money') return formatMoney(Number(reward.value));
  return SHOP_ITEMS[reward.value as ShopItemId]?.name ?? reward.value;
}
```
(импорт типа: `import { SHOP_ITEMS, formatMoney, type ShopItemId } from './shop.js';`)

- [ ] **Step 4: Реализация `quests.ts`**

```ts
export type QuestMode = 'sum' | 'max';

export interface QuestDef {
  id: string;
  title: string;
  icon: string;
  xp: number;
  target: number;
  /** sum — progress accumulates; max — progress = best value (streak, per-day count) */
  mode: QuestMode;
}

export const DAILY_QUESTS: QuestDef[] = [
  { id: 'login', title: 'Зайди в игру', icon: '🎮', xp: 300, target: 1, mode: 'max' },
  { id: 'spin_50', title: 'Прокрути генератор 50 раз', icon: '🎰', xp: 300, target: 50, mode: 'sum' },
  { id: 'sell_market', title: 'Продай номер на рынке', icon: '🏷️', xp: 300, target: 1, mode: 'sum' },
  { id: 'buy_market', title: 'Купи номер на рынке', icon: '🛒', xp: 300, target: 1, mode: 'sum' },
  { id: 'slots_200k', title: 'Заработай 200 000₽ на слотах', icon: '💰', xp: 300, target: 200_000, mode: 'sum' },
  { id: 'sales_100k', title: 'Заработай 100 000₽ с продаж', icon: '📈', xp: 300, target: 100_000, mode: 'sum' },
  { id: 'collect_income', title: 'Собери доход со слотов', icon: '🏦', xp: 300, target: 1, mode: 'sum' },
  { id: 'activate_buff', title: 'Активируй любой баф', icon: '⚗️', xp: 300, target: 1, mode: 'sum' },
  { id: 'buy_upgrade', title: 'Прокачай любое улучшение', icon: '⚙️', xp: 300, target: 1, mode: 'sum' },
  { id: 'rare_plate', title: 'Поймай редкий номер или выше', icon: '🌟', xp: 300, target: 1, mode: 'sum' },
  { id: 'equip_plate', title: 'Экипируй номер в слот', icon: '📍', xp: 300, target: 1, mode: 'sum' },
  { id: 'play_30m', title: 'Отыграй 30 минут', icon: '⏱️', xp: 300, target: 30, mode: 'sum' },
];

export const WEEKLY_QUESTS: QuestDef[] = [
  { id: 'dailies_6', title: 'Выполни 6 ежедневных заданий за день', icon: '📋', xp: 1000, target: 6, mode: 'max' },
  { id: 'spins_500', title: 'Прокрути 500 номеров за неделю', icon: '🎰', xp: 1000, target: 500, mode: 'sum' },
  { id: 'streak_3', title: 'Заходи в игру 3 дня подряд', icon: '🔥', xp: 1000, target: 3, mode: 'max' },
  { id: 'sell_10', title: 'Продай 10 номеров на рынке', icon: '🏷️', xp: 1000, target: 10, mode: 'sum' },
  { id: 'slots_500k', title: 'Заработай 500 000₽ на слотах', icon: '💰', xp: 1000, target: 500_000, mode: 'sum' },
];

export const ALL_QUESTS: QuestDef[] = [...DAILY_QUESTS, ...WEEKLY_QUESTS];

/** 'd:YYYY-MM-DD' (server-local) / 'w:YYYY-Wnn' (ISO week, Monday start) */
export function questPeriodKey(scope: 'daily' | 'weekly', now: Date = new Date()): string {
  if (scope === 'daily') {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `d:${y}-${m}-${d}`;
  }
  const { year, week } = isoWeekOfYear(now);
  return `w:${year}-W${String(week).padStart(2, '0')}`;
}

function isoWeekOfYear(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const isoYear = d.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  const fDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fDayNum + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return { year: isoYear, week };
}
```

- [ ] **Step 5: Реализация `discounts.ts`**

```ts
import { SHOP_CATALOG, WHEEL_PRICE_STARS, type ShopItemId } from './shop.js';

/** 'item:<ShopItemId>' — a catalog item; 'wheel' — wheel spin; 'pass' — pass premium */
export type DiscountTarget = `item:${ShopItemId}` | 'wheel' | 'pass';

export interface DiscountInfo {
  target: DiscountTarget;
  percent: number;
  /** null = until the admin cancels it */
  endsAt: number | null;
}

export function discountedPrice(baseStars: number, percent: number): number {
  return Math.max(1, Math.round((baseStars * (100 - percent)) / 100));
}

/** Active (not expired) discount for the target, if any */
export function discountFor(list: DiscountInfo[], target: DiscountTarget, now = Date.now()): DiscountInfo | undefined {
  return list.find((d) => d.target === target && (d.endsAt === null || d.endsAt > now));
}

export function priceWithDiscount(baseStars: number, list: DiscountInfo[], target: DiscountTarget, now = Date.now()): number {
  const d = discountFor(list, target, now);
  return d ? discountedPrice(baseStars, d.percent) : baseStars;
}

/** Targets the admin can put a discount on (catalog + wheel + pass) */
export const DISCOUNT_TARGET_OPTIONS: Array<{ target: DiscountTarget; label: string }> = [
  ...SHOP_CATALOG.map((i) => ({ target: `item:${i.id}` as DiscountTarget, label: `${i.icon} ${i.name} · ${i.priceStars}⭐` })),
  { target: 'wheel', label: `🎰 Колесо фортуны · ${WHEEL_PRICE_STARS}⭐` },
  { target: 'pass', label: '🎫 Платный пропуск' },
];

/** Discount row as seen in the admin panel (with its DB id) */
export interface AdminDiscountInfo extends DiscountInfo {
  id: number;
}
```

- [ ] **Step 6: Экспорты**

В конец `packages/shared/src/index.ts`:
```ts
export * from './pass';
export * from './quests';
export * from './discounts';
```

- [ ] **Step 7: Тесты зелёные**

Run: `npm run test -w @burnomer/shared`
Expected: PASS (все файлы, включая старые)

- [ ] **Step 8: Commit**

```bash
git add packages/shared/src/pass.ts packages/shared/src/quests.ts packages/shared/src/discounts.ts packages/shared/src/pass.test.ts packages/shared/src/quests.test.ts packages/shared/src/discounts.test.ts packages/shared/src/index.ts
git commit -m "shared: pass levels, quest defs/periods, discount pricing"
```

---

### Task 2: Схема БД + UserRow

**Files:**
- Modify: `apps/server/src/db/index.ts`

**Interfaces:**
- Produces: таблицы `passes`, `pass_rewards`, `pass_claims`, `quest_progress`, `discounts`; колонки `users.pass_xp / pass_premium_pass_id / streak_days / last_active_date`; типы `PassRow`, `DiscountRow`; расширенный `UserRow` (поля `pass_xp: number`, `pass_premium_pass_id: number | null`, `streak_days: number`, `last_active_date: string | null`).

- [ ] **Step 1: Таблицы**

В `db.exec()` шаблон (после `captcha_flags`, до индексов) добавить:

```sql
CREATE TABLE IF NOT EXISTS passes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  premium_price_stars INTEGER NOT NULL DEFAULT 1000,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pass_rewards (
  pass_id INTEGER NOT NULL REFERENCES passes(id) ON DELETE CASCADE,
  level INTEGER NOT NULL,
  track TEXT NOT NULL,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (pass_id, level, track)
);

CREATE TABLE IF NOT EXISTS pass_claims (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pass_id INTEGER NOT NULL,
  level INTEGER NOT NULL,
  track TEXT NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, pass_id, level, track)
);

CREATE TABLE IF NOT EXISTS quest_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_key TEXT NOT NULL,
  quest_id TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  target INTEGER NOT NULL,
  completed_at INTEGER,
  PRIMARY KEY (user_id, period_key, quest_id)
);

CREATE TABLE IF NOT EXISTS discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target TEXT NOT NULL UNIQUE,
  percent INTEGER NOT NULL,
  ends_at INTEGER,
  created_at INTEGER NOT NULL
);
```

- [ ] **Step 2: Колонки users**

После существующих `addColumnIfMissing` вызовов:

```ts
/** Battle pass XP: 1000 XP = 1 level, level = floor(xp/1000)+1 (cap 100) */
addColumnIfMissing('users', 'pass_xp INTEGER NOT NULL DEFAULT 0');
/** Id of the pass the player bought premium for (NULL = no premium) */
addColumnIfMissing('users', 'pass_premium_pass_id INTEGER');
/** Consecutive login days — drives the weekly streak quest */
addColumnIfMissing('users', 'streak_days INTEGER NOT NULL DEFAULT 0');
/** Last login date 'YYYY-MM-DD' (server-local) — streak bookkeeping */
addColumnIfMissing('users', 'last_active_date TEXT');
/** Id of the pass whose screen the player already opened — drives the «new pass» badge */
addColumnIfMissing('users', 'pass_seen_pass_id INTEGER');
```

- [ ] **Step 3: Типы строк**

В конец файла (рядом с другими Row-интерфейсами):

```ts
export interface PassRow {
  id: number;
  name: string;
  starts_at: number;
  ends_at: number;
  premium_price_stars: number;
  status: 'draft' | 'active' | 'finished';
  created_at: number;
}

export interface DiscountRow {
  id: number;
  target: string;
  percent: number;
  ends_at: number | null;
  created_at: number;
}
```

В `UserRow` добавить поля:
```ts
  pass_xp: number;
  pass_premium_pass_id: number | null;
  streak_days: number;
  last_active_date: string | null;
  pass_seen_pass_id: number | null;
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck -w @burnomer/server`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/db/index.ts
git commit -m "db: pass, rewards, claims, quest progress, discounts tables + user pass columns"
```

---

### Task 3: Server pass.ts — ядро + переход на XP-уровни

**Files:**
- Create: `apps/server/src/pass.ts`
- Create: `apps/server/src/pass.test.ts`
- Modify: `apps/server/src/game.ts` (getState, удалить levelFromSpins)
- Modify: `apps/server/src/market.ts` (уровни из pass_xp)
- Modify: `apps/server/src/api.ts` (/api/state упрощение, /api/pass, /api/pass/claim)
- Modify: `apps/server/src/index.ts` (startPassScheduler)

**Interfaces:**
- Consumes: Task 1 (passLevelFromXp, PassScreenData, PassRewardDef...), Task 2 (PassRow, users.pass_xp).
- Produces: `getActivePass(): PassRow | null`, `getDraftPass()`, `getUserLevel(userId): number`, `getPassState(user): PassScreenData`, `claimPassReward(user, level, track)`, `grantPremium(userId, passId)`, `launchPass()`, `savePassDraft(input)`, `setPassReward(passId, level, track, kind, value)`, `countClaimable(user): number`, `startPassScheduler()`, `notifyPassStart(pass)`, `passInfoOf(row)`, `passLevelsOf(passId)`, `adminPassState()` (Task 6).

**Про кольцевой импорт:** с Task 4 pass.ts статически импортирует `questStates` из `./quests.js`, а quests.ts статически импортирует `getActivePass` из `./pass.js`. Это допустимо в ESM: обе функции вызывают друг друга только внутри тел функций (не на этапе инициализации модуля). Аналогично game.ts ↔ pass.ts: game.ts импортирует pass.ts; pass.ts НЕ импортирует game.ts (выдача item-наград в claim — прямым SQL INSERT в items, без grantItem). Порядок создания модулей: Task 3 создаёт pass.ts с заглушками `quests: { daily: [], weekly: [] }` и `premiumPrice: premiumOriginal`; Tasks 4/5 снимают заглушки.

- [ ] **Step 1: Серверный тест (падающий)** — `apps/server/src/pass.test.ts`

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const passMod = await import('./pass.js');

const now = Date.now();
let tgId = 9000;

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db.prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)').run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function launchTestPass(): number {
  const saved = passMod.savePassDraft({ name: 'Тест пасс', endsInDays: 30 });
  assert.ok(saved.ok);
  const launched = passMod.launchPass();
  assert.ok(launched.ok);
  return launched.ok ? launched.pass.id : 0;
}

test('claim: money reward credits balance once; wrong level refused', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'free', 'money', '25000');
  passMod.setPassReward(passId, 2, 'premium', 'item', 'luck_x2');

  const user = newUser(); // xp 0 → level 1 → level-1 reward is reachable
  const res = passMod.claimPassReward(user, 1, 'free');
  assert.ok(res.ok);
  const balance = (db.prepare('SELECT balance FROM users WHERE id = ?').get(user.id) as { balance: number }).balance;
  assert.equal(balance, 75000);

  const again = passMod.claimPassReward(user, 1, 'free');
  assert.equal(again.ok, false);

  db.prepare('UPDATE users SET pass_xp = 500 WHERE id = ?').run(user.id); // still level 1
  const lvl2 = passMod.claimPassReward(user, 2, 'premium');
  assert.equal(lvl2.ok, false);
});

test('claim: premium track requires premium purchase', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'premium', 'item', 'speed_5');
  const user = newUser();
  const res = passMod.claimPassReward(user, 1, 'premium');
  assert.equal(res.ok, false);
  passMod.grantPremium(user.id, passId);
  const res2 = passMod.claimPassReward(user, 1, 'premium');
  assert.ok(res2.ok);
});

test('getPassState: level, premium flag, claimed list, rewards', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'free', 'money', '1000');
  const user = newUser();
  db.prepare('UPDATE users SET pass_xp = ?, pass_premium_pass_id = ? WHERE id = ?').run(2500, passId, user.id);
  passMod.claimPassReward(user, 1, 'free');
  const state = passMod.getPassState(user);
  assert.equal(state.pass?.id, passId);
  assert.equal(state.level, 3);
  assert.equal(state.premium, true);
  assert.deepEqual(state.claimed, ['1:free']);
  assert.equal(state.levels[0]!.free?.kind, 'money');
});

test('launch resets XP and premium for everyone; old pass finishes', () => {
  const first = launchTestPass();
  const user = newUser();
  db.prepare('UPDATE users SET pass_xp = 5000, pass_premium_pass_id = ? WHERE id = ?').run(first, user.id);
  const second = launchTestPass();
  const row = db.prepare('SELECT pass_xp, pass_premium_pass_id FROM users WHERE id = ?').get(user.id) as { pass_xp: number; pass_premium_pass_id: number | null };
  assert.equal(row.pass_xp, 0);
  assert.equal(row.pass_premium_pass_id, null);
  const statuses = db.prepare('SELECT id, status FROM passes ORDER BY id').all() as Array<{ id: number; status: string }>;
  assert.equal(statuses.find((p) => p.id === first)!.status, 'finished');
  assert.equal(statuses.find((p) => p.id === second)!.status, 'active');
});

test('countClaimable counts reachable unclaimed rewards', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 1, 'free', 'money', '1000');
  passMod.setPassReward(passId, 2, 'free', 'money', '2000');
  passMod.setPassReward(passId, 2, 'premium', 'item', 'luck_x2');
  const user = newUser();
  db.prepare('UPDATE users SET pass_xp = 1500, pass_premium_pass_id = ? WHERE id = ?').run(passId, user.id);
  assert.equal(passMod.countClaimable(user), 3); // 1:free + 2:free + 2:premium (premium bought)
});
```

- [ ] **Step 2: FAIL**

Run: `npm run test -w @burnomer/server`
Expected: FAIL — модуль ./pass.js не найден

- [ ] **Step 3: Реализация `apps/server/src/pass.ts`**

```ts
/** Battle pass: monthly 100-level pass with free/premium reward tracks.
 *  XP comes from quests only (1000 XP = 1 level). Launching a new pass
 *  wipes every player's XP and premium — a clean slate by design */
import {
  MAX_PASS_LEVEL,
  passLevelFromXp,
  type AdminPassFull,
  type AdminPassInfo,
  type AdminPassState,
  type PassInfo,
  type PassLevelRewards,
  type PassRewardKind,
  type PassScreenData,
  type PassTrack,
} from '@burnomer/shared';
import { db, type PassRow, type UserRow } from './db/index.js';
import { broadcastText } from './notify.js';
```
⚠️ Импорты `questStates` (из './quests.js') и `discountPercentFor`/`discountedPrice` ДОБАВЯТСЯ в Tasks 4/5 — в этом таске их нет, getPassState использует заглушки (см. код ниже). Примечание: `AdminPassFull/AdminPassInfo/AdminPassState` добавляются в shared `pass.ts` в ЭТОМ же таске (код в конце задачи).

```ts

export function getActivePass(): PassRow | null {
  return (
    (db.prepare("SELECT * FROM passes WHERE status = 'active' ORDER BY id DESC LIMIT 1").get() as PassRow | undefined) ??
    null
  );
}

export function getDraftPass(): PassRow | null {
  return (
    (db.prepare("SELECT * FROM passes WHERE status = 'draft' ORDER BY id DESC LIMIT 1").get() as PassRow | undefined) ??
    null
  );
}

export function passInfoOf(row: PassRow): PassInfo {
  return { id: row.id, name: row.name, startsAt: row.starts_at, endsAt: row.ends_at, premiumPriceStars: row.premium_price_stars };
}

export function passLevelsOf(passId: number): PassLevelRewards[] {
  const rows = db.prepare('SELECT level, track, kind, value FROM pass_rewards WHERE pass_id = ?').all(passId) as Array<{
    level: number;
    track: PassTrack;
    kind: PassRewardKind;
    value: string;
  }>;
  const byLevel = new Map<number, PassLevelRewards>();
  for (let l = 1; l <= MAX_PASS_LEVEL; l++) byLevel.set(l, { level: l, free: null, premium: null });
  for (const r of rows) {
    const entry = byLevel.get(r.level);
    if (!entry) continue;
    if (r.track === 'free') entry.free = { kind: r.kind, value: r.value };
    else entry.premium = { kind: r.kind, value: r.value };
  }
  return [...byLevel.values()];
}

export function getUserLevel(userId: number): number {
  const row = db.prepare('SELECT pass_xp FROM users WHERE id = ?').get(userId) as { pass_xp: number };
  return passLevelFromXp(row.pass_xp);
}

export function getPassState(user: UserRow): PassScreenData {
  const pass = getActivePass();
  if (!pass) {
    return {
      pass: null,
      premium: false,
      premiumPrice: 0,
      premiumOriginal: 0,
      xp: user.pass_xp,
      level: passLevelFromXp(user.pass_xp),
      levels: [],
      claimed: [],
      quests: { daily: [], weekly: [] },
      streak: user.streak_days,
    };
  }
  const claimedRows = db
    .prepare('SELECT level, track FROM pass_claims WHERE user_id = ? AND pass_id = ?')
    .all(user.id, pass.id) as Array<{ level: number; track: PassTrack }>;
  const premiumOriginal = pass.premium_price_stars;
  return {
    pass: passInfoOf(pass),
    premium: user.pass_premium_pass_id === pass.id,
    // Task 5: premiumPrice becomes discountedPrice(premiumOriginal, discountPercentFor('pass'))
    premiumPrice: premiumOriginal,
    premiumOriginal,
    xp: user.pass_xp,
    level: passLevelFromXp(user.pass_xp),
    levels: passLevelsOf(pass.id),
    claimed: claimedRows.map((c) => `${c.level}:${c.track}`),
    // Task 4: replace with questStates(user.id)
    quests: { daily: [], weekly: [] },
    streak: user.streak_days,
  };
}

/** One transaction: finish the active pass, wipe XP/premium/streak, promote the draft */
export function launchPass(): { ok: true; pass: PassRow } | { ok: false; error: string } {
  const draft = getDraftPass();
  if (!draft) return { ok: false, error: 'Нет черновика пасса — сначала создай его' };
  const now = Date.now();
  const endsAt = Math.max(draft.ends_at, now + 3_600_000);
  const tx = db.transaction((): PassRow => {
    db.prepare("UPDATE passes SET status = 'finished' WHERE status = 'active'").run();
    db.prepare('UPDATE users SET pass_xp = 0, pass_premium_pass_id = NULL, streak_days = 0, last_active_date = NULL').run();
    db.prepare("UPDATE passes SET status = 'active', starts_at = ?, ends_at = ? WHERE id = ?").run(now, endsAt, draft.id);
    return db.prepare('SELECT * FROM passes WHERE id = ?').get(draft.id) as PassRow;
  });
  return { ok: true, pass: tx() };
}

/** Admin: create or update THE single draft */
export function savePassDraft(input: {
  name?: string;
  startsAt?: number;
  endsAt?: number;
  endsInDays?: number;
  premiumPriceStars?: number;
}): { ok: true } | { ok: false; error: string } {
  const name = (input.name ?? 'Боевой пропуск').trim().slice(0, 40) || 'Боевой пропуск';
  const premium = Math.round(input.premiumPriceStars ?? 1000);
  if (!Number.isFinite(premium) || premium < 1) return { ok: false, error: 'Некорректная цена премиума' };
  const draft = getDraftPass();
  const now = Date.now();
  const startsAt = Math.round(input.startsAt ?? draft?.starts_at ?? now);
  const endsAt = Math.round(
    input.endsAt ?? (input.endsInDays ? now + input.endsInDays * 86_400_000 : (draft?.ends_at ?? now + 30 * 86_400_000)),
  );
  if (endsAt <= startsAt) return { ok: false, error: 'Конец пасса должен быть позже старта' };
  if (draft) {
    db.prepare('UPDATE passes SET name = ?, starts_at = ?, ends_at = ?, premium_price_stars = ? WHERE id = ?').run(
      name,
      startsAt,
      endsAt,
      premium,
      draft.id,
    );
  } else {
    db.prepare(
      "INSERT INTO passes (name, starts_at, ends_at, premium_price_stars, status, created_at) VALUES (?, ?, ?, ?, 'draft', ?)",
    ).run(name, startsAt, endsAt, premium, now);
  }
  return { ok: true };
}

export function setPassReward(
  passId: number,
  level: number,
  track: PassTrack,
  kind: PassRewardKind | null,
  value: string | null,
): { ok: true } | { ok: false; error: string } {
  const pass = db.prepare('SELECT * FROM passes WHERE id = ?').get(passId) as PassRow | undefined;
  if (!pass) return { ok: false, error: 'Пасс не найден' };
  if (pass.status === 'finished') return { ok: false, error: 'Пасс уже завершён' };
  if (!Number.isInteger(level) || level < 1 || level > MAX_PASS_LEVEL) return { ok: false, error: 'Уровень 1..100' };
  if (kind === null) {
    db.prepare('DELETE FROM pass_rewards WHERE pass_id = ? AND level = ? AND track = ?').run(passId, level, track);
    return { ok: true };
  }
  if (!value || value.length === 0) return { ok: false, error: 'Пустая награда' };
  if (kind === 'money' && (!Number.isFinite(Number(value)) || Number(value) < 1)) return { ok: false, error: 'Некорректная сумма' };
  db.prepare(
    `INSERT INTO pass_rewards (pass_id, level, track, kind, value) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(pass_id, level, track) DO UPDATE SET kind = excluded.kind, value = excluded.value`,
  ).run(passId, level, track, kind, value);
  return { ok: true };
}

/** Mark the buyer as premium (payment webhook / dev buy). Retroactive: every
 *  already-reached premium level becomes claimable */
export function grantPremium(userId: number, passId: number): void {
  db.prepare('UPDATE users SET pass_premium_pass_id = ? WHERE id = ?').run(passId, userId);
}

export function claimPassReward(
  user: UserRow,
  level: number,
  track: PassTrack,
): { ok: true; claimed: string } | { ok: false; error: string } {
  const pass = getActivePass();
  if (!pass) return { ok: false, error: 'Пасс не активен' };
  if (track === 'premium' && user.pass_premium_pass_id !== pass.id) return { ok: false, error: 'Нужен платный пропуск' };
  if (!Number.isInteger(level) || level < 1 || level > MAX_PASS_LEVEL) return { ok: false, error: 'Неверный уровень' };
  if (level > passLevelFromXp(user.pass_xp)) return { ok: false, error: 'Уровень ещё не открыт' };
  const reward = db
    .prepare('SELECT kind, value FROM pass_rewards WHERE pass_id = ? AND level = ? AND track = ?')
    .get(pass.id, level, track) as { kind: PassRewardKind; value: string } | undefined;
  if (!reward) return { ok: false, error: 'На этом уровне нет награды' };
  const tx = db.transaction((): { ok: true } | { ok: false; error: string } => {
    const ins = db
      .prepare('INSERT OR IGNORE INTO pass_claims (user_id, pass_id, level, track, claimed_at) VALUES (?, ?, ?, ?, ?)')
      .run(user.id, pass.id, level, track, Date.now());
    if (ins.changes === 0) return { ok: false, error: 'Награда уже собрана' };
    if (reward.kind === 'money') {
      db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(Math.round(Number(reward.value)), user.id);
    } else {
      db.prepare(
        'INSERT INTO items (user_id, item_id, qty) VALUES (?, ?, 1) ON CONFLICT(user_id, item_id) DO UPDATE SET qty = qty + 1',
      ).run(user.id, reward.value);
    }
    return { ok: true };
  });
  const res = tx();
  if (!res.ok) return res;
  return { ok: true, claimed: `${level}:${track}` };
}

/** How many rewards the player can collect right now (hero badge) */
export function countClaimable(user: UserRow): number {
  const pass = getActivePass();
  if (!pass) return 0;
  const level = passLevelFromXp(user.pass_xp);
  const claimed = db
    .prepare("SELECT level || ':' || track AS k FROM pass_claims WHERE user_id = ? AND pass_id = ?")
    .all(user.id, pass.id) as Array<{ k: string }>;
  const claimedSet = new Set(claimed.map((c) => c.k));
  const rewards = db
    .prepare('SELECT level, track FROM pass_rewards WHERE pass_id = ?')
    .all(pass.id) as Array<{ level: number; track: PassTrack }>;
  let count = 0;
  for (const r of rewards) {
    if (r.level > level) continue;
    if (r.track === 'premium' && user.pass_premium_pass_id !== pass.id) continue;
    if (!claimedSet.has(`${r.level}:${r.track}`)) count++;
  }
  return count;
}

/** Admin overview: the active pass + the draft, both with full level rewards */
export function adminPassState(): AdminPassState {
  const build = (row: PassRow): AdminPassFull => {
    const info: AdminPassInfo = {
      ...passInfoOf(row),
      status: row.status,
      premiumBuyers: (db.prepare('SELECT COUNT(*) AS c FROM users WHERE pass_premium_pass_id = ?').get(row.id) as { c: number }).c,
    };
    return { ...info, levels: passLevelsOf(row.id) };
  };
  const current = db.prepare("SELECT * FROM passes WHERE status = 'active' ORDER BY id DESC LIMIT 1").get() as PassRow | undefined;
  const draft = getDraftPass();
  return { current: current ? build(current) : null, draft: draft ? build(draft) : null };
}

// ---------- scheduler: auto-start drafts, auto-finish expired ----------

let passSchedulerStarted = false;

export function startPassScheduler(): void {
  if (passSchedulerStarted) return;
  passSchedulerStarted = true;
  setInterval(passTick, 30_000).unref();
  console.log('[pass] scheduler started');
}

let lastPassCheckMinute = -1;

function passTick(): void {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  if (minute === lastPassCheckMinute) return;
  lastPassCheckMinute = minute;
  const active = getActivePass();
  if (active && active.ends_at <= now) {
    db.prepare("UPDATE passes SET status = 'finished' WHERE id = ?").run(active.id);
    console.log('[pass] active pass finished by scheduler');
    return;
  }
  if (!active) {
    const draft = getDraftPass();
    if (draft && draft.starts_at <= now) {
      const res = launchPass();
      if (res.ok) notifyPassStart(res.pass);
    }
  }
}

/** DM broadcast about the new pass (fire-and-forget, like the season start) */
export function notifyPassStart(pass: PassRow): void {
  void broadcastText(
    [
      `🎫 <b>${escapeHtml(pass.name)} — старт!</b>`,
      '',
      '100 уровней наград: бесплатные и платные. Выполняй задания —',
      '+300 XP за ежедневные и +1000 XP за недельные. 1000 XP = 1 уровень.',
      'Успей забрать всё до конца месяца!',
    ].join('\n'),
    true,
    true,
  ).catch((e) => console.error('[pass] start broadcast failed:', e instanceof Error ? e.message : e));
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
```
Примечание: типы `AdminPassFull/AdminPassInfo/AdminPassState` добавляются в shared в Task 6 Step 1 — чтобы typecheck в этом таске прошёл, добавь эти три интерфейса в `packages/shared/src/pass.ts` СРАЗУ в этом таске (код ниже):

```ts
export interface AdminPassInfo extends PassInfo {
  status: 'draft' | 'active' | 'finished';
  premiumBuyers: number;
}

export interface AdminPassFull extends AdminPassInfo {
  levels: PassLevelRewards[];
}

export interface AdminPassState {
  current: AdminPassFull | null;
  draft: AdminPassFull | null;
}
```

- [ ] **Step 4: game.ts — переход на XP**

В `apps/server/src/game.ts`:
1. Удалить функцию `levelFromSpins` (строки 282-284).
2. Добавить импорт: `import { countClaimable, getActivePass } from './pass.js';`
3. В `getState` убрать третий параметр `opts?` (сигнатура становится `getState(user: UserRow, store: GameStore = MAIN_STORE): GameState`), удалить строки `const levelSpins = opts?.levelSpins ?? spins;`.
4. В `publicUser` заменить `level: levelFromSpins(levelSpins),` на:
```ts
    level: passLevelFromXp(user.pass_xp ?? 0),
    passXp: user.pass_xp ?? 0,
```
(импортировать `passLevelFromXp` из `@burnomer/shared` — добавить в существующий import-блок из '@burnomer/shared')
5. В возвращаемый объект GameState добавить:
```ts
    // Task 5: replace with `store.market ? activeDiscounts() : []`
    discounts: [],
    passClaimable: store.market ? countClaimable(user) : 0,
    passPremium: store.market ? (getActivePass() !== null && user.pass_premium_pass_id === getActivePass()!.id) : false,
    passActive: store.market ? getActivePass() !== null : false,
    passBadge:
      store.market && getActivePass() !== null && user.pass_seen_pass_id !== getActivePass()!.id,
    questToast: null,
```
⚠️ `questToast: null` и `discounts: []` здесь — заглушки, Tasks 4/5 заменят. Поля в типе GameState добавляются в Step 5.

- [ ] **Step 5: shared types.ts — поля GameState/PublicUser**

В `packages/shared/src/types.ts`:
1. Добавить импорт: `import type { DiscountInfo } from './discounts';`
2. В `PublicUser` добавить:
```ts
  /** Pass XP raw counter (1000 XP = 1 pass level) */
  passXp: number;
```
3. В `GameState` добавить:
```ts
  /** Active discounts for shop items / wheel / pass premium */
  discounts: DiscountInfo[];
  /** Claimable pass rewards right now (hero badge) */
  passClaimable: number;
  /** Premium pass purchased for the active pass */
  passPremium: boolean;
  /** An active pass exists (drives shop card + pass section) */
  passActive: boolean;
  /** A pass the player has not opened yet — «new pass» badge on the hero card */
  passBadge: boolean;
  /** Completed-quest message to show as a toast (null = none) */
  questToast: string | null;
```

- [ ] **Step 6: market.ts — уровни из pass_xp**

В `apps/server/src/market.ts`:
1. Импорт `levelFromSpins` из './game.js' удалить; добавить `passLevelFromXp` в импорт из '@burnomer/shared'.
2. В `getMarket` заменить блок spinsStmt/levels:
```ts
  const xpStmt = db.prepare('SELECT pass_xp FROM users WHERE id = ?');
  const levels = new Map<number, number>();
  for (const sellerId of new Set(rows.map((r) => r.seller_id))) {
    const { pass_xp } = xpStmt.get(sellerId) as { pass_xp: number };
    levels.set(sellerId, passLevelFromXp(pass_xp));
  }
```
3. В `getPlayerProfile` удалить блок вычисления seasonSpins ради уровня; заменить:
```ts
  const level = passLevelFromXp(user.pass_xp);
```
(строки с `const seasonSpins = season ? ... : 0;` оставить ТОЛЬКО если seasonSpins используется ниже — проверь: он использовался только для level → удалить; переменная `season` остаётся для остального кода.)

- [ ] **Step 7: api.ts — /api/state + маршруты пасса**

В `apps/server/src/api.ts`:
1. `GET /api/state` заменить на:
```ts
  app.get('/api/state', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    return getState(user);
  });
```
Удалить из импортов `getSeasonSpinsCount` и `getSpinsCount`, если больше нигде в файле не используются (typecheck подскажет).
2. После маршрута `/api/daily` добавить:
```ts
  app.get('/api/pass', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    const pass = getActivePass();
    if (pass && user.pass_seen_pass_id !== pass.id) {
      db.prepare('UPDATE users SET pass_seen_pass_id = ? WHERE id = ?').run(pass.id, user.id);
    }
    return getPassState(user);
  });

  app.post('/api/pass/claim', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const body = request.body as { level?: number; track?: string } | null;
    const level = Math.round(Number(body?.level));
    const track: PassTrack = body?.track === 'premium' ? 'premium' : 'free';
    const result = claimPassReward(user, level, track);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return result;
  });
```
Импорт: `import { claimPassReward, getActivePass, getPassState } from './pass.js';` и тип `PassTrack` из '@burnomer/shared'.
3. `apps/server/src/index.ts`: `import { startPassScheduler } from './pass.js';` и вызов `startPassScheduler();` после `startSeasonScheduler();`.

- [ ] **Step 8: Тесты + typecheck**

Run: `npm run test -w @burnomer/server`
Run: `npm run typecheck -w @burnomer/server`
Expected: PASS. Если старые тесты используют `levelFromSpins` — заменить на `passLevelFromXp` из shared.

- [ ] **Step 9: Commit**

```bash
git add apps/server/src/pass.ts apps/server/src/pass.test.ts apps/server/src/game.ts apps/server/src/market.ts apps/server/src/api.ts apps/server/src/index.ts packages/shared/src/pass.ts packages/shared/src/types.ts
git commit -m "pass: core module, XP levels replace spin levels, /api/pass + claim"
```

---

### Task 4: Server quests.ts — трекинг, стрики, тосты, playtime

**Files:**
- Create: `apps/server/src/quests.ts`
- Create: `apps/server/src/quests.test.ts`
- Modify: `apps/server/src/game.ts` (хуки + questToast)
- Modify: `apps/server/src/market.ts` (buyListing hook)
- Modify: `apps/server/src/api.ts` (ensureDailyLogin, POST /api/presence/playtime)

**Interfaces:**
- Consumes: Task 1 (DAILY_QUESTS/WEEKLY_QUESTS/questPeriodKey/QuestDef), Task 3 (getActivePass).
- Produces: `trackQuest(userId, questId, delta=1)`, `ensureDailyLogin(user)`, `questStates(userId)`, `popQuestToast(userId): string | null`, `recordPlayMinute(userId)`.

**Важно про транзакции:** better-sqlite3 не допускает вложенные `db.transaction`. Вся логика одного trackQuest — ОДНА транзакция; вложенное обновление `dailies_6` делается внутренней функцией `progressWithinTx` (без собственной транзакции).

- [ ] **Step 1: Тест (падающий)** — `apps/server/src/quests.test.ts`

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const questsMod = await import('./quests.js');
const passMod = await import('./pass.js');

const now = Date.now();
let tgId = 11000;

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db.prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)').run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function launchPass(): void {
  passMod.savePassDraft({ name: 'q', endsInDays: 30 });
  assert.ok(passMod.launchPass().ok);
}

test('no active pass: no progress, no XP', () => {
  const user = newUser();
  questsMod.trackQuest(user.id, 'spin_50', 10);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'spin_50')!;
  assert.equal(s.progress, 0);
  const xp = (db.prepare('SELECT pass_xp FROM users WHERE id = ?').get(user.id) as { pass_xp: number }).pass_xp;
  assert.equal(xp, 0);
});

test('completion pays XP once; repeat tracking is a no-op', () => {
  launchPass();
  const user = newUser();
  questsMod.trackQuest(user.id, 'login', 1);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'login')!;
  assert.equal(s.completed, true);
  const xp = () => (db.prepare('SELECT pass_xp FROM users WHERE id = ?').get(user.id) as { pass_xp: number }).pass_xp;
  assert.equal(xp(), 300);
  questsMod.trackQuest(user.id, 'login', 1);
  assert.equal(xp(), 300);
});

test('sum quest accumulates and caps at target', () => {
  const user = newUser();
  questsMod.trackQuest(user.id, 'spin_50', 45);
  questsMod.trackQuest(user.id, 'spin_50', 45);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'spin_50')!;
  assert.equal(s.progress, 50);
  assert.equal(s.completed, true);
});

test('money quest sales_100k accumulates sums', () => {
  const user = newUser();
  questsMod.trackQuest(user.id, 'sales_100k', 60_000);
  questsMod.trackQuest(user.id, 'sales_100k', 60_000);
  const s = questsMod.questStates(user.id).daily.find((q) => q.id === 'sales_100k')!;
  assert.equal(s.progress, 100_000);
  assert.equal(s.completed, true);
});

test('dailies_6 weekly max = dailies completed today', () => {
  const user = newUser();
  for (const q of ['login', 'spin_50', 'sell_market', 'buy_market', 'collect_income', 'activate_buff', 'equip_plate']) {
    questsMod.trackQuest(user.id, q, 999);
  }
  const weekly = questsMod.questStates(user.id).weekly.find((q) => q.id === 'dailies_6')!;
  assert.equal(weekly.progress, 7);
  assert.equal(weekly.completed, true);
});

test('ensureDailyLogin: streak increments on consecutive days, noop same day', () => {
  launchPass();
  const user = newUser();
  questsMod.ensureDailyLogin(user);
  assert.equal(user.streak_days, 1);
  questsMod.ensureDailyLogin(user);
  assert.equal(user.streak_days, 1);
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  db.prepare('UPDATE users SET last_active_date = ?, streak_days = 2 WHERE id = ?').run(ymd, user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  questsMod.ensureDailyLogin(fresh);
  const row = db.prepare('SELECT streak_days FROM users WHERE id = ?').get(user.id) as { streak_days: number };
  assert.equal(row.streak_days, 3);
  const weekly = questsMod.questStates(fresh).weekly.find((q) => q.id === 'streak_3')!;
  assert.equal(weekly.progress, 3);
});

test('popQuestToast returns and clears the pending toast', () => {
  const user = newUser();
  questsMod.trackQuest(user.id, 'login', 1);
  const toast = questsMod.popQuestToast(user.id);
  assert.ok(toast !== null && toast.includes('300'));
  assert.equal(questsMod.popQuestToast(user.id), null);
});
```

- [ ] **Step 2: FAIL**

Run: `npm run test -w @burnomer/server`
Expected: FAIL — ./quests.js не найден

- [ ] **Step 3: Реализация `apps/server/src/quests.ts`**

```ts
/** Battle pass quests: daily (reset 00:00 local) and weekly (reset Monday).
 *  Progress lives in quest_progress keyed by period. Completing a quest pays
 *  XP once and queues a toast delivered by the next /api/state */
import { DAILY_QUESTS, WEEKLY_QUESTS, questPeriodKey, type QuestDef } from '@burnomer/shared';
import { db, type UserRow } from './db/index.js';
import { getActivePass } from './pass.js';

const pendingToasts = new Map<number, string[]>();

function defOf(questId: string): { def: QuestDef; scope: 'daily' | 'weekly' } | null {
  const daily = DAILY_QUESTS.find((q) => q.id === questId);
  if (daily) return { def: daily, scope: 'daily' };
  const weekly = WEEKLY_QUESTS.find((q) => q.id === questId);
  if (weekly) return { def: weekly, scope: 'weekly' };
  return null;
}

function periodKeyOf(scope: 'daily' | 'weekly'): string {
  return questPeriodKey(scope, new Date());
}

function pushToast(userId: number, message: string): void {
  const list = pendingToasts.get(userId) ?? [];
  list.push(message);
  pendingToasts.set(userId, list);
}

/** Delivered by getState — the client shows it as a toast */
export function popQuestToast(userId: number): string | null {
  const list = pendingToasts.get(userId);
  if (!list || list.length === 0) return null;
  const msg = list.shift()!;
  if (list.length === 0) pendingToasts.delete(userId);
  return msg;
}

export function addPassXp(userId: number, xp: number): void {
  db.prepare('UPDATE users SET pass_xp = pass_xp + ? WHERE id = ?').run(xp, userId);
}

function dailiesCompletedToday(userId: number): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS c FROM quest_progress WHERE user_id = ? AND period_key = ? AND completed_at IS NOT NULL')
      .get(userId, periodKeyOf('daily')) as { c: number }
  ).c;
}

/** Progress update WITHOUT its own transaction — always call inside one.
 *  Returns whether the quest just completed (XP paid exactly here) */
function progressWithinTx(
  userId: number,
  def: QuestDef,
  scope: 'daily' | 'weekly',
  key: string,
  delta: number,
): boolean {
  const row = db
    .prepare('SELECT progress, completed_at FROM quest_progress WHERE user_id = ? AND period_key = ? AND quest_id = ?')
    .get(userId, key, def.id) as { progress: number; completed_at: number | null } | undefined;
  if (row?.completed_at != null) return false;
  const current = row?.progress ?? 0;
  const next = Math.min(def.target, def.mode === 'max' ? Math.max(current, delta) : current + delta);
  const completed = next >= def.target;
  db.prepare(
    `INSERT INTO quest_progress (user_id, period_key, quest_id, progress, target, completed_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, period_key, quest_id) DO UPDATE SET progress = excluded.progress, completed_at = excluded.completed_at`,
  ).run(userId, key, def.id, next, def.target, completed ? Date.now() : null);
  if (completed) {
    addPassXp(userId, def.xp);
    pushToast(userId, `Задание выполнено: +${def.xp} XP`);
  }
  return completed;
}

/** Record quest progress. delta: sum — added; max — candidate value */
export function trackQuest(userId: number, questId: string, delta = 1): void {
  const found = defOf(questId);
  if (!found) return;
  if (!getActivePass()) return;
  const key = periodKeyOf(found.scope);
  db.transaction(() => {
    const completed = progressWithinTx(userId, found.def, found.scope, key, delta);
    if (completed && found.scope === 'daily') {
      const dailies = WEEKLY_QUESTS.find((q) => q.id === 'dailies_6')!;
      progressWithinTx(userId, dailies, 'weekly', periodKeyOf('weekly'), dailiesCompletedToday(userId));
    }
  })();
}

/** Login + streak bookkeeping on every state fetch (main mode).
 *  yesterday → streak++, today → noop, otherwise → reset to 1 */
export function ensureDailyLogin(user: UserRow): void {
  const now = new Date();
  const today = questPeriodKey('daily', now).slice(2);
  if (user.last_active_date === today) return;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const yesterday = questPeriodKey('daily', y).slice(2);
  const nextStreak = user.last_active_date === yesterday ? (user.streak_days ?? 0) + 1 : 1;
  db.prepare('UPDATE users SET streak_days = ?, last_active_date = ? WHERE id = ?').run(nextStreak, today, user.id);
  user.streak_days = nextStreak;
  user.last_active_date = today;
  trackQuest(user.id, 'login', 1);
  trackQuest(user.id, 'streak_3', nextStreak);
}

export function questStates(userId: number): {
  daily: Array<{ id: string; title: string; icon: string; xp: number; target: number; progress: number; completed: boolean }>;
  weekly: Array<{ id: string; title: string; icon: string; xp: number; target: number; progress: number; completed: boolean }>;
} {
  const load = (scope: 'daily' | 'weekly') => {
    const key = periodKeyOf(scope);
    const rows = db
      .prepare('SELECT quest_id, progress, completed_at FROM quest_progress WHERE user_id = ? AND period_key = ?')
      .all(userId, key) as Array<{ quest_id: string; progress: number; completed_at: number | null }>;
    const map = new Map(rows.map((r) => [r.quest_id, r]));
    const defs = scope === 'daily' ? DAILY_QUESTS : WEEKLY_QUESTS;
    return defs.map((d) => ({
      id: d.id,
      title: d.title,
      icon: d.icon,
      xp: d.xp,
      target: d.target,
      progress: Math.min(d.target, map.get(d.id)?.progress ?? 0),
      completed: map.get(d.id)?.completed_at != null,
    }));
  };
  return { daily: load('daily'), weekly: load('weekly') };
}

/** 30-min playtime quest: the mini app pings once a minute; the server
 *  throttles to ≥50 s so spam cannot accelerate the counter */
const lastPlayPing = new Map<number, number>();

export function recordPlayMinute(userId: number): void {
  const now = Date.now();
  if (now - (lastPlayPing.get(userId) ?? 0) < 50_000) return;
  lastPlayPing.set(userId, now);
  trackQuest(userId, 'play_30m', 1);
}
```

**Также в этом шаге — проводка `questStates` в pass.ts** (снимает заглушку Task 3):
в `apps/server/src/pass.ts` добавить импорт `import { questStates } from './quests.js';` и в `getPassState`
заменить заглушку `quests: { daily: [], weekly: [] },` (вместе с комментарием `// Task 4: ...`) на:
```ts
    quests: questStates(user.id),
```

- [ ] **Step 4: Хуки в game.ts**

Импорт: `import { popQuestToast, trackQuest } from './quests.js';` и в блоке из '@burnomer/shared' добавить `type Rarity` если нужно (для set ниже — можно без типа):
Верх файла, рядом с прочими константами:
```ts
const QUEST_RARE_RARITIES = new Set(['rare', 'epic', 'mythic', 'legendary', 'secret']);
```
1. `spin()` — после `doSpin();` перед `user.balance = balance;`:
```ts
  if (store.market) {
    trackQuest(user.id, 'spin_50', count);
    trackQuest(user.id, 'spins_500', count);
    if (spins.some((s) => QUEST_RARE_RARITIES.has(s.plate.rarity))) trackQuest(user.id, 'rare_plate', 1);
  }
```
2. `sellPlate()` — перед финальным `return { ok: true, balance: user.balance };`:
```ts
  if (store.market) {
    trackQuest(user.id, 'sell_market', 1);
    trackQuest(user.id, 'sell_10', 1);
    trackQuest(user.id, 'sales_100k', sellPrice);
  }
```
3. `sellBulk()` — после `const result = totalTx();` внутри `if (!result.ok) return result;` (т.е. после этой строки):
```ts
  if (store.market) {
    trackQuest(user.id, 'sell_market', result.sold);
    trackQuest(user.id, 'sell_10', result.sold);
    trackQuest(user.id, 'sales_100k', result.total);
  }
```
4. `setEquip()` — перед финальным `return { ok: true };`:
```ts
  if (equip && store.market) trackQuest(user.id, 'equip_plate', 1);
```
5. `collect()` — перед `return { ok: true, collected: pending, balance: user.balance };`:
```ts
  if (store.market && pending > 0) {
    trackQuest(user.id, 'collect_income', 1);
    trackQuest(user.id, 'slots_200k', pending);
    trackQuest(user.id, 'slots_500k', pending);
  }
```
6. `buyUpgrade()` — перед `return { ok: true, purchased: [...purchased, nodeId], balance: user.balance };`:
```ts
  if (store.market) trackQuest(user.id, 'buy_upgrade', 1);
```
7. `activateItem()` — перед `return { ok: true, buffs: ..., items: ... };`:
```ts
  if (store.market && item.category !== 'wheel') trackQuest(user.id, 'activate_buff', 1);
```
8. `getState()` — заменить заглушку `questToast: null,` на:
```ts
    questToast: popQuestToast(user.id),
```

- [ ] **Step 5: market.ts — buyListing hook**

В `buyListing` перед `return { ok: true, balance: user.balance };`:
```ts
  trackQuest(user.id, 'buy_market', 1);
```
Импорт: `import { trackQuest } from './quests.js';`

- [ ] **Step 6: api.ts — login + playtime**

1. Импорт: `import { ensureDailyLogin, recordPlayMinute } from './quests.js';`
2. В `GET /api/state` перед `return getState(user);`:
```ts
    ensureDailyLogin(user);
```
3. Новый маршрут (рядом с /api/collect):
```ts
  app.post('/api/presence/playtime', async (request) => {
    const user = (request as unknown as { user: UserRow }).user;
    recordPlayMinute(user.id);
    return { ok: true };
  });
```

- [ ] **Step 7: Тесты + typecheck**

Run: `npm run test -w @burnomer/server`
Run: `npm run typecheck -w @burnomer/server`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add apps/server/src/quests.ts apps/server/src/quests.test.ts apps/server/src/game.ts apps/server/src/market.ts apps/server/src/api.ts
git commit -m "quests: tracking, streaks, playtime, XP payouts + hooks across game/market"
```

---

### Task 5: Скидки (сервер) + покупка премиума + вебхук

**Files:**
- Create: `apps/server/src/discounts.ts`
- Create: `apps/server/src/discounts.test.ts`
- Modify: `apps/server/src/api.ts` (цены shop/wheel, premium-invoice, premium-dev, admin discounts CRUD)
- Modify: `apps/server/src/bot.ts` (payload kind 'pass')
- Modify: `apps/server/src/wheel.ts` (скидка на колесо)

**Interfaces:**
- Consumes: Task 1 (discountedPrice, DISCOUNT_TARGET_OPTIONS, DiscountTarget), Task 3 (getActivePass, grantPremium).
- Produces: `activeDiscounts()`, `discountPercentFor(target)`, `listAdminDiscounts(): AdminDiscountInfo[]`, `upsertDiscount(target, percent, endsAt)`, `deleteDiscount(id)`; эндпоинты `POST /api/pass/premium-invoice`, `POST /api/pass/premium-dev`, `GET/POST/DELETE /api/admin/discounts*`; цены всех инвойсов учитывают скидку; `state.discounts` заполнен (Task 3 уже подключил `activeDiscounts` в getState).

- [ ] **Step 1: Тест (падающий)** — `apps/server/src/discounts.test.ts`

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const mod = await import('./discounts.js');

test('upsert replaces the previous discount for the same target', () => {
  assert.ok(mod.upsertDiscount('item:luck_x2', 50, null).ok);
  assert.ok(mod.upsertDiscount('item:luck_x2', 20, Date.now() + 3_600_000).ok);
  const list = mod.listAdminDiscounts();
  assert.equal(list.length, 1);
  assert.equal(list[0]!.percent, 20);
});

test('expired discounts are not active; percent validated 1..99', () => {
  assert.ok(mod.upsertDiscount('wheel', 10, Date.now() - 1).ok);
  assert.equal(mod.discountPercentFor('wheel'), 0);
  assert.equal(mod.activeDiscounts().length, 0);
  assert.equal(mod.upsertDiscount('wheel', 0, null).ok, false);
  assert.equal(mod.upsertDiscount('wheel', 100, null).ok, false);
});

test('delete removes the row', () => {
  assert.ok(mod.upsertDiscount('pass', 15, null).ok);
  const row = mod.listAdminDiscounts().find((d) => d.target === 'pass')!;
  assert.ok(mod.deleteDiscount(row.id).ok);
  assert.equal(mod.discountPercentFor('pass'), 0);
});
```

- [ ] **Step 2: FAIL**

Run: `npm run test -w @burnomer/server`
Expected: FAIL — ./discounts.js не найден

- [ ] **Step 3: Реализация `apps/server/src/discounts.ts`**

```ts
/** Admin discounts: one active discount per target (item:<id> | wheel | pass).
 *  endsAt NULL = until the admin cancels it. Prices recompute at invoice
 *  creation time — the server is the source of truth */
import { DISCOUNT_TARGET_OPTIONS, type AdminDiscountInfo, type DiscountInfo, type DiscountTarget } from '@burnomer/shared';
import { db } from './db/index.js';

function isValidTarget(t: string): boolean {
  return DISCOUNT_TARGET_OPTIONS.some((o) => o.target === t);
}

export function activeDiscounts(now = Date.now()): DiscountInfo[] {
  const rows = db.prepare('SELECT target, percent, ends_at FROM discounts').all() as Array<{
    target: string;
    percent: number;
    ends_at: number | null;
  }>;
  return rows
    .filter((r) => isValidTarget(r.target) && (r.ends_at === null || r.ends_at > now))
    .map((r) => ({ target: r.target as DiscountTarget, percent: r.percent, endsAt: r.ends_at }));
}

export function discountPercentFor(target: DiscountTarget, now = Date.now()): number {
  const row = db.prepare('SELECT percent, ends_at FROM discounts WHERE target = ?').get(target) as
    | { percent: number; ends_at: number | null }
    | undefined;
  if (!row) return 0;
  if (row.ends_at !== null && row.ends_at <= now) return 0;
  return row.percent;
}

export function listAdminDiscounts(now = Date.now()): AdminDiscountInfo[] {
  const rows = db.prepare('SELECT id, target, percent, ends_at FROM discounts ORDER BY created_at DESC').all() as Array<{
    id: number;
    target: string;
    percent: number;
    ends_at: number | null;
  }>;
  return rows
    .filter((r) => isValidTarget(r.target))
    .map((r) => ({ id: r.id, target: r.target as DiscountTarget, percent: r.percent, endsAt: r.ends_at }))
    .filter((d) => d.endsAt === null || d.endsAt > now);
}

export function upsertDiscount(
  target: DiscountTarget,
  percent: number,
  endsAt: number | null,
): { ok: true } | { ok: false; error: string } {
  if (!isValidTarget(target)) return { ok: false, error: 'Неизвестная цель скидки' };
  const p = Math.round(percent);
  if (!Number.isFinite(p) || p < 1 || p > 99) return { ok: false, error: 'Скидка 1..99%' };
  const till = endsAt !== null && Number.isFinite(endsAt) && endsAt > Date.now() ? Math.round(endsAt) : null;
  db.prepare(
    `INSERT INTO discounts (target, percent, ends_at, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(target) DO UPDATE SET percent = excluded.percent, ends_at = excluded.ends_at`,
  ).run(target, p, till, Date.now());
  return { ok: true };
}

export function deleteDiscount(id: number): { ok: true } | { ok: false, error: string } {
  const res = db.prepare('DELETE FROM discounts WHERE id = ?').run(id);
  if (res.changes === 0) return { ok: false, error: 'Скидка не найдена' };
  return { ok: true };
}
```

- [ ] **Step 4: Цены — shop invoice, season invoice, wheel**

`api.ts`:
1. Импорты: `import { activeDiscounts, deleteDiscount, discountPercentFor, listAdminDiscounts, upsertDiscount } from './discounts.js';`; в импорт из '@burnomer/shared' добавить `discountedPrice` (если ещё нет).
2. `/api/shop/invoice` — вычислить цену и вернуть её:
```ts
    const price = discountedPrice(item.priceStars, discountPercentFor(`item:${item.id}`));
    const url = await bot.api.createInvoiceLink(
      item.name.slice(0, 32),
      item.description.slice(0, 255),
      `item:${item.id}:${user.tg_id}`,
      '',
      'XTR',
      [{ label: item.name.slice(0, 32), amount: price }],
    );
    return { url, price };
```
3. `/api/season/shop/invoice` — то же с базой `seasonPriceStars(item)`:
```ts
    const price = discountedPrice(seasonPriceStars(item), discountPercentFor(`item:${item.id}`));
```
и `amount: price` в инвойсе (ответ `{ url, price }` уже есть — оставить).

`wheel.ts` — в `createWheelSpin`:
```ts
  const price = discountedPrice(season ? WHEEL_SEASON_PRICE_STARS : WHEEL_PRICE_STARS, discountPercentFor('wheel'));
```
импорты: `discountedPrice` из '@burnomer/shared', `discountPercentFor` из './discounts.js'.

`game.ts` — снять заглушку скидок: заменить `// Task 5: replace with ...` + `discounts: [],` на:
```ts
    discounts: store.market ? activeDiscounts() : [],
```
и добавить импорт `import { activeDiscounts } from './discounts.js';`

`pass.ts` — скидка на премиум: добавить в импорт из '@burnomer/shared' `discountedPrice`, добавить
`import { discountPercentFor } from './discounts.js';`, и в `getPassState` заменить
`// Task 5: ...` + `premiumPrice: premiumOriginal,` на:
```ts
    premiumPrice: discountedPrice(premiumOriginal, discountPercentFor('pass')),
```

- [ ] **Step 5: Покупка премиума — API + бот**

`api.ts` (после /api/pass/claim):
```ts
  app.post('/api/pass/premium-invoice', async (request, reply) => {
    const user = (request as unknown as { user: UserRow }).user;
    const pass = getActivePass();
    if (!pass) return reply.code(400).send({ error: 'Пасс не активен' });
    if (user.pass_premium_pass_id === pass.id) return reply.code(400).send({ error: 'Платный пропуск уже куплен' });
    const bot = getBot();
    if (!bot) return reply.code(503).send({ error: 'Платежи недоступны' });
    const price = discountedPrice(pass.premium_price_stars, discountPercentFor('pass'));
    const url = await bot.api.createInvoiceLink(
      'Платный пропуск',
      `Пропуск «${pass.name}»: премиум-награды на всех уровнях`,
      `pass:${pass.id}:${user.tg_id}`,
      '',
      'XTR',
      [{ label: 'Платный пропуск', amount: price }],
    );
    return { url, price };
  });

  app.post('/api/pass/premium-dev', async (request, reply) => {
    if (!config.devMode) return reply.code(403).send({ error: 'Доступно только в dev-режиме' });
    const user = (request as unknown as { user: UserRow }).user;
    const pass = getActivePass();
    if (!pass) return reply.code(400).send({ error: 'Пасс не активен' });
    grantPremium(user.id, pass.id);
    return { ok: true };
  });
```
Дополнить импорт из './pass.js': `getActivePass, grantPremium` (рядом с уже импортированными).

`bot.ts` — в `message:successful_payment`, перед `if (kind !== 'item') return;`:
```ts
    if (kind === 'pass') {
      const passId = Number(seg[1]);
      const tgIdFinal = ctx.from?.id ?? Number(seg[2]);
      const row = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(tgIdFinal) as { id: number } | undefined;
      if (!row || !Number.isInteger(passId)) return;
      grantPremium(row.id, passId);
      await ctx
        .reply('🎫 Платный пропуск активирован! Премиум-награды уже пройденных уровней ждут в пассе.', appKeyboardBody())
        .catch(() => {});
      return;
    }
```
Импорт: `import { grantPremium } from './pass.js';`

- [ ] **Step 6: Админские маршруты скидок (api.ts, секция admin)**

```ts
  app.get('/api/admin/discounts', async () => ({ discounts: listAdminDiscounts() }));

  app.post('/api/admin/discounts', async (request, reply) => {
    const body = request.body as { target?: string; percent?: number; endsAt?: number | null } | null;
    const result = upsertDiscount(
      (body?.target ?? '') as Parameters<typeof upsertDiscount>[0],
      Number(body?.percent),
      body?.endsAt != null ? Number(body.endsAt) : null,
    );
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return { discounts: listAdminDiscounts() };
  });

  app.delete('/api/admin/discounts/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const result = deleteDiscount(id);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return { discounts: listAdminDiscounts() };
  });
```

- [ ] **Step 7: Тесты + typecheck**

Run: `npm run test -w @burnomer/server`
Run: `npm run typecheck -w @burnomer/server`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add apps/server/src/discounts.ts apps/server/src/discounts.test.ts apps/server/src/api.ts apps/server/src/bot.ts apps/server/src/wheel.ts
git commit -m "discounts: admin CRUD, prices in shop/wheel/pass; premium purchase + webhook"
```

---

### Task 6: Админ-управление пассом (маршруты launch и др.)

**Files:**
- Modify: `apps/server/src/api.ts` (admin маршруты пасса)

**Interfaces:**
- Consumes: Task 3 (adminPassState, savePassDraft, setPassReward, launchPass, notifyPassStart — уже реализованы).
- Produces: `GET /api/admin/pass` → AdminPassState; `POST /api/admin/pass` (сохранение черновика); `POST /api/admin/pass/:id/reward`; `POST /api/admin/pass/launch` { confirm: true } + broadcast.

- [ ] **Step 1: Маршруты (api.ts, секция admin, рядом с season admin)**

```ts
  app.get('/api/admin/pass', async () => adminPassState());

  app.post('/api/admin/pass', async (request, reply) => {
    const body = request.body as { name?: string; startsAt?: number; endsAt?: number; premiumPriceStars?: number } | null;
    const result = savePassDraft(body ?? {});
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return adminPassState();
  });

  app.post('/api/admin/pass/:id/reward', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const body = request.body as { level?: number; track?: string; kind?: string | null; value?: string | null } | null;
    const track: PassTrack = body?.track === 'premium' ? 'premium' : 'free';
    const kind = body?.kind === null || body?.kind === undefined ? null : body.kind === 'money' ? 'money' : 'item';
    const result = setPassReward(id, Math.round(Number(body?.level)), track, kind, body?.value ?? null);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return adminPassState();
  });

  app.post('/api/admin/pass/launch', async (request, reply) => {
    const body = request.body as { confirm?: boolean } | null;
    if (body?.confirm !== true) return reply.code(400).send({ error: 'Требуется подтверждение' });
    const res = launchPass();
    if (!res.ok) return reply.code(400).send({ error: res.error });
    notifyPassStart(res.pass);
    return adminPassState();
  });
```
Импорт из './pass.js' дополнить: `adminPassState, launchPass, notifyPassStart, savePassDraft, setPassReward`.

- [ ] **Step 2: Тест в pass.test.ts (дописать)**

```ts
test('adminPassState: current pass with rewards and premiumBuyers', () => {
  const passId = launchTestPass();
  passMod.setPassReward(passId, 5, 'free', 'money', '30000');
  const user = newUser();
  passMod.grantPremium(user.id, passId);
  const state = passMod.adminPassState();
  assert.equal(state.current?.id, passId);
  assert.equal(state.current?.premiumBuyers, 1);
  assert.equal(state.current?.levels[4]!.free?.value, '30000');
  assert.equal(state.draft, null);
});
```

- [ ] **Step 3: Тесты + typecheck**

Run: `npm run test -w @burnomer/server`
Run: `npm run typecheck -w @burnomer/server`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/pass.test.ts apps/server/src/api.ts
git commit -m "pass: admin draft CRUD, launch with broadcast, admin state endpoint"
```

---

### Task 7: Клиент — api.ts, state.tsx, App.tsx (проводка)

**Files:**
- Modify: `apps/mini-app/src/api.ts`
- Modify: `apps/mini-app/src/state.tsx`
- Modify: `apps/mini-app/src/App.tsx`
- Modify: `apps/mini-app/src/components/Tutorial.tsx` (только типы — шаги в Task 10)
- Modify: `apps/mini-app/src/screens/ProfileScreen.tsx` (минимально: тип ProfileSection + секция-заглушка, чтобы типы сошлись; полный экран в Task 8)

**Interfaces:**
- Produces: `api.passScreen/passClaim/passPremiumInvoice/passPremiumDev/playtime/adminPass/adminSavePassDraft/adminSetPassReward/adminLaunchPass/adminDiscounts/adminUpsertDiscount/adminDeleteDiscount`; `TutorialScreen` включает `'pass'`; `TutorialNavigate.toPass()`; порог tutorialDone = 18; тост из `state.questToast`.

- [ ] **Step 1: api.ts (клиент)**

Добавить в импорт типов из '@burnomer/shared': `AdminPassState`, `AdminDiscountInfo`, `PassScreenData`, `PassTrack`.
В объект `api` добавить (без pfx — только main):
```ts
  passScreen: () => request<PassScreenData>('/api/pass'),
  passClaim: (level: number, track: PassTrack) =>
    request<{ ok: boolean }>('/api/pass/claim', 'POST', { level, track }),
  passPremiumInvoice: () => request<{ url: string; price: number }>('/api/pass/premium-invoice', 'POST', {}),
  passPremiumDev: () => request<{ ok: boolean }>('/api/pass/premium-dev', 'POST', {}),
  playtime: () => request<{ ok: boolean }>('/api/presence/playtime', 'POST', {}),
  adminPass: () => request<AdminPassState>('/api/admin/pass'),
  adminSavePassDraft: (input: { name?: string; startsAt?: number; endsAt?: number; premiumPriceStars?: number }) =>
    request<AdminPassState>('/api/admin/pass', 'POST', input),
  adminSetPassReward: (
    passId: number,
    level: number,
    track: PassTrack,
    kind: 'money' | 'item' | null,
    value: string | null,
  ) => request<AdminPassState>(`/api/admin/pass/${passId}/reward`, 'POST', { level, track, kind, value }),
  adminLaunchPass: () => request<AdminPassState>('/api/admin/pass/launch', 'POST', { confirm: true }),
  adminDiscounts: () => request<{ discounts: AdminDiscountInfo[] }>('/api/admin/discounts'),
  adminUpsertDiscount: (target: string, percent: number, endsAt: number | null) =>
    request<{ discounts: AdminDiscountInfo[] }>('/api/admin/discounts', 'POST', { target, percent, endsAt }),
  adminDeleteDiscount: (id: number) =>
    request<{ discounts: AdminDiscountInfo[] }>(`/api/admin/discounts/${id}`, 'DELETE'),
```

- [ ] **Step 2: state.tsx**

1. В `refresh()` после `setState(s); setStateAt(Date.now());`:
```ts
      if (s?.questToast) setError(s.questToast);
```
2. В `markTutorialStep` заменить `tutorialDone: step >= 10` на `tutorialDone: step >= 18`.

- [ ] **Step 3: App.tsx**

1. Если нет — добавить `import { api } from './api';`
2. В `tutorialNavigate` добавить:
```ts
    toPass: () => {
      setTab('profile');
      setProfileSection('pass');
    },
```
3. В `tutorialScreen` добавить ветку перед 'profile'-overview:
```ts
        : tab === 'profile' && profileSection === 'pass'
          ? 'pass'
```
4. В эффекте выхода из сезонных секций: `setProfileSection((s) => (s === 'rewards' || s === 'promo' || s === 'pass' ? 'overview' : s));`
5. Playtime-пинг (main-режим, раз в минуту) — новый эффект внутри Shell:
```ts
  useEffect(() => {
    if (mode === 'season') return;
    const t = setInterval(() => void api.playtime().catch(() => {}), 60_000);
    return () => clearInterval(t);
  }, [mode]);
```

- [ ] **Step 4: Tutorial.tsx — типы**

```ts
export type TutorialScreen = 'generator' | 'plates' | 'profile' | 'upgrades' | 'pass' | 'other';

export interface TutorialNavigate {
  toGenerator(): void;
  toPlates(): void;
  toUpgrades(): void;
  toProfile(): void;
  toPass(): void;
  toOverview(): void;
}
```

- [ ] **Step 5: ProfileScreen.tsx — минимальная проводка**

1. `ProfileSection` добавить `'pass'`:
```ts
export type ProfileSection = 'overview' | 'stats' | 'pass' | 'rewards' | 'upgrades' | 'history' | 'top' | 'promo' | 'support' | 'admin';
```
2. В секционном рендере добавить временную заглушку (Task 8 заменит):
```tsx
        {section === 'pass' && mode !== 'season' && <div className="empty-note">Пасс загружается…</div>}
```

- [ ] **Step 6: Typecheck**

Run: `npm run typecheck -w @burnomer/mini-app`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add apps/mini-app/src/api.ts apps/mini-app/src/state.tsx apps/mini-app/src/App.tsx apps/mini-app/src/components/Tutorial.tsx apps/mini-app/src/screens/ProfileScreen.tsx
git commit -m "mini-app: pass/discount API client, quest toasts, tutorial types for pass screen"
```

---

### Task 8: PassStrip + PassScreen + профиль (гуишка → пасс, статистика под гуишкой)

**Files:**
- Create: `apps/mini-app/src/screens/PassStrip.tsx`
- Create: `apps/mini-app/src/screens/PassScreen.tsx`
- Modify: `apps/mini-app/src/screens/ProfileScreen.tsx`
- Modify: `apps/mini-app/src/styles.css` (блок в конец файла)

**Interfaces:**
- Consumes: Task 7 api (`api.passScreen/passClaim/passPremiumInvoice/passPremiumDev`), shared (`PassScreenData`, `PassLevelRewards`, `PassTrack`, `rewardIcon`, `rewardLabel`, `MAX_PASS_LEVEL`, `XP_PER_LEVEL`).
- Produces: `PassStrip` с пропсами `{ levels, claimed: ReadonlySet<string>, currentLevel, premium, premiumPrice, premiumOriginal, showBuyButton?, onBuyPremium?, onClaim?, onEditTile?, showLocks? }` — переиспользуется админкой в Task 11; `PassScreen`; ProfileSection `'pass'`; data-tut атрибуты `profile-hero`, `pass-premium-tile`, `pass-free-tile`, `pass-locked-tile`, `pass-quests-daily`, `pass-quests-weekly`, `pass-header`.

- [ ] **Step 1: PassStrip.tsx**

```tsx
import { MAX_PASS_LEVEL, rewardIcon, rewardLabel, type PassLevelRewards, type PassTrack } from '@burnomer/shared';
import { IconLock } from '../components/Icons';

interface PassStripProps {
  levels: PassLevelRewards[];
  claimed: ReadonlySet<string>;
  currentLevel: number;
  premium: boolean;
  premiumPrice: number;
  premiumOriginal: number;
  showBuyButton?: boolean;
  onBuyPremium?: () => void;
  onClaim?: (level: number, track: PassTrack) => void;
  /** admin editor: tapping a tile calls this instead of claiming */
  onEditTile?: (level: number, track: PassTrack) => void;
  /** false = show all tiles unlocked (admin preview) */
  showLocks?: boolean;
}

function canClaim(level: number, track: PassTrack, p: PassStripProps): boolean {
  if (level > p.currentLevel) return false;
  if (track === 'premium' && !p.premium) return false;
  return !p.claimed.has(`${level}:${track}`);
}

/** Two-track battle pass rail: premium tiles on top, free below, aligned per
 *  level; scrolls right; the intro pair sits before level 1 */
export function PassStrip(props: PassStripProps) {
  const { levels } = props;
  const firstClaimableFree = levels.find((l) => l.free && canClaim(l.level, 'free', props));
  const lockedExample = levels.find((l) => props.showLocks !== false && l.level > props.currentLevel);

  const tile = (l: PassLevelRewards, track: PassTrack) => {
    const reward = track === 'free' ? l.free : l.premium;
    const locked = props.showLocks !== false && l.level > props.currentLevel;
    const premiumLocked = track === 'premium' && !props.premium;
    const isClaimed = props.claimed.has(`${l.level}:${track}`);
    const claimable = reward !== null && canClaim(l.level, track, props);
    const isCurrent = l.level === props.currentLevel;
    const cls = [
      'pass-tile',
      track === 'premium' ? 'pass-tile-premium' : 'pass-tile-free',
      isCurrent ? 'pass-tile-current' : '',
      locked || premiumLocked ? 'pass-tile-locked' : '',
      isClaimed ? 'pass-tile-claimed' : '',
      claimable ? 'pass-tile-claimable' : '',
      !reward ? 'pass-tile-empty' : '',
    ]
      .filter(Boolean)
      .join(' ');
    // data-tut: the intro premium tile already carries pass-premium-tile —
    // here only the free and locked examples are marked (must stay unique)
    const dataTut =
      track === 'free' && l === firstClaimableFree
        ? 'pass-free-tile'
        : locked && l === lockedExample
          ? 'pass-locked-tile'
          : undefined;
    return (
      <button
        key={`${track}-${l.level}`}
        className={cls}
        data-tut={dataTut}
        onClick={() => {
          if (props.onEditTile) props.onEditTile(l.level, track);
          else if (claimable) props.onClaim?.(l.level, track);
        }}
      >
        <span className="pass-tile-level">{l.level}</span>
        {reward ? (
          <>
            <span className="pass-tile-icon">{rewardIcon(reward)}</span>
            <span className="pass-tile-label">{rewardLabel(reward)}</span>
          </>
        ) : (
          <span className="pass-tile-icon pass-tile-noicon">·</span>
        )}
        {(locked || premiumLocked) && (
          <span className="pass-tile-lock">
            <IconLock size={14} />
          </span>
        )}
        {isClaimed && <span className="pass-tile-done">✓</span>}
        {claimable && (
          <span
            className="pass-tile-claim-btn"
            onClick={(e) => {
              e.stopPropagation();
              props.onClaim?.(l.level, track);
            }}
          >
            Собрать
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="pass-strip">
      <div className="pass-strip-intro">
        <button
          className={`pass-tile pass-tile-premium pass-tile-intro ${props.premium ? 'pass-tile-claimed' : ''}`}
          data-tut="pass-premium-tile"
          onClick={props.onBuyPremium}
        >
          <span className="pass-tile-intro-title">ПЛАТНЫЙ ПРОПУСК</span>
          {props.premium ? (
            <span className="pass-tile-intro-owned">КУПЛЕН ✓</span>
          ) : (
            <>
              <span className="pass-tile-intro-price">
                {props.premiumOriginal !== props.premiumPrice && <s>{props.premiumOriginal}⭐</s>} {props.premiumPrice}⭐
              </span>
              {props.showBuyButton && <span className="pass-tile-claim-btn">Купить</span>}
            </>
          )}
        </button>
        <div className="pass-tile pass-tile-free pass-tile-intro">
          <span className="pass-tile-intro-title">БЕСПЛАТНЫЙ ПРОПУСК</span>
          <span className="pass-tile-intro-sub">награды для всех</span>
        </div>
      </div>
      <div className="pass-strip-cols">
        {levels.map((l) => (
          <div className="pass-col" key={l.level}>
            {tile(l, 'premium')}
            {tile(l, 'free')}
          </div>
        ))}
      </div>
      <div className="pass-strip-end">MAX · {MAX_PASS_LEVEL}</div>
    </div>
  );
}
```

- [ ] **Step 2: PassScreen.tsx**

```tsx
import { useEffect, useState } from 'react';
import { XP_PER_LEVEL, type PassScreenData, type PassTrack } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { haptic, openInvoice } from '../telegram';
import { PassStrip } from './PassStrip';

function formatLeft(ms: number): string {
  if (ms <= 0) return 'завершён';
  const h = Math.floor(ms / 3_600_000);
  const d = Math.floor(h / 24);
  return d > 0 ? `${d}д ${h % 24}ч` : `${h}ч`;
}

export function PassScreen() {
  const { refresh, setError, state, tutorialOpen } = useStore();
  const [data, setData] = useState<PassScreenData | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.passScreen().then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'));
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // During the tutorial touch scrolling is blocked by the coach — slide the
  // strip so the highlighted tile is inside the visible area
  useEffect(() => {
    if (!tutorialOpen || !data) return;
    document
      .querySelector('[data-tut="pass-free-tile"], [data-tut="pass-locked-tile"]')
      ?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [tutorialOpen, data]);

  if (!data) return <div className="loading">Загрузка…</div>;

  const xpInLevel = data.level >= 100 ? XP_PER_LEVEL : data.xp % XP_PER_LEVEL;

  const claim = async (level: number, track: PassTrack) => {
    if (busy || tutorialOpen) return;
    setBusy(true);
    try {
      await api.passClaim(level, track);
      haptic('success');
      await load();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сбора');
    } finally {
      setBusy(false);
    }
  };

  const load = () => api.passScreen().then(setData).catch(() => {});

  const buyPremium = async () => {
    if (busy || data.premium || tutorialOpen) return;
    setBusy(true);
    try {
      if (state?.devMode) {
        await api.passPremiumDev();
        setError('[DEV] Платный пропуск активирован');
      } else {
        const { url } = await api.passPremiumInvoice();
        const status = await openInvoice(url);
        if (status === 'paid') {
          haptic('success');
          setError('Платный пропуск активирован!');
        } else if (status === 'failed') {
          setError('Оплата не прошла');
        }
      }
      await load();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка покупки');
    } finally {
      setBusy(false);
    }
  };

  const questCard = (q: PassScreenData['quests']['daily'][number]) => (
    <div className={`quest-card ${q.completed ? 'quest-done' : ''}`} key={q.id}>
      <span className="quest-icon">{q.icon}</span>
      <span className="quest-body">
        <span className="quest-title">{q.title}</span>
        <span className="quest-bar">
          <span className="quest-bar-fill" style={{ width: `${Math.min(100, (q.progress / q.target) * 100)}%` }} />
        </span>
      </span>
      <span className="quest-reward">{q.completed ? '✓' : `+${q.xp} XP`}</span>
    </div>
  );

  return (
    <div className="screen pass-screen">
      <div className="pass-header" data-tut="pass-header">
        <div>
          <div className="screen-title">{data.pass ? data.pass.name.toUpperCase() : 'БОЕВОЙ ПРОПУС'}</div>
          {data.pass && <div className="screen-sub">До конца: {formatLeft(data.pass.endsAt - now)}</div>}
        </div>
        <div className="pass-level-badge">
          <b>{data.level}</b>
          <span>УРОВЕНЬ</span>
          <div className="level-progress">
            <div className="level-progress-fill" style={{ width: `${(xpInLevel / XP_PER_LEVEL) * 100}%` }} />
          </div>
          <span className="pass-xp">{data.level >= 100 ? 'MAX' : `${xpInLevel}/${XP_PER_LEVEL} XP`}</span>
        </div>
      </div>

      {!data.pass ? (
        <div className="card pass-empty">Следующий пасс скоро! Выполняй задания — опыт пригодится.</div>
      ) : (
        <>
          <PassStrip
            levels={data.levels}
            claimed={new Set(data.claimed)}
            currentLevel={data.level}
            premium={data.premium}
            premiumPrice={data.premiumPrice}
            premiumOriginal={data.premiumOriginal}
            showBuyButton={!data.premium}
            onBuyPremium={() => void buyPremium()}
            onClaim={(l, t) => void claim(l, t)}
          />
          <div className="pass-quests">
            <div className="shop-section-title" data-tut="pass-quests-daily">📅 ЕЖЕДНЕВНЫЕ ЗАДАНИЯ</div>
            <div className="quest-list">{data.quests.daily.map(questCard)}</div>
            <div className="shop-section-title" data-tut="pass-quests-weekly">🗓️ ЕЖЕНЕДЕЛЬНЫЕ ЗАДАНИЯ</div>
            <div className="quest-list">{data.quests.weekly.map(questCard)}</div>
          </div>
        </>
      )}
    </div>
  );
}
```
Примечание: `load` объявлен после `claim` — JavaScript поднимет `const` нет; переносим `const load = ...` ВЫШЕ `claim`. В финальном коде порядок: state → useEffect → `const load` → `claim` → `buyPremium`.

- [ ] **Step 3: ProfileScreen.tsx**

1. Импорт: `import { PassScreen } from './PassScreen';`
2. Секцию-заглушку из Task 7 заменить на:
```tsx
        {section === 'pass' && mode !== 'season' && <PassScreen />}
```
3. Ху-карточка — `onClick={() => setSection('pass')}` (было `setSection('stats')`), добавить атрибут `data-tut="profile-hero"`:
```tsx
      <button className="card profile-hero profile-hero-tap" data-tut="profile-hero" onClick={() => setSection('pass')}>
```
4. XP-прогресс вместо `spins % 50` — удалить строку `const levelProgress = user.spins % 50;`, вместо неё:
```tsx
  const xpInLevel = user.level >= 100 ? 1000 : user.passXp % 1000;
```
и внутри карточки:
```tsx
          <span className="profile-level">
            УРОВЕНЬ {user.level} · {user.level >= 100 ? 'MAX' : `${xpInLevel}/1000`}
          </span>
          <div className="level-progress">
            <div className="level-progress-fill" style={{ width: `${(xpInLevel / 1000) * 100}%` }} />
          </div>
```
5. Статистика под гуишкой: сразу после закрывающего `</button>` ху-карточки вставить `<ProfileStats />` (компонент уже объявлен выше в файле).
6. Бейджи на ху-карточке (перед `<IconArrowRight ... />`):
```tsx
        {state.passBadge && <span className="menu-badge">ПАСС</span>}
        {state.passClaimable > 0 && <span className="menu-badge">{state.passClaimable}</span>}
```
7. Если возвращает `<ProfileStats />` в overview — секция 'stats' больше не используется: убрать `{section === 'stats' && <ProfileStats />}` и `'stats'` из ProfileSection (проверить отсутствие ссылок на setSection('stats')).

- [ ] **Step 4: styles.css — блок в конец файла**

```css
/* ---------- Battle pass ---------- */
.pass-screen { display: flex; flex-direction: column; gap: 12px; }
.pass-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.pass-level-badge { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; min-width: 86px; }
.pass-level-badge b { font-size: 26px; line-height: 1; color: #ffd34d; }
.pass-level-badge span { font-size: 10px; color: #8b8fa3; letter-spacing: 0.08em; }
.pass-xp { font-size: 10px; color: #ffd34d; }
.pass-level-badge .level-progress { width: 86px; }
.pass-empty { text-align: center; padding: 26px 16px; color: #8b8fa3; }

.pass-strip { overflow-x: auto; display: flex; gap: 8px; padding: 8px 4px 12px; }
.pass-strip-intro { display: flex; flex-direction: column; gap: 8px; flex: 0 0 auto; }
.pass-strip-cols { display: flex; gap: 8px; flex: 0 0 auto; }
.pass-col { display: flex; flex-direction: column; gap: 8px; }
.pass-strip-end { flex: 0 0 auto; align-self: center; font-size: 11px; color: #8b8fa3; padding: 0 10px; letter-spacing: 0.1em; }

.pass-tile { position: relative; width: 76px; height: 76px; border-radius: 16px; border: 1px solid rgba(255,255,255,0.08);
  background: rgba(255,255,255,0.04); display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 2px; padding: 4px; overflow: hidden; }
.pass-tile-premium { border-color: rgba(255,211,77,0.45); background: rgba(255,211,77,0.07); }
.pass-tile-current { outline: 2px solid #ffd34d; outline-offset: 1px; }
.pass-tile-locked { opacity: 0.45; filter: grayscale(0.5); }
.pass-tile-claimed { opacity: 0.75; }
.pass-tile-empty { opacity: 0.35; }
.pass-tile-level { position: absolute; top: 3px; left: 6px; font-size: 9px; color: #8b8fa3; }
.pass-tile-icon { font-size: 22px; line-height: 1; }
.pass-tile-noicon { color: #8b8fa3; }
.pass-tile-label { font-size: 8.5px; text-align: center; line-height: 1.15; }
.pass-tile-lock, .pass-tile-done { position: absolute; right: 4px; bottom: 4px; }
.pass-tile-done { color: #4cd964; font-weight: 700; }
.pass-tile-claim-btn { position: absolute; left: 4px; right: 4px; bottom: 4px; background: #4cd964; color: #04120a;
  font-size: 10px; font-weight: 700; border-radius: 8px; padding: 3px 0; text-align: center; }
.pass-tile-claimable { border-color: #4cd964; }
.pass-tile-intro { justify-content: center; gap: 6px; }
.pass-tile-intro-title { font-size: 9px; font-weight: 800; letter-spacing: 0.06em; text-align: center; }
.pass-tile-intro-price { font-size: 13px; font-weight: 700; color: #ffd34d; }
.pass-tile-intro-price s { color: #8b8fa3; font-size: 10px; margin-right: 4px; }
.pass-tile-intro-owned { color: #4cd964; font-size: 11px; font-weight: 700; }
.pass-tile-intro-sub { font-size: 8.5px; color: #8b8fa3; }

.pass-quests { display: flex; flex-direction: column; gap: 8px; }
.quest-list { display: flex; flex-direction: column; gap: 8px; }
.quest-card { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px;
  background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07); }
.quest-done { opacity: 0.55; }
.quest-icon { font-size: 20px; }
.quest-body { flex: 1; display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.quest-title { font-size: 12.5px; }
.quest-bar { height: 5px; border-radius: 3px; background: rgba(255,255,255,0.08); overflow: hidden; }
.quest-bar-fill { display: block; height: 100%; background: #ffd34d; border-radius: 3px; }
.quest-reward { font-size: 11px; font-weight: 700; color: #ffd34d; white-space: nowrap; }

/* Shop discounts: struck-through old price */
.shop-price-old { text-decoration: line-through; opacity: 0.55; margin-right: 5px; font-size: 12px; }
```
⚠️ Исполнитель сверяет цвета (#8b8fa3, #ffd34d и т.п.) с фактическими значениями соседних правил styles.css (`.menu-sub`, `.stat-label`) и подгоняет под палитру проекта.

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck -w @burnomer/mini-app`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/mini-app/src/screens/PassStrip.tsx apps/mini-app/src/screens/PassScreen.tsx apps/mini-app/src/screens/ProfileScreen.tsx apps/mini-app/src/styles.css
git commit -m "mini-app: pass screen with two-track rail, quests panel, hero opens pass"
```

---

### Task 9: Магазин — цены со скидками + карточка пасса

**Files:**
- Modify: `apps/mini-app/src/screens/ShopScreen.tsx`

**Interfaces:**
- Consumes: `state.discounts: DiscountInfo[]`, `state.passActive`, `state.passPremium`, `priceWithDiscount` (shared), `api.passScreen/passPremiumInvoice/passPremiumDev`.

- [ ] **Step 1: Цены товаров и колеса**

1. Импорт из '@burnomer/shared' дополнить: `priceWithDiscount`, типы `DiscountInfo`, `DiscountTarget`.
2. Внутри `ShopScreen` (после `owned`) добавить хелпер:
```tsx
  const discounts = (state?.discounts ?? []) as DiscountInfo[];
  const itemPrice = (base: number, target: DiscountTarget) => priceWithDiscount(base, discounts, target);
```
3. Кнопка товара в списке — заменить `{mode === 'season' ? seasonPriceStars(item) : item.priceStars}` на:
```tsx
                      {(() => {
                        const base = mode === 'season' ? seasonPriceStars(item) : item.priceStars;
                        const price = itemPrice(base, `item:${item.id}`);
                        return price !== base ? (
                          <>
                            <s className="shop-price-old">{base}</s>
                            {price}
                          </>
                        ) : (
                          price
                        );
                      })()}
```
4. В `WheelCard`: цена со скидкой — после `const price = mode === 'season' ? WHEEL_SEASON_PRICE_STARS : WHEEL_PRICE_STARS;`:
```tsx
  const finalPrice = priceWithDiscount(price, (state?.discounts ?? []) as DiscountInfo[], 'wheel');
```
Кнопку колеса заменить целиком:
```tsx
      <button className={`btn btn-primary btn-wheel ${spinning ? 'is-loading' : ''}`} disabled={spinning} onClick={() => void spin()}>
        {spinning
          ? 'КРУТИМ…'
          : freeSpins > 0
            ? <>КРУТИТЬ · БЕСПЛАТНО{freeSpins > 1 ? ` ×${freeSpins}` : ''}</>
            : (
              <>
                КРУТИТЬ ·{' '}
                {finalPrice !== price && <s className="shop-price-old">{price}⭐</s>}
                {finalPrice}⭐
              </>
            )}
      </button>
```

- [ ] **Step 2: Карточка «Платный пропуск»**

В `ShopScreen`, после `<WheelCard />`, добавить:
```tsx
      {state.passActive && mode !== 'season' && <PassShopCard />}
```
И компоненты в том же файле (после WheelCard):
```tsx
function PassShopCard() {
  const { state, refresh, setError } = useStore();
  const [busy, setBusy] = useState(false);
  const [prices, setPrices] = useState<{ p: number; o: number } | null>(null);
  const premium = state?.passPremium ?? false;

  useEffect(() => {
    api
      .passScreen()
      .then((d) => d.pass && setPrices({ p: d.premiumPrice, o: d.premiumOriginal }))
      .catch(() => {});
  }, []);

  const buy = async () => {
    if (busy || premium) return;
    setBusy(true);
    try {
      if (state?.devMode) {
        await api.passPremiumDev();
        setError('[DEV] Платный пропуск активирован');
      } else {
        const { url } = await api.passPremiumInvoice();
        const status = await openInvoice(url);
        if (status === 'paid') setError('Платный пропуск активирован!');
        else if (status === 'failed') setError('Оплата не прошла');
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка покупки');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card shop-card shop-card-wide">
      <div className="shop-art">🎫</div>
      <div className="shop-card-body">
        <span className="shop-card-name">Платный пропуск</span>
        <span className="shop-card-desc">Премиум-награды на всех 100 уровнях боевого пропуска</span>
        <button className={`btn btn-shop ${busy ? 'is-loading' : ''}`} disabled={busy || premium} onClick={() => void buy()}>
          <IconStar size={13} />
          {premium ? (
            'КУПЛЕН ✓'
          ) : prices ? (
            prices.p !== prices.o ? (
              <>
                <s className="shop-price-old">{prices.o}⭐</s>
                {prices.p}⭐
              </>
            ) : (
              <>{prices.o}⭐</>
            )
          ) : (
            '1000⭐'
          )}
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Typecheck + Commit**

Run: `npm run typecheck -w @burnomer/mini-app`
Expected: PASS
```bash
git add apps/mini-app/src/screens/ShopScreen.tsx
git commit -m "shop: discount prices with strikethrough, pass premium card"
```

---

### Task 10: Обучение — подсветка пути к пассу

**Files:**
- Modify: `apps/mini-app/src/components/Tutorial.tsx`
- Modify: `apps/server/src/api.ts` (clamp шага 18, done → 18)

**Interfaces:**
- Consumes: Task 7 (`'pass'` TutorialScreen, `toPass`), data-tut из Tasks 8 (`profile-hero`, `pass-premium-tile`, `pass-free-tile`, `pass-locked-tile`, `pass-quests-daily`, `pass-quests-weekly`, `pass-header`).
- Produces: шаги 10-17 тура по пассу, FINISH=18, TOTAL=18.

- [ ] **Step 1: Константы шагов**

В Tutorial.tsx заменить блок констант:
```ts
const WELCOME = 1;
const SPIN = 2;
const REWARD = 3;
const NAV_PLATES = 4;
const SLOT_TILE = 5;
const SLOT_PICKER = 6;
const NAV_PROFILE = 7;
const NAV_UPGRADES = 8;
const UPGRADE = 9;
const NAV_PROFILE_BACK = 10;
const PASS_OPEN = 11;
const PASS_PREMIUM = 12;
const PASS_FREE = 13;
const PASS_LOCK = 14;
const PASS_QUESTS_DAILY = 15;
const PASS_QUESTS_WEEKLY = 16;
const PASS_XP = 17;
const FINISH = 18;
const TOTAL = 18;
```

- [ ] **Step 2: Новые шаги в STEPS**

Добавить после `[UPGRADE]`:
```ts
  [NAV_PROFILE_BACK]: {
    kind: 'click',
    id: NAV_PROFILE_BACK,
    screen: 'upgrades',
    target: '[data-tut="tab-profile"]',
    rings: ['[data-tut="tab-profile"]'],
    title: 'Теперь — боевой пропуск!',
    text: 'Нажми «Профиль» внизу экрана.',
    arriveScreen: 'profile',
  },
  [PASS_OPEN]: {
    kind: 'click',
    id: PASS_OPEN,
    screen: 'profile',
    target: '[data-tut="profile-hero"]',
    rings: ['[data-tut="profile-hero"]'],
    title: 'Пасс живёт здесь',
    text: 'Нажми на свою карточку с аватаркой, уровнем и балансом — откроется боевой пропуск.',
    arriveScreen: 'pass',
  },
  [PASS_PREMIUM]: {
    kind: 'click',
    id: PASS_PREMIUM,
    screen: 'pass',
    target: '[data-tut="pass-premium-tile"]',
    rings: ['[data-tut="pass-premium-tile"]'],
    title: 'Платный пропуск',
    text: '1000⭐ открывают премиум-награды на всех уровнях. Купить можно здесь или в магазине.',
    cta: 'ДАЛЬШЕ',
  },
  [PASS_FREE]: {
    kind: 'click',
    id: PASS_FREE,
    screen: 'pass',
    target: '[data-tut="pass-free-tile"]',
    rings: ['[data-tut="pass-free-tile"]'],
    title: 'Бесплатные награды',
    text: 'Нижний ряд — награды для всех. Когда награда доступна, внизу плитки появится кнопка «Собрать».',
    cta: 'ДАЛЬШЕ',
  },
  [PASS_LOCK]: {
    kind: 'click',
    id: PASS_LOCK,
    screen: 'pass',
    target: '[data-tut="pass-locked-tile"]',
    rings: ['[data-tut="pass-locked-tile"]'],
    title: 'Замок = уровень впереди',
    text: 'Уровни с замком ещё не открыты. Качай опыт — и они откроются. Листай ленту вправо!',
    cta: 'ДАЛЬШЕ',
  },
  [PASS_QUESTS_DAILY]: {
    kind: 'click',
    id: PASS_QUESTS_DAILY,
    screen: 'pass',
    target: '[data-tut="pass-quests-daily"]',
    rings: ['[data-tut="pass-quests-daily"]'],
    title: 'Ежедневные задания',
    text: 'Каждый день — список заданий. Выполнил — получил +300 XP автоматически.',
    cta: 'ДАЛЬШЕ',
  },
  [PASS_QUESTS_WEEKLY]: {
    kind: 'click',
    id: PASS_QUESTS_WEEKLY,
    screen: 'pass',
    target: '[data-tut="pass-quests-weekly"]',
    rings: ['[data-tut="pass-quests-weekly"]'],
    title: 'Недельные задания',
    text: 'Крупные задания на неделю: +1000 XP за каждое. Сброс в понедельник.',
    cta: 'ДАЛЬШЕ',
  },
  [PASS_XP]: {
    kind: 'click',
    id: PASS_XP,
    screen: 'pass',
    target: '[data-tut="pass-header"]',
    rings: ['[data-tut="pass-header"]'],
    title: '1000 XP = 1 уровень',
    text: 'Следи за прогрессом здесь. Выполняй задания, качай пасс и забирай награды!',
    cta: 'ДАЛЬШЕ',
  },
```
**Механика завершения click-шагов (факт по коду Tutorial.tsx):** click-шаг завершается ТОЛЬКО через
`waitFor` (дельта состояния), `arriveScreen` (игрок пришёл на экран) или спец-кейс SLOT_TILE. Шаги-«витрины»
пасса (PASS_PREMIUM..PASS_XP) не имеют ни того, ни другого — без изменений они бы никогда не завершились.
Добавляем новый механизм: опция `cta` в `ClickStepDef` рендерит кнопку «ДАЛЬШЕ» в coach-панели; клик
вызывает существующую `advance(Math.min(stepId + 1, FINISH))`. Подсветка цели остаётся активной (rAF-цикл
уже рисует rings для любого click-шага на своём экране). Клики по подсвеченным плиткам пасса во время
тура блокируются через `tutorialOpen`-guard в PassScreen (см. Task 8: `claim`/`buyPremium` начинаются с
`if (busy || tutorialOpen) return;`) — инвойс во время обучения не откроется.

Реализация:

1. В интерфейс `ClickStepDef` добавить поле:
```ts
  /** Show-a-tile step: the coach bar gets a «ДАЛЬШЕ» button — no game action required */
  cta?: string;
```
2. Шаги PASS_PREMIUM, PASS_FREE, PASS_LOCK, PASS_QUESTS_DAILY, PASS_QUESTS_WEEKLY, PASS_XP — в
   определениях выше уже содержат текст; добавь каждому поле `cta: 'ДАЛЬШЕ',` (без `waitFor`/`arriveScreen`).
3. Рендер кнопки в coach-панели — в click-ветке return (после `<p className="tutorial-bar-text">...</p>`,
   перед `<div className="tutorial-dbg" ...>`):
```tsx
      {clickDef.cta && !ready && (
        <button className="btn btn-primary tutorial-cta" onClick={() => advance(Math.min(stepId + 1, FINISH))}>
          {clickDef.cta}
        </button>
      )}
```
4. Возврат заблудшего игрока на экран пасса — в frame-loop (блок `if (screen !== cur.screen)`,
   строки ~380-390) после ветки `else if (cur.screen === 'upgrades') navigate.toUpgrades();` добавить:
```ts
        else if (cur.screen === 'pass') navigate.toPass();
```
5. CSS (styles.css, в конец блока battle pass): `.tutorial-cta { margin-top: 8px; width: 100%; }`

- [ ] **Step 3: FINISH обновить**

```ts
  [FINISH]: {
    kind: 'center',
    id: FINISH,
    title: 'Ты готов!',
    text: 'Ты научился крутить номера, ставить их в слоты и прокачивать генератор. Выполняй задания, качай боевой пропуск и получай ещё больше наград!',
    cta: 'ИГРАТЬ',
    confetti: true,
  },
```

- [ ] **Step 4: Сервер — clamp и done**

`apps/server/src/api.ts`:
1. `POST /api/tutorial/step`: `Math.min(10, ...)` → `Math.min(18, ...)`.
2. `POST /api/tutorial/done`: `tutorial_step = 10` → `tutorial_step = 18`.

- [ ] **Step 5: Typecheck + Commit**

Run: `npm run typecheck`
Expected: PASS
```bash
git add apps/mini-app/src/components/Tutorial.tsx apps/server/src/api.ts
git commit -m "tutorial: guided tour to the pass (profile tab → hero card → screen walkthrough)"
```

---

### Task 11: Админка — редактор пасса + скидки

**Files:**
- Create: `apps/mini-app/src/screens/admin/AdminPassSection.tsx`
- Create: `apps/mini-app/src/screens/admin/AdminDiscountsSection.tsx`
- Modify: `apps/mini-app/src/screens/admin/AdminScreen.tsx`
- Modify: `apps/mini-app/src/styles.css` (блок админ-стилей в конец — из Task 8 Step 4 частично; здесь дополнение)

**Interfaces:**
- Consumes: Task 7 admin api; Task 8 `PassStrip` (onEditTile, showLocks); shared `AdminPassState`, `AdminPassFull`, `AdminDiscountInfo`, `DISCOUNT_TARGET_OPTIONS`, `SHOP_ITEMS`, `rewardIcon`, `rewardLabel`.
- Produces: секции `pass-edit` и `discounts` в админке.

- [ ] **Step 1: AdminScreen.tsx — реестр**

1. `AdminSection` добавить `'pass-edit' | 'discounts'`.
2. В `MAIN_SECTIONS` добавить (после broadcast, до support):
```ts
  { id: 'pass-edit', title: 'Боевой пропуск', sub: 'Награды уровней, запуск пасса', icon: (s) => <IconTicket size={s} />, color: 'gold' },
  { id: 'discounts', title: 'Скидки', sub: 'Скидки на товары магазина и пасс', icon: (s) => <IconTag size={s} />, color: 'green' },
```
Иконка: если `IconTicket` нет в components/Icons — использовать существующую (например `IconGift` или `IconTrophy`); проверить экспорты.
3. В switch добавить:
```tsx
      case 'pass-edit':
        return <AdminPassSection />;
      case 'discounts':
        return <AdminDiscountsSection />;
```
4. Импорты компонентов.

- [ ] **Step 2: AdminPassSection.tsx**

```tsx
import { useEffect, useState } from 'react';
import { SHOP_ITEMS, type AdminPassFull, type AdminPassState, type PassRewardKind, type PassTrack } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';
import { AdminConfirmModal } from './AdminConfirmModal';

/** Reward editor for one tile: none / money / any shop item */
function RewardEditor(props: {
  passId: number;
  level: number;
  track: PassTrack;
  current: { kind: PassRewardKind; value: string } | null;
  onClose(): void;
  onSaved(s: AdminPassState): void;
}) {
  const { setError } = useStore();
  const [kind, setKind] = useState<PassRewardKind | null>(props.current?.kind ?? null);
  const [money, setMoney] = useState(props.current?.kind === 'money' ? props.current.value : '10000');
  const [itemId, setItemId] = useState(props.current?.kind === 'item' ? props.current.value : 'luck_x2');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const value = kind === null ? null : kind === 'money' ? String(Math.round(Number(money))) : itemId;
      const s = await api.adminSetPassReward(props.passId, props.level, props.track, kind, value);
      haptic('success');
      props.onSaved(s);
      props.onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="screen-title">
          УРОВЕНЬ {props.level} · {props.track === 'free' ? 'БЕСПЛАТНЫЙ' : 'ПЛАТНЫЙ'}
        </div>
        <div className="pass-edit-meta">
          <label>
            Тип награды
            <select value={kind ?? ''} onChange={(e) => setKind(e.target.value === '' ? null : (e.target.value as PassRewardKind))}>
              <option value="">— пусто —</option>
              <option value="money">Деньги ₽</option>
              <option value="item">Предмет магазина</option>
            </select>
          </label>
          {kind === 'money' && (
            <label>
              Сумма ₽
              <input type="number" min="1" value={money} onChange={(e) => setMoney(e.target.value)} />
            </label>
          )}
          {kind === 'item' && (
            <label>
              Предмет
              <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
                {Object.values(SHOP_ITEMS).map((i) => (
                  <option value={i.id} key={i.id}>
                    {i.icon} {i.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
          СОХРАНИТЬ
        </button>
      </div>
    </div>
  );
}

function PassStripEditor(props: { pass: AdminPassFull; onSaved(s: AdminPassState): void }) {
  const [edit, setEdit] = useState<{ level: number; track: PassTrack } | null>(null);
  const tile = edit ? props.pass.levels.find((l) => l.level === edit.level) : null;
  const current = tile ? (edit!.track === 'free' ? tile.free : tile.premium) : null;
  return (
    <>
      <PassStripAdmin pass={props.pass} onEditTile={(level, track) => setEdit({ level, track })} />
      {edit && (
        <RewardEditor
          passId={props.pass.id}
          level={edit.level}
          track={edit.track}
          current={current}
          onClose={() => setEdit(null)}
          onSaved={props.onSaved}
        />
      )}
    </>
  );
}

/** Admin wrapper over PassStrip: all tiles unlocked, tap opens the editor */
function PassStripAdmin(props: { pass: AdminPassFull; onEditTile(level: number, track: PassTrack): void }) {
  // импорт PassStrip сверху файла: import { PassStrip } from '../PassStrip';
  return (
    <PassStrip
      levels={props.pass.levels}
      claimed={new Set<string>()}
      currentLevel={100}
      premium
      premiumPrice={props.pass.premiumPriceStars}
      premiumOriginal={props.pass.premiumPriceStars}
      showLocks={false}
      onEditTile={props.onEditTile}
    />
  );
}

export function AdminPassSection() {
  const { refresh, setError } = useStore();
  const [state, setState] = useState<AdminPassState | null>(null);
  const [name, setName] = useState('Боевой пропуск');
  const [endsInDays, setEndsInDays] = useState(30);
  const [premiumPrice, setPremiumPrice] = useState(1000);
  const [confirmLaunch, setConfirmLaunch] = useState(false);
  const [busy, setBusy] = useState(false);

  const apply = (s: AdminPassState) => setState(s);

  useEffect(() => {
    api.adminPass().then(apply).catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveDraft = async () => {
    setBusy(true);
    try {
      const s = await api.adminSavePassDraft({ name, endsInDays, premiumPriceStars: premiumPrice });
      haptic('success');
      apply(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setBusy(false);
    }
  };

  const launch = async () => {
    setBusy(true);
    try {
      const s = await api.adminLaunchPass();
      haptic('success');
      apply(s);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка запуска');
    } finally {
      setBusy(false);
      setConfirmLaunch(false);
    }
  };

  if (!state) return <div className="empty-note">Загрузка…</div>;

  return (
    <div className="admin-section pass-admin">
      <div className="screen-title">БОЕВОЙ ПРОПУСК</div>

      {state.current && (
        <>
          <div className="card">
            <div className="shop-section-title">ТЕКУЩИЙ ПАСС · до {new Date(state.current.endsAt).toLocaleDateString('ru-RU')}</div>
            <div className="discount-meta">
              Купили премиум: {state.current.premiumBuyers} · Цена: {state.current.premiumPriceStars}⭐
            </div>
          </div>
          <PassStripEditor pass={state.current} onSaved={apply} />
        </>
      )}

      {state.draft ? (
        <>
          <div className="card">
            <div className="shop-section-title">ЧЕРНОВИК СЛЕДУЮЩЕГО ПАССА</div>
            <div className="pass-edit-meta">
              <label>
                Название
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Длительность (дней от запуска)
                <input type="number" min="1" value={endsInDays} onChange={(e) => setEndsInDays(Number(e.target.value))} />
              </label>
              <label>
                Цена премиума ⭐
                <input type="number" min="1" value={premiumPrice} onChange={(e) => setPremiumPrice(Number(e.target.value))} />
              </label>
            </div>
            <button className="btn" disabled={busy} onClick={() => void saveDraft()}>
              СОХРАНИТЬ ЧЕРНОВИК
            </button>
          </div>
          <PassStripEditor pass={state.draft} onSaved={apply} />
          <button className="btn btn-primary" disabled={busy} onClick={() => setConfirmLaunch(true)}>
            ЗАПУСТИТЬ СЕЙЧАС
          </button>
        </>
      ) : (
        <div className="card">
          <div className="shop-section-title">НОВЫЙ ПАСС</div>
          <div className="pass-edit-meta">
            <label>
              Название
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Длительность (дней от запуска)
              <input type="number" min="1" value={endsInDays} onChange={(e) => setEndsInDays(Number(e.target.value))} />
            </label>
            <label>
              Цена премиума ⭐
              <input type="number" min="1" value={premiumPrice} onChange={(e) => setPremiumPrice(Number(e.target.value))} />
            </label>
          </div>
          <button className="btn" disabled={busy} onClick={() => void saveDraft()}>
            СОЗДАТЬ ЧЕРНОВИК
          </button>
        </div>
      )}

      {confirmLaunch && (
        <AdminConfirmModal
          title="ЗАПУСК ПАССА"
          confirmLabel="ЗАПУСТИТЬ"
          danger={false}
          busy={busy}
          onConfirm={() => void launch()}
          onCancel={() => setConfirmLaunch(false)}
          lines={[
            'XP, уровень и премиум у ВСЕХ игроков сбросятся.',
            'Незабранные награды старого пасса сгорят.',
            'Всем игрокам придёт объявление в Telegram.',
          ]}
        />
      )}
    </div>
  );
}
```
Примечание: импорт PassStrip — сверху файла: `import { PassStrip } from '../PassStrip';` (в коде PassStripAdmin стоит комментарий-напоминание — реализовать импорт реально). Modal-классы (`modal-backdrop`, `modal`) — взять существующие из проекта (есть у plate-detail/confirm модалок; если другие имена — использовать их).

- [ ] **Step 3: AdminDiscountsSection.tsx**

```tsx
import { useEffect, useState } from 'react';
import { DISCOUNT_TARGET_OPTIONS, rewardLabel, type AdminDiscountInfo, type DiscountTarget } from '@burnomer/shared';
```
⚠️ `rewardLabel` не подходит для скидок (это для пассовых наград) — НЕ импортировать. Нужные импорты: `DISCOUNT_TARGET_OPTIONS`, типы `AdminDiscountInfo` (экспортируется из серверного модуля, НЕ из shared!) — тип для клиента объявить локально:
```tsx
interface DiscountRow {
  id: number;
  target: string;
  percent: number;
  endsAt: number | null;
}
```
(использовать его вместо AdminDiscountInfo — shared его не содержит).

```tsx
import { useEffect, useState } from 'react';
import { DISCOUNT_TARGET_OPTIONS } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { haptic } from '../../telegram';

interface DiscountRow {
  id: number;
  target: string;
  percent: number;
  endsAt: number | null;
}

function labelOf(target: string): string {
  return DISCOUNT_TARGET_OPTIONS.find((o) => o.target === target)?.label ?? target;
}

export function AdminDiscountsSection() {
  const { setError } = useStore();
  const [rows, setRows] = useState<DiscountRow[]>([]);
  const [target, setTarget] = useState<string>(DISCOUNT_TARGET_OPTIONS[0]!.target);
  const [percent, setPercent] = useState(50);
  const [forever, setForever] = useState(true);
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    api.adminDiscounts().then((r) => setRows(r.discounts)).catch(() => {});
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async () => {
    setBusy(true);
    try {
      const endsAt = forever ? null : Date.now() + hours * 3_600_000;
      const r = await api.adminUpsertDiscount(target, percent, endsAt);
      haptic('success');
      setRows(r.discounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: number) => {
    try {
      const r = await api.adminDeleteDiscount(id);
      setRows(r.discounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка отмены');
    }
  };

  return (
    <div className="admin-section discounts-admin">
      <div className="screen-title">СКИДКИ</div>
      <div className="screen-sub">Одна скидка на товар: новая заменяет старую. Старая цена зачёркивается у игроков.</div>

      <div className="card">
        <div className="shop-section-title">НОВАЯ СКИДКА</div>
        <div className="pass-edit-meta">
          <label>
            Товар
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {DISCOUNT_TARGET_OPTIONS.map((o) => (
                <option value={o.target} key={o.target}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Скидка % (1..99)
            <input type="number" min="1" max="99" value={percent} onChange={(e) => setPercent(Number(e.target.value))} />
          </label>
          <label>
            <span>
              <input type="checkbox" checked={forever} onChange={(e) => setForever(e.target.checked)} /> Бессрочно (пока не отменю)
            </span>
          </label>
          {!forever && (
            <label>
              Длительность, часов
              <input type="number" min="1" value={hours} onChange={(e) => setHours(Number(e.target.value))} />
            </label>
          )}
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => void create()}>
          ПОСТАВИТЬ СКИДКУ
        </button>
      </div>

      <div className="shop-section-title">АКТИВНЫЕ</div>
      {rows.length === 0 && <div className="empty-note">Скидок нет</div>}
      {rows.map((d) => (
        <div className="discount-row" key={d.id}>
          <div>
            <div className="discount-target">{labelOf(d.target)}</div>
            <div className="discount-meta">
              −{d.percent}% · {d.endsAt === null ? 'бессрочно' : `ещё ${Math.max(0, Math.ceil((d.endsAt - now) / 3_600_000))} ч`}
            </div>
          </div>
          <button className="btn" onClick={() => void cancel(d.id)}>
            ОТМЕНИТЬ
          </button>
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: styles.css дополнение (если классы modal отсутствуют — использовать существующие)**

```css
/* ---------- Admin pass / discounts ---------- */
.pass-edit-meta { display: flex; flex-direction: column; gap: 8px; }
.pass-edit-meta label { font-size: 11px; color: #8b8fa3; display: flex; flex-direction: column; gap: 4px; }
.pass-edit-meta input, .pass-edit-meta select { background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1);
  border-radius: 10px; padding: 8px 10px; color: inherit; }
.discount-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px;
  border-radius: 14px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07); margin-bottom: 8px; }
.discount-target { font-size: 12.5px; }
.discount-meta { font-size: 11px; color: #8b8fa3; }
```

- [ ] **Step 5: Typecheck + Commit**

Run: `npm run typecheck -w @burnomer/mini-app`
Expected: PASS
```bash
git add apps/mini-app/src/screens/admin/AdminPassSection.tsx apps/mini-app/src/screens/admin/AdminDiscountsSection.tsx apps/mini-app/src/screens/admin/AdminScreen.tsx apps/mini-app/src/styles.css
git commit -m "admin: pass draft editor with per-tile rewards + launch; discounts manager"
```

---

### Task 12: Финальная проверка

**Files:** без изменений кода (только проверки и фиксы по результату)

- [ ] **Step 1: Полный typecheck**

Run: `npm run typecheck`
Expected: PASS для всех трёх воркспейсов.

- [ ] **Step 2: Все тесты**

Run: `npm test`
Expected: PASS (shared + server, включая новые pass/quests/discounts тесты).

- [ ] **Step 3: Сборка**

Run: `npm run build`
Expected: PASS.

- [ ] **Step 4: Ручная проверка в dev (DEV_MODE=1)**

Запуск: `npm run dev:server` и `npm run dev:mini-app` (в dev bot-платежи недоступны — премиум через dev-режим).
Чек-лист:
1. Создать черновик пасса в админке (Админка → Боевой пропуск), проставить награды на уровни 1-3 (деньги/предметы), «Запустить сейчас» → рассылка ушла, у игрока XP сброшен.
2. Профиль: гуишка открывает пасс; статистика под гуишкой; XP-бар в шапке профиля.
3. Выполнить дейлик (например «Зайди в игру» уже выполнен при входе) → тост «+300 XP», XP/лвл растёт, плитка «Собрать» → деньги/предмент приходят.
4. Премиум: dev-кнопка/дев-покупка → премиум-плитки стали собираться (ретроактивно).
5. Скидка: админка → Скидки → −50% на luck_x2 и на пасс → в магазине старая цена зачёркнута, новая показана; покупка в dev-режиме проходит; отмена скидки возвращает цену.
6. Обучение: Начать заново (Профиль → Обучение) → дойти до шагов 10-17: подсветка «Профиль» → гуишки → тура по пассу с «Далее» → финиш.
7. Розыгрыш: убедиться, что секции пасса в розыгрыше нет и хуки не трекаются.

- [ ] **Step 5: Финальный коммит (если были фиксы)**

```bash
git add -A
git commit -m "pass: final fixes from manual verification"
```
