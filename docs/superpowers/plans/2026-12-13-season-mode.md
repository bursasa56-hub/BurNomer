# Сезонный режим BurNomer — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Отдельный сезонный режим игры (ручной запуск владельцем, всё с нуля, топ-3 по балансу, NFT-призы из склада бота, автовыдача + рассылки, админка сезона, анти-кликер).

**Architecture:** Игровая логика `game.ts` параметризуется `GameStore` (имена таблиц + scope для season_* таблиц), сезонное состояние живёт в параллельных таблицах `season_*`. Новый серверный модуль `season.ts` — жизненный цикл, лидерборд, подарки, анти-чит. Мини-апп: режим — клиентское состояние; слой API подставляет префикс `/api/season`.

**Tech Stack:** TypeScript, Fastify, grammY, better-sqlite3, React + Vite, node:test.

**Spec:** `docs/superpowers/specs/2026-12-13-season-mode-design.md`

## Global Constraints

- Сервер авторитетен: результаты прокруток, кулдаун, балансы считает только сервер.
- `SEASON_START_BALANCE = 75_000` (₽, integer), цена крутки `SPIN_COST` как в основном режиме.
- Донат сезона: `Math.ceil(priceStars * 1.5)`, исключения по базовой цене: `guarantee_epic`, `guarantee_mythic`, `luck_x10`.
- Призы опциональны: склад может быть пуст, тиры могут быть не назначены.
- Во всех сообщениях сезона (анонс старта, баннер генератора, напоминание за 24 ч, финальное) — жирное предупреждение: `⛔ <b>Автокликеры запрещены — аккаунт будет обнулён.</b>`
- Никаких новых npm-зависимостей. Даты/времена — epoch ms.
- Команды: `npm run typecheck` (shared+server+mini-app), `npm run test` (shared, node:test), `npm run build` (shared+mini-app). Коммит после каждой задачи.

---

### Task 1: Shared — модуль season (цены доната, тай-брейк) + типы

**Files:**
- Create: `packages/shared/src/season.ts`
- Create: `packages/shared/src/season.test.ts`
- Modify: `packages/shared/src/types.ts` (добавить типы в конец)
- Modify: `packages/shared/src/index.ts` (добавить export)

**Interfaces (Produces):**
- `seasonPriceStars(item: ShopItem): number`
- `seasonTopCompare(a: SeasonTopRow, b: SeasonTopRow): number`
- Типы: `SeasonTier`, `SeasonPrizeInfo`, `SeasonInfo`, `SeasonGameState`, `SeasonPublicInfo`, `SeasonLeaderboardEntry`, `SeasonGiftInfo`, `SeasonGiftStatus`, `SeasonAdminState`, `SeasonWinnerRow`, `SeasonHistoryEntry`, `SeasonSuspiciousAccount`, `SeasonGiftAddInput`

- [ ] **Step 1: Создать `packages/shared/src/season.ts`**

```ts
import type { ShopItem, ShopItemId } from './shop';

/** Season shop items that keep their base price (owner's decision):
 *  guaranteed epics/mythics and the ×10 luck potion */
const SEASON_BASE_PRICE_ITEMS: ReadonlySet<ShopItemId> = new Set([
  'guarantee_epic',
  'guarantee_mythic',
  'luck_x10',
]);

/** Season shop price: ×1.5 rounded up for everything except the exceptions */
export function seasonPriceStars(item: ShopItem): number {
  return SEASON_BASE_PRICE_ITEMS.has(item.id) ? item.priceStars : Math.ceil(item.priceStars * 1.5);
}

export interface SeasonTopRow {
  balance: number;
  balanceUpdatedAt: number;
  userId: number;
}

/** Season top ordering: more money wins; ties → who reached the balance
 *  earlier; then by id for full determinism */
export function seasonTopCompare(a: SeasonTopRow, b: SeasonTopRow): number {
  if (a.balance !== b.balance) return b.balance - a.balance;
  if (a.balanceUpdatedAt !== b.balanceUpdatedAt) return a.balanceUpdatedAt - b.balanceUpdatedAt;
  return a.userId - b.userId;
}
```

- [ ] **Step 2: Добавить типы в конец `packages/shared/src/types.ts`**

```ts
// ---------- Season mode ----------

export type SeasonTier = 1 | 2 | 3;

export interface SeasonPrizeInfo {
  tier: SeasonTier;
  giftName: string | null;
  giftDetails: string | null;
}

export interface SeasonInfo {
  id: number;
  name: string;
  status: 'active' | 'finished';
  endsAt: number;
  finishedAt: number | null;
  /** Exactly 3 entries, tiers 1..3, in order */
  prizes: SeasonPrizeInfo[];
}

export interface SeasonGameState extends GameState {
  season: SeasonInfo;
}

export interface SeasonPublicInfo {
  season: SeasonInfo | null;
}

export interface SeasonLeaderboardEntry {
  rank: number;
  userId: number;
  username: string;
  balance: number;
  prizeGiftName: string | null;
}

export type SeasonGiftStatus = 'in_warehouse' | 'assigned' | 'sent' | 'failed';

export interface SeasonGiftInfo {
  id: number;
  giftId: string;
  name: string;
  details: string | null;
  status: SeasonGiftStatus;
  tier: SeasonTier | null;
  seasonId: number | null;
  sentToUsername: string | null;
  sentAt: number | null;
  failReason: string | null;
}

export interface SeasonAdminState {
  season: {
    id: number;
    name: string;
    status: 'active' | 'finished';
    durationDays: number;
    startsAt: number;
    endsAt: number;
    finishedAt: number | null;
  } | null;
  participants: number;
  gifts: SeasonGiftInfo[];
  /** season_gifts.id per tier, null = no prize */
  prizes: [number | null, number | null, number | null];
}

export interface SeasonWinnerRow {
  place: number;
  userId: number;
  username: string;
  balance: number;
  giftName: string | null;
  giftSentAt: number | null;
}

export interface SeasonHistoryEntry {
  id: number;
  name: string;
  status: 'active' | 'finished';
  endsAt: number;
  finishedAt: number | null;
  top: SeasonWinnerRow[];
}

export interface SeasonSuspiciousAccount {
  flagId: number;
  userId: number;
  username: string | null;
  reason: string;
  spins: number;
  flaggedAt: number;
}

export interface SeasonGiftAddInput {
  giftId: string;
  name: string;
  details?: string;
}
```

- [ ] **Step 3: В `packages/shared/src/index.ts` добавить строку после остальных**

```ts
export * from './season';
```

- [ ] **Step 4: Создать `packages/shared/src/season.test.ts`**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOP_ITEMS } from './shop.js';
import { seasonPriceStars, seasonTopCompare } from './season.js';

test('season shop price: regular items cost ×1.5 rounded up', () => {
  for (const id of ['luck_x2', 'luck_x5', 'speed_5', 'speed_10', 'speed_15', 'money_5', 'money_10', 'money_15'] as const) {
    const item = SHOP_ITEMS[id];
    assert.equal(seasonPriceStars(item), Math.ceil(item.priceStars * 1.5), id);
  }
});

test('season shop price: guarantees and luck_x10 keep base price', () => {
  assert.equal(seasonPriceStars(SHOP_ITEMS.guarantee_epic), SHOP_ITEMS.guarantee_epic.priceStars);
  assert.equal(seasonPriceStars(SHOP_ITEMS.guarantee_mythic), SHOP_ITEMS.guarantee_mythic.priceStars);
  assert.equal(seasonPriceStars(SHOP_ITEMS.luck_x10), SHOP_ITEMS.luck_x10.priceStars);
});

test('season top: more balance wins', () => {
  const a = { balance: 100, balanceUpdatedAt: 5, userId: 1 };
  const b = { balance: 200, balanceUpdatedAt: 9, userId: 2 };
  assert.equal(seasonTopCompare(a, b), 100);
});

test('season top: tie → who reached the balance earlier', () => {
  const a = { balance: 100, balanceUpdatedAt: 3, userId: 7 };
  const b = { balance: 100, balanceUpdatedAt: 5, userId: 1 };
  assert.equal(seasonTopCompare(a, b), -2);
});

test('season top: full tie → smaller userId first', () => {
  const a = { balance: 100, balanceUpdatedAt: 5, userId: 9 };
  const b = { balance: 100, balanceUpdatedAt: 5, userId: 2 };
  assert.equal(seasonTopCompare(a, b), 7);
});
```

- [ ] **Step 5: Прогнать тесты**

Run: `npm run test`
Expected: PASS (все новые тесты зелёные, старые не сломаны)

- [ ] **Step 6: Коммит**

```bash
git add packages/shared
git commit -m "Season mode: shared types, season shop pricing, top tie-break"
```

---

### Task 2: БД — таблицы сезона

**Files:**
- Modify: `apps/server/src/db/index.ts`

**Interfaces (Produces):**
- Таблицы: `seasons`, `season_users`, `season_plates`, `season_spins`, `season_upgrades`, `season_items`, `season_buffs`, `season_gifts`, `season_winners`, `season_flags`
- Типы: `SeasonRow`, `SeasonUserRow`, `SeasonGiftRow`, `SeasonWinnerDBRow`, `SeasonFlagRow`

- [ ] **Step 1: Добавить в SQL-блок `db.exec(...)` в `db/index.ts` перед `CREATE INDEX ...`**

```sql
CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  duration_days INTEGER NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  finished_at INTEGER,
  reminder_sent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS season_users (
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL DEFAULT 75000,
  total_sold INTEGER NOT NULL DEFAULT 0,
  last_collect_at INTEGER NOT NULL,
  last_spin_at INTEGER,
  balance_updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (season_id, user_id)
);

CREATE TABLE IF NOT EXISTS season_plates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chars TEXT NOT NULL,
  region TEXT NOT NULL,
  rarity TEXT NOT NULL,
  quality REAL NOT NULL,
  price INTEGER NOT NULL,
  equipped INTEGER NOT NULL DEFAULT 0,
  equipped_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS season_spins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chars TEXT NOT NULL,
  region TEXT NOT NULL,
  rarity TEXT NOT NULL,
  price INTEGER NOT NULL,
  spent INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS season_upgrades (
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  PRIMARY KEY (season_id, user_id, node_id)
);

CREATE TABLE IF NOT EXISTS season_items (
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (season_id, user_id, item_id)
);

CREATE TABLE IF NOT EXISTS season_buffs (
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  item_id TEXT NOT NULL,
  value REAL NOT NULL,
  expires_at INTEGER,
  started_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (season_id, user_id, category)
);

CREATE TABLE IF NOT EXISTS season_gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gift_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'in_warehouse',
  tier INTEGER,
  season_id INTEGER,
  sent_to_user_id INTEGER,
  sent_at INTEGER,
  fail_reason TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS season_winners (
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  place INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  tg_id INTEGER NOT NULL,
  username TEXT,
  balance INTEGER NOT NULL,
  balance_updated_at INTEGER NOT NULL,
  gift_id TEXT,
  gift_sent_at INTEGER,
  PRIMARY KEY (season_id, place)
);

CREATE TABLE IF NOT EXISTS season_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  spins INTEGER NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_season_plates_user ON season_plates(season_id, user_id);
CREATE INDEX IF NOT EXISTS idx_season_spins_user ON season_spins(season_id, user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_season_gifts_status ON season_gifts(status);
```

- [ ] **Step 2: Добавить интерфейсы строк в конец `db/index.ts`**

```ts
export interface SeasonRow {
  id: number;
  name: string;
  status: 'active' | 'finished';
  duration_days: number;
  starts_at: number;
  ends_at: number;
  finished_at: number | null;
  reminder_sent: number;
  created_at: number;
}

/** Structurally compatible with UserRow (same core fields) + season extras.
 *  `id` = users.id; daily_* fields are placeholders (no dailies in season) */
export interface SeasonUserRow extends UserRow {
  balance_updated_at: number;
}

export interface SeasonGiftRow {
  id: number;
  gift_id: string;
  name: string;
  details: string | null;
  status: SeasonGiftRowStatus;
  tier: number | null;
  season_id: number | null;
  sent_to_user_id: number | null;
  sent_at: number | null;
  fail_reason: string | null;
  created_at: number;
}

type SeasonGiftRowStatus = 'in_warehouse' | 'assigned' | 'sent' | 'failed';

export interface SeasonWinnerDBRow {
  season_id: number;
  place: number;
  user_id: number;
  tg_id: number;
  username: string | null;
  balance: number;
  balance_updated_at: number;
  gift_id: string | null;
  gift_sent_at: number | null;
}

export interface SeasonFlagRow {
  id: number;
  season_id: number;
  user_id: number;
  reason: string;
  spins: number;
  resolved: number;
  created_at: number;
}
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck -w @burnomer/server`
Expected: PASS

- [ ] **Step 4: Коммит**

```bash
git add apps/server/src/db/index.ts
git commit -m "Season mode: season_* tables and row types"
```

---

### Task 3: game.ts — параметр GameStore (основной режим без изменений поведения)

**Files:**
- Modify: `apps/server/src/game.ts`

**Interfaces (Consumes):** типы из Task 2.
**Interfaces (Produces):**
- `interface GameStore { t: {...}; scope: string; scopeParams: unknown[]; market: boolean; updateUser(...); insertPlate(...); insertSpin(...); insertUpgrade(...); insertItem(...); upsertBuff(...); deleteBuff(...); markHistorySold(...) }`
- `const MAIN_STORE: GameStore`
- Все игровые функции получают последний параметр `store: GameStore = MAIN_STORE`.

- [ ] **Step 1: Добавить интерфейс и MAIN_STORE (после импортов, перед `rngNext`)**

```ts
/** Which tables game functions operate on. Main mode uses the live tables;
 *  season mode passes a store bound to the season_* tables (Task 4) */
export interface GameStore {
  /** table names for child tables */
  t: { plate: string; spin: string; upgrade: string; item: string; buff: string };
  /** extra WHERE fragment appended after `user_id = ?` + its params */
  scope: string;
  scopeParams: unknown[];
  /** market features exist only in the main mode */
  market: boolean;
  /** user-state balance mutation (users / season_users) */
  updateUser(
    userId: number,
    patch: {
      balance?: number;
      balanceDelta?: number;
      totalSoldDelta?: number;
      lastSpinAt?: number | null;
      lastCollectAt?: number;
    },
  ): void;
  insertPlate(
    userId: number,
    plate: { chars: string; region: string; rarity: string; quality: number; price: number },
    equipped: 0 | 1,
    equippedAt: number | null,
    now: number,
  ): number; // returns lastInsertRowid
  insertSpin(
    userId: number,
    row: { chars: string; region: string; rarity: string; price: number; spent: number; outcome: string },
    now: number,
  ): void;
  insertUpgrade(userId: number, nodeId: string): void;
  insertItem(userId: number, itemId: string, qty: number): void;
  upsertBuff(
    userId: number,
    row: { category: string; itemId: string; value: number; expiresAt: number | null; startedAt: number },
  ): void;
  deleteBuff(userId: number, category: string): void;
  markHistorySold(
    userId: number,
    plate: { chars: string; region: string; price: number },
  ): void;
}

export const MAIN_STORE: GameStore = {
  t: { plate: 'plates', spin: 'spins', upgrade: 'upgrades', item: 'items', buff: 'buffs' },
  scope: '',
  scopeParams: [],
  market: true,
  updateUser(userId, p) {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (p.balance !== undefined) { sets.push('balance = ?'); vals.push(p.balance); }
    if (p.balanceDelta !== undefined) { sets.push('balance = balance + ?'); vals.push(p.balanceDelta); }
    if (p.totalSoldDelta !== undefined) { sets.push('total_sold = total_sold + ?'); vals.push(p.totalSoldDelta); }
    if (p.lastSpinAt !== undefined) { sets.push('last_spin_at = ?'); vals.push(p.lastSpinAt); }
    if (p.lastCollectAt !== undefined) { sets.push('last_collect_at = ?'); vals.push(p.lastCollectAt); }
    if (sets.length === 0) return;
    db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals, userId);
  },
  insertPlate(userId, plate, equipped, equippedAt, now) {
    const info = db
      .prepare(
        'INSERT INTO plates (user_id, chars, region, rarity, quality, price, equipped, equipped_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(userId, plate.chars, plate.region, plate.rarity, plate.quality, plate.price, equipped, equippedAt, now);
    return Number(info.lastInsertRowid);
  },
  insertSpin(userId, row, now) {
    db.prepare(
      'INSERT INTO spins (user_id, chars, region, rarity, price, spent, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(userId, row.chars, row.region, row.rarity, row.price, row.spent, row.outcome, now);
  },
  insertUpgrade(userId, nodeId) {
    db.prepare('INSERT INTO upgrades (user_id, node_id) VALUES (?, ?)').run(userId, nodeId);
  },
  insertItem(userId, itemId, qty) {
    db.prepare(
      `INSERT INTO items (user_id, item_id, qty) VALUES (?, ?, ?)
       ON CONFLICT(user_id, item_id) DO UPDATE SET qty = qty + excluded.qty`,
    ).run(userId, itemId, qty);
  },
  upsertBuff(userId, row) {
    db.prepare(
      `INSERT INTO buffs (user_id, category, item_id, value, expires_at, started_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, category) DO UPDATE SET
         item_id = excluded.item_id, value = excluded.value, expires_at = excluded.expires_at, started_at = excluded.started_at`,
    ).run(userId, row.category, row.itemId, row.value, row.expiresAt, row.startedAt);
  },
  deleteBuff(userId, category) {
    db.prepare('DELETE FROM buffs WHERE user_id = ? AND category = ?').run(userId, category);
  },
  markHistorySold(userId, plate) {
    db.prepare(
      `UPDATE spins SET outcome = 'sold_later'
       WHERE id = (
         SELECT id FROM spins
         WHERE user_id = ? AND chars = ? AND region = ? AND price = ? AND outcome = 'kept'
         ORDER BY id DESC LIMIT 1
       )`,
    ).run(userId, plate.chars, plate.region, plate.price);
  },
};
```

- [ ] **Step 2: Произвести правки функций (точные замены)**

Для каждой функции — новая сигнатура и заменённые строки (везде `s = store`):

1. `computePendingIncome(user: UserRow, store: GameStore = MAIN_STORE)`:
   - buffs query → `` SELECT ... FROM ${store.t.buff} WHERE user_id = ?${store.scope} `` с `.all(user.id, ...store.scopeParams)`
   - equipped query → `` SELECT price, equipped_at FROM ${store.t.plate} WHERE user_id = ?${store.scope} AND equipped = 1 `` с `.all(user.id, ...store.scopeParams)`

2. `getOwnedItems(userId: number, store: GameStore = MAIN_STORE)`:
   `` SELECT item_id, qty FROM ${store.t.item} WHERE user_id = ?${store.scope} AND qty > 0 `` → `.all(userId, ...store.scopeParams)`

3. `getActiveBuffs(userId: number, store: GameStore = MAIN_STORE)`:
   `` SELECT category, item_id, value, expires_at, started_at FROM ${store.t.buff} WHERE user_id = ?${store.scope} `` → `.all(userId, ...store.scopeParams)`

4. `grantItem(userId, itemId, qty = 1, store: GameStore = MAIN_STORE)` — тело: `store.insertItem(userId, itemId, qty)`. Проверку `SHOP_ITEMS[itemId]` оставить.

5. `activateItem(user, itemId, store = MAIN_STORE)`:
   - tx-тело заменить:
   ```ts
   const tx = db.transaction(() => {
     db.prepare(`UPDATE ${store.t.item} SET qty = qty - 1 WHERE user_id = ?${store.scope} AND item_id = ?`).run(user.id, ...store.scopeParams, itemId);
     db.prepare(`DELETE FROM ${store.t.item} WHERE user_id = ?${store.scope} AND item_id = ? AND qty <= 0`).run(user.id, ...store.scopeParams, itemId);
     store.upsertBuff(user.id, { category: item.category, itemId, value: item.value, expiresAt, startedAt: now });
   });
   ```
   - возвращаемые `getOwnedItems/getActiveBuffs` → с `store`.

6. `getState(user, store = MAIN_STORE)`:
   - inventory запрос:
   ```ts
   const marketExclude = store.market
     ? `AND id NOT IN (SELECT plate_id FROM market_listings WHERE status = 'active')`
     : '';
   const inventory = db
     .prepare(
       `SELECT * FROM ${store.t.plate} WHERE user_id = ?${store.scope} AND equipped = 0 ${marketExclude} ORDER BY created_at DESC`,
     )
     .all(user.id, ...store.scopeParams) as PlateRow[];
   const equipped = db
     .prepare(`SELECT * FROM ${store.t.plate} WHERE user_id = ?${store.scope} AND equipped = 1 ORDER BY created_at DESC`)
     .all(user.id, ...store.scopeParams) as PlateRow[];
   ```
   - `getUpgrades(user.id, store)`, `getActiveBuffs(user.id, store)`, `getSpinsCount(user.id, store)`, `computePendingIncome(user, store)`.

7. `spin(user, count, store = MAIN_STORE)`:
   - guarantee burn в tx: `store.deleteBuff(user.id, 'guarantee')` (вместо DELETE FROM buffs)
   - combo check:
   ```ts
   const comboTaken = db.prepare(`SELECT 1 FROM ${store.t.plate} WHERE chars = ? AND region = ?${store.scope} LIMIT 1`);
   ```
   вызовы `comboTaken.get(plate.chars, plate.region, ...store.scopeParams)`
   - вставки внутри `doSpin`:
   ```ts
   const info = store.insertPlate(user.id, plate, 0, null, now);
   spins.push({ plate, plateId: info });
   store.insertSpin(user.id, { chars: plate.chars, region: plate.region, rarity: plate.rarity, price: plate.price, spent: freeGuaranteed ? 0 : SPIN_COST, outcome: 'kept' }, now);
   ```
   - финальный `UPDATE users SET balance...` → `store.updateUser(user.id, { balance, lastSpinAt: now })`

8. `sellPlate(user, plateId, store = MAIN_STORE)`:
   - `if (store.market && isListed(plate.id)) return { ok: false, error: 'Номер выставлен на рынок — сначала снимите лот' };`
   - внутри sell-tx: DELETE → `` DELETE FROM ${store.t.plate} WHERE id = ? ``; `store.updateUser(user.id, { balanceDelta: sellPrice, totalSoldDelta: sellPrice })`; `store.markHistorySold(user.id, plate)`

9. `markHistorySold(userId, plate, store = MAIN_STORE)` — тело: `store.markHistorySold(userId, plate)`. Все внутренние вызовы `markHistorySold(user.id, plate)` → `markHistorySold(user.id, plate, store)`.

10. `sellBulk(user, ids, store = MAIN_STORE)`:
    - `const moneyMult = moneyMultiplier(getActiveBuffs(user.id, store), Date.now());`
    - find-запрос → `` SELECT * FROM ${store.t.plate} WHERE id = ? AND user_id = ?${store.scope} `` с `.get(id, user.id, ...store.scopeParams)`
    - isListed-фильтр → `if (store.market && isListed(plate.id)) continue;`
    - DELETE → `` DELETE FROM ${store.t.plate} WHERE id = ? ``
    - UPDATE users → `store.updateUser(user.id, { balanceDelta: total, totalSoldDelta: total })`
    - `markHistorySold(user.id, plate, store)`

11. `setEquip(user, plateId, equip, store = MAIN_STORE)`:
    - isListed → `if (store.market && isListed(plate.id)) ...`
    - slots-запрос → `` SELECT COUNT(*) AS c FROM ${store.t.plate} WHERE user_id = ?${store.scope} AND equipped = 1 `` с `.get(user.id, ...store.scopeParams)`
    - `const stats = computeStats(getUpgrades(user.id, store));`
    - UPDATE plates → `` UPDATE ${store.t.plate} SET equipped = ?, equipped_at = ? WHERE id = ? ``

12. `collect(user, store = MAIN_STORE)`:
    - `const pending = computePendingIncome(user, store);`
    - UPDATE → `store.updateUser(user.id, { balanceDelta: pending, lastCollectAt: now })`

13. `buyUpgrade(user, nodeId, store = MAIN_STORE)`:
    - `const purchased = getUpgrades(user.id, store);`
    - INSERT upgrades → `store.insertUpgrade(user.id, nodeId)`
    - UPDATE users → `store.updateUser(user.id, { balanceDelta: -node.cost })`

14. `getUpgrades(userId, store = MAIN_STORE)` → `` SELECT node_id FROM ${store.t.upgrade} WHERE user_id = ?${store.scope} `` c `.all(userId, ...store.scopeParams)`

15. `getSpinsCount(userId, store = MAIN_STORE)` → `` SELECT COUNT(*) AS c FROM ${store.t.spin} WHERE user_id = ?${store.scope} `` c `.get(userId, ...store.scopeParams)`

16. `getHistory(user, limit = 50, store = MAIN_STORE)` → `` SELECT * FROM ${store.t.spin} WHERE user_id = ?${store.scope} ORDER BY created_at DESC, id DESC LIMIT ? `` c `.all(user.id, ...store.scopeParams, limit)`

- [ ] **Step 3: Typecheck + тесты (основной режим не должен измениться)**

Run: `npm run typecheck && npm run test`
Expected: PASS

- [ ] **Step 4: Коммит**

```bash
git add apps/server/src/game.ts
git commit -m "Season mode: GameStore parameterization of game logic"
```

---

### Task 4: season.ts — сезонный store, состояние игрока, лидерборд

**Files:**
- Create: `apps/server/src/season.ts` (первая часть; lifecycle добавляется в Task 5)

**Interfaces (Produces):**
- `SEASON_START_BALANCE`, `SEASON_DURATION_OPTIONS`
- `getActiveSeason(): SeasonRow | null`
- `getSeasonInfo(row: SeasonRow): Promise<SeasonInfo>` — с призами
- `getSeasonUser(user: UserRow, season: SeasonRow): SeasonUserRow | null` (лениво создаёт)
- `seasonStore(seasonId: number): GameStore`
- `getSeasonState(user: UserRow): Promise<{ season: SeasonInfo | null; state: SeasonGameState | null }>`
- `seasonLeaderboard(seasonId: number): SeasonLeaderboardEntry[]`
- `seasonPublicInfo(): SeasonPublicInfo`
- `creditSeasonItem(userId: number, itemId: ShopItemId): 'season' | 'main'`

- [ ] **Step 1: Создать `apps/server/src/season.ts`**

```ts
/** Season mode: parallel economy with its own lifecycle, prizes and admin.
 *  Spec: docs/superpowers/specs/2026-12-13-season-mode-design.md */
import type { Bot } from 'grammy';
import {
  seasonTopCompare,
  type GameStoreFree, // placeholder — replaced below
} from '@burnomer/shared';
```

Файл пишем целиком (без placeholder-импорта):

```ts
/** Season mode: parallel economy with its own lifecycle, prizes and admin.
 *  Spec: docs/superpowers/specs/2026-12-13-season-mode-design.md */
import {
  seasonPriceStars,
  seasonTopCompare,
  type GameStore,
  type SeasonAdminState,
  type SeasonGiftAddInput,
  type SeasonGiftInfo,
  type SeasonGameState,
  type SeasonHistoryEntry,
  type SeasonInfo,
  type SeasonLeaderboardEntry,
  type SeasonPrizeInfo,
  type SeasonPublicInfo,
  type SeasonSuspiciousAccount,
  type SeasonTier,
  type SeasonWinnerRow,
  type ShopItem,
  type ShopItemId,
} from '@burnomer/shared';
import { db, type SeasonGiftRow, type SeasonRow, type SeasonUserRow, type UserRow } from './db/index.js';
import {
  activateItem,
  collect,
  getHistory,
  getState,
  getUpgrades,
  levelFromSpins,
  buyUpgrade,
  sellBulk,
  sellPlate,
  setEquip,
  spin,
  type GameStore as ServerGameStore,
} from './game.js';
```

Внимание: `GameStore` экспортируется из `game.ts`, а не из shared. Импорт из shared убрать — тип `GameStore` импортируется только из `./game.js`. Итоговый импорт:

```ts
import {
  seasonTopCompare,
  type SeasonAdminState,
  type SeasonGiftAddInput,
  type SeasonGiftInfo,
  type SeasonGameState,
  type SeasonHistoryEntry,
  type SeasonInfo,
  type SeasonLeaderboardEntry,
  type SeasonPrizeInfo,
  type SeasonPublicInfo,
  type SeasonTier,
  type SeasonWinnerRow,
  type ShopItemId,
} from '@burnomer/shared';
import { db, type SeasonGiftRow, type SeasonRow, type SeasonUserRow, type UserRow } from './db/index.js';
import {
  activateItem,
  buyUpgrade,
  collect,
  getHistory,
  getState,
  getUpgrades,
  getActiveBuffs,
  getOwnedItems,
  grantItem,
  sellBulk,
  sellPlate,
  setEquip,
  spin,
  type GameStore,
} from './game.js';

export const SEASON_START_BALANCE = 75_000;
export const SEASON_DURATION_OPTIONS = [3, 7, 14];

// ---------- season rows ----------

export function getActiveSeason(): SeasonRow | null {
  return (
    (db.prepare(`SELECT * FROM seasons WHERE status = 'active' ORDER BY id DESC LIMIT 1`).get() as
      | SeasonRow
      | undefined) ?? null
  );
}

export function getLatestSeason(): SeasonRow | null {
  return (
    (db.prepare('SELECT * FROM seasons ORDER BY id DESC LIMIT 1').get() as SeasonRow | undefined) ?? null
  );
}

function seasonPrizes(seasonId: number): SeasonPrizeInfo[] {
  const rows = db
    .prepare(`SELECT tier, name, details FROM season_gifts WHERE season_id = ? AND tier IS NOT NULL ORDER BY tier`)
    .all(seasonId) as Array<{ tier: number; name: string; details: string | null }>;
  return ([1, 2, 3] as SeasonTier[]).map((tier) => {
    const row = rows.find((r) => r.tier === tier);
    return { tier, giftName: row?.name ?? null, giftDetails: row?.details ?? null };
  });
}

export function seasonInfoOf(row: SeasonRow): SeasonInfo {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    endsAt: row.ends_at,
    finishedAt: row.finished_at,
    prizes: seasonPrizes(row.id),
  };
}

// ---------- season store ----------

/** Season store bound to one season: season_* tables, scope by season_id,
 *  no market. balance_updated_at refreshes on every balance change (tie-break) */
export function seasonStore(seasonId: number): GameStore {
  const scope = ' AND season_id = ?';
  const params = [seasonId];
  return {
    t: { plate: 'season_plates', spin: 'season_spins', upgrade: 'season_upgrades', item: 'season_items', buff: 'season_buffs' },
    scope,
    scopeParams: params,
    market: false,
    updateUser(userId, p) {
      const sets: string[] = [];
      const vals: unknown[] = [];
      if (p.balance !== undefined) { sets.push('balance = ?'); vals.push(p.balance); }
      if (p.balanceDelta !== undefined) { sets.push('balance = balance + ?'); vals.push(p.balanceDelta); }
      if (p.totalSoldDelta !== undefined) { sets.push('total_sold = total_sold + ?'); vals.push(p.totalSoldDelta); }
      if (p.lastSpinAt !== undefined) { sets.push('last_spin_at = ?'); vals.push(p.lastSpinAt); }
      if (p.lastCollectAt !== undefined) { sets.push('last_collect_at = ?'); vals.push(p.lastCollectAt); }
      if (sets.length === 0) return;
      if (p.balance !== undefined || p.balanceDelta !== undefined) {
        sets.push('balance_updated_at = ?');
        vals.push(Date.now());
      }
      db.prepare(`UPDATE season_users SET ${sets.join(', ')} WHERE user_id = ? AND season_id = ?`).run(...vals, userId, seasonId);
    },
    insertPlate(userId, plate, equipped, equippedAt, now) {
      const info = db
        .prepare(
          'INSERT INTO season_plates (season_id, user_id, chars, region, rarity, quality, price, equipped, equipped_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(seasonId, userId, plate.chars, plate.region, plate.rarity, plate.quality, plate.price, equipped, equippedAt, now);
      return Number(info.lastInsertRowid);
    },
    insertSpin(userId, row, now) {
      db.prepare(
        'INSERT INTO season_spins (season_id, user_id, chars, region, rarity, price, spent, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(seasonId, userId, row.chars, row.region, row.rarity, row.price, row.spent, row.outcome, now);
    },
    insertUpgrade(userId, nodeId) {
      db.prepare('INSERT INTO season_upgrades (season_id, user_id, node_id) VALUES (?, ?, ?)').run(seasonId, userId, nodeId);
    },
    insertItem(userId, itemId, qty) {
      db.prepare(
        `INSERT INTO season_items (season_id, user_id, item_id, qty) VALUES (?, ?, ?, ?)
         ON CONFLICT(season_id, user_id, item_id) DO UPDATE SET qty = qty + excluded.qty`,
      ).run(seasonId, userId, itemId, qty);
    },
    upsertBuff(userId, row) {
      db.prepare(
        `INSERT INTO season_buffs (season_id, user_id, category, item_id, value, expires_at, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(season_id, user_id, category) DO UPDATE SET
           item_id = excluded.item_id, value = excluded.value, expires_at = excluded.expires_at, started_at = excluded.started_at`,
      ).run(seasonId, userId, row.category, row.itemId, row.value, row.expiresAt, row.startedAt);
    },
    deleteBuff(userId, category) {
      db.prepare('DELETE FROM season_buffs WHERE season_id = ? AND user_id = ? AND category = ?').run(seasonId, userId, category);
    },
    markHistorySold(userId, plate) {
      db.prepare(
        `UPDATE season_spins SET outcome = 'sold_later'
         WHERE id = (
           SELECT id FROM season_spins
           WHERE season_id = ? AND user_id = ? AND chars = ? AND region = ? AND price = ? AND outcome = 'kept'
           ORDER BY id DESC LIMIT 1
         )`,
      ).run(seasonId, userId, plate.chars, plate.region, plate.price);
    },
  };
}

// ---------- season user ----------

export function getSeasonUser(user: UserRow, season: SeasonRow): SeasonUserRow | null {
  const existing = db
    .prepare(
      `SELECT su.user_id AS id, su.balance, su.total_sold, su.last_collect_at, su.last_spin_at,
              su.balance_updated_at, su.created_at, u.tg_id, u.username,
              0 AS daily_streak, NULL AS daily_last_claim
       FROM season_users su JOIN users u ON u.id = su.user_id
       WHERE su.season_id = ? AND su.user_id = ?`,
    )
    .get(season.id, user.id) as SeasonUserRow | undefined;
  if (existing) return existing;
  const now = Date.now();
  db.prepare(
    `INSERT OR IGNORE INTO season_users (season_id, user_id, balance, last_collect_at, balance_updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(season.id, user.id, SEASON_START_BALANCE, now, now, now);
  return db
    .prepare(
      `SELECT su.user_id AS id, su.balance, su.total_sold, su.last_collect_at, su.last_spin_at,
              su.balance_updated_at, su.created_at, u.tg_id, u.username,
              0 AS daily_streak, NULL AS daily_last_claim
       FROM season_users su JOIN users u ON u.id = su.user_id
       WHERE su.season_id = ? AND su.user_id = ?`,
    )
    .get(season.id, user.id) as SeasonUserRow | null;
}

// ---------- player-facing season state ----------

export function seasonLeaderboard(seasonId: number): SeasonLeaderboardEntry[] {
  const rows = db
    .prepare(
      `SELECT su.user_id AS id, u.username, su.balance, su.balance_updated_at
       FROM season_users su JOIN users u ON u.id = su.user_id
       WHERE su.season_id = ?`,
    )
    .all(seasonId) as Array<{ id: number; username: string | null; balance: number; balance_updated_at: number }>;
  const sorted = rows.sort(seasonTopCompare).slice(0, 20);
  const prizeName = (place: number): string | null => seasonPrizes(seasonId).find((p) => p.tier === place)?.giftName ?? null;
  return sorted.map((r, i) => ({
    rank: i + 1,
    userId: r.id,
    username: r.username ?? `Игрок ${r.id}`,
    balance: r.balance,
    prizeGiftName: i < 3 ? prizeName(i + 1) : null,
  }));
}

export function seasonPublicInfo(): SeasonPublicInfo {
  const row = getActiveSeason() ?? getLatestSeason();
  return { season: row ? seasonInfoOf(row) : null };
}

export async function getSeasonState(user: UserRow): Promise<{ season: SeasonInfo | null; state: SeasonGameState | null }> {
  const season = getActiveSeason();
  if (!season) return { season: null, state: null };
  const su = getSeasonUser(user, season);
  if (!su) return { season: seasonInfoOf(season), state: null };
  const store = seasonStore(season.id);
  const state = getState(su, store);
  return { season: seasonInfoOf(season), state: { ...state, season: seasonInfoOf(season) } };
}

/** Paid season item lands in the season inventory while a season is active,
 *  otherwise in the main inventory (stars never disappear) */
export function creditSeasonItem(userId: number, itemId: ShopItemId): 'season' | 'main' {
  const season = getActiveSeason();
  const su = season ? getSeasonUser({ ...blankUserRow(), id: userId } as UserRow, season) : null;
  if (season && su) {
    grantItem(userId, itemId, 1, seasonStore(season.id));
    return 'season';
  }
  grantItem(userId, itemId);
  return 'main';
}
```

Примечание к `creditSeasonItem`: `getSeasonUser` требует `UserRow` только ради `user.id` — для чистоты сделай вспомогательную выборку без объекта:

```ts
export function creditSeasonItem(userId: number, itemId: ShopItemId): 'season' | 'main' {
  const season = getActiveSeason();
  if (!season) {
    grantItem(userId, itemId);
    return 'main';
  }
  const su = getSeasonUserById(userId, season);
  if (!su) {
    grantItem(userId, itemId);
    return 'main';
  }
  grantItem(userId, itemId, 1, seasonStore(season.id));
  return 'season';
}
```
и добавь `getSeasonUserById(userId: number, season: SeasonRow): SeasonUserRow | null` — то же тело, что `getSeasonUser`, но `.get(season.id, userId)` и создание `INSERT OR IGNORE ... user_id = userId`. `getSeasonUser` при этом можно реализовать через `getSeasonUserById(user.id, season)`.

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck -w @burnomer/server`
Expected: PASS (экспорты пока никем не используются — TS может ругаться на неиспользуемые импорты: убери импорты, которые реально не нужны на этом шаге (`activateItem`, `buyUpgrade` и т.д. понадобятся в Task 6/8 — добавь их там), либо добавь `// eslint-disable` — в проекте нет eslint, поэтому просто держи импорты минимальными на каждом шаге)

- [ ] **Step 3: Коммит**

```bash
git add apps/server/src/season.ts
git commit -m "Season mode: season store, player state, leaderboard"
```

---

### Task 5: season.ts — жизненный цикл: старт, финал, напоминание, история

**Files:**
- Modify: `apps/server/src/season.ts` (дополнить)
- Modify: `apps/server/src/index.ts` (запуск планировщика)

**Interfaces (Produces):**
- `startSeason(durationDays: number): { ok: true; season: SeasonRow } | { ok: false; error: string }`
- `finishSeason(seasonId: number): Promise<{ ok: true } | { ok: false; error: string }>`
- `seasonHistory(): SeasonHistoryEntry[]`
- `startSeasonScheduler(): void`

- [ ] **Step 1: Дополнить season.ts (после раздела player-facing)**

```ts
import { broadcastText, getBot } from './notify.js';

const CLICKER_WARNING = '⛔ <b>Автокликеры запрещены — аккаунт будет обнулён.</b>';

function formatPrizes(info: SeasonInfo): string {
  const medals = ['🥇', '🥈', '🥉'] as const;
  return info.prizes
    .map((p, i) => `${medals[i]} ${p.giftName ? `${p.giftName} (NFT)` : 'приз уточняется'}`)
    .join('\n');
}

function daysLeftText(endsAt: number): string {
  const days = Math.max(1, Math.ceil((endsAt - Date.now()) / 86_400_000));
  const until = new Date(endsAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return `${days} дн. — до ${until} МСК`;
}

export function startSeason(durationDays: number): { ok: true; season: SeasonRow } | { ok: false; error: string } {
  if (!SEASON_DURATION_OPTIONS.includes(durationDays)) {
    return { ok: false, error: `Длительность: ${SEASON_DURATION_OPTIONS.join('/')} дней` };
  }
  if (getActiveSeason()) return { ok: false, error: 'Сезон уже идёт — сначала заверши его' };
  const now = Date.now();
  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO seasons (name, status, duration_days, starts_at, ends_at, created_at) VALUES (?, 'active', ?, ?, ?, ?)`,
      )
      .run('Сезон', durationDays, now, now + durationDays * 86_400_000, now);
    const id = Number(info.lastInsertRowid);
    db.prepare('UPDATE seasons SET name = ? WHERE id = ?').run(`Сезон ${id}`, id);
    return id;
  });
  const id = tx();
  const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(id) as SeasonRow;
  const info = seasonInfoOf(season);
  void broadcastText(
    [
      `<b>🔥 ${info.name} запущен!</b>`,
      '',
      'Всё с нуля: старт 75 000 ₽, без рынка и ежедневок.',
      'Топ-3 по балансу получают NFT-подарки:',
      formatPrizes(info),
      '',
      `⏳ Длится: ${daysLeftText(info.endsAt)}`,
      '',
      CLICKER_WARNING,
    ].join('\n'),
    true,
  ).catch((e) => console.error('[season] start broadcast failed:', e instanceof Error ? e.message : e));
  return { ok: true, season };
}

export function seasonHistory(): SeasonHistoryEntry[] {
  const rows = db.prepare('SELECT * FROM seasons ORDER BY id DESC LIMIT 50').all() as SeasonRow[];
  const winners = db
    .prepare(
      `SELECT w.*, g.name AS gift_name FROM season_winners w
       LEFT JOIN season_gifts g ON g.gift_id = w.gift_id
       ORDER BY w.season_id DESC, w.place ASC`,
    )
    .all() as Array<SeasonWinnerDBRowPlus>;
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    status: s.status,
    endsAt: s.ends_at,
    finishedAt: s.finished_at,
    top: winners
      .filter((w) => w.season_id === s.id)
      .map((w) => ({
        place: w.place,
        userId: w.user_id,
        username: w.username ?? `Игрок ${w.user_id}`,
        balance: w.balance,
        giftName: w.gift_name ?? null,
        giftSentAt: w.gift_sent_at,
      })),
  }));
}
```

`SeasonWinnerDBRowPlus` = `SeasonWinnerDBRow & { gift_name: string | null }` — добавь локальный тип.

- [ ] **Step 2: Финал сезона + выдача призов (в season.ts). Выделить передачу подарков в `seasonGifts.ts` (Task 6) — здесь только вызов.**

```ts
import { transferSeasonGift, notifyOwner } from './seasonGifts.js';

export async function finishSeason(seasonId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(seasonId) as SeasonRow | undefined;
  if (!season) return { ok: false, error: 'Сезон не найден' };
  if (season.status !== 'active') return { ok: false, error: 'Сезон уже завершён' };
  const now = Date.now();
  // Freeze first: any concurrent /api/season/* action now fails the active check
  db.prepare(`UPDATE seasons SET status = 'finished', finished_at = ?, reminder_sent = 1 WHERE id = ?`).run(now, seasonId);

  // Snapshot top-10 (same ordering as the leaderboard)
  const rows = db
    .prepare(
      `SELECT su.user_id AS id, u.tg_id, u.username, su.balance, su.balance_updated_at
       FROM season_users su JOIN users u ON u.id = su.user_id
       WHERE su.season_id = ?`,
    )
    .all(seasonId) as Array<{ id: number; tg_id: number; username: string | null; balance: number; balance_updated_at: number }>;
  const top = rows.sort(seasonTopCompare).slice(0, 10);
  const prizes = seasonPrizes(seasonId);
  const insertWinner = db.prepare(
    `INSERT OR REPLACE INTO season_winners (season_id, place, user_id, tg_id, username, balance, balance_updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (let i = 0; i < top.length; i++) {
    insertWinner.run(seasonId, i + 1, top[i]!.id, top[i]!.tg_id, top[i]!.username, top[i]!.balance, top[i]!.balance_updated_at);
  }

  // Hand out assigned gifts to places 1-3
  const results: string[] = [];
  for (let place = 1; place <= 3; place++) {
    const winner = top[place - 1];
    const giftName = prizes[place - 1]?.giftName ?? null;
    if (!winner) { results.push(`${place}. —`); continue; }
    const name = winner.username ? `@${winner.username}` : `Игрок ${winner.tg_id}`;
    const gift = db
      .prepare(`SELECT * FROM season_gifts WHERE season_id = ? AND tier = ? AND status = 'assigned'`)
      .get(seasonId, place) as SeasonGiftRow | undefined;
    if (!gift) { results.push(`${place}. ${name} — ${formatMoneyShort(winner.balance)} (без приза)`); continue; }
    const sent = await transferSeasonGift(gift, winner.tg_id, winner.id);
    if (sent.ok) {
      db.prepare(`UPDATE season_gifts SET status = 'sent', sent_to_user_id = ?, sent_at = ? WHERE id = ?`).run(winner.id, Date.now(), gift.id);
      db.prepare(`UPDATE season_winners SET gift_id = ?, gift_sent_at = ? WHERE season_id = ? AND place = ?`).run(gift.gift_id, Date.now(), seasonId, place);
      results.push(`${place}. ${name} — ${gift.name} ✅`);
      await dmUser(winner.tg_id, [
        `🏆 Поздравляем! Ты занял ${place}-е место в «${season.name}».`,
        `🎁 Приз NFT «${gift.name}» передан тебе этим сообщением-подарком.`,
        '',
        CLICKER_WARNING,
      ].join('\n'));
    } else {
      db.prepare(`UPDATE season_gifts SET status = 'failed', fail_reason = ? WHERE id = ?`).run(sent.reason, gift.id);
      results.push(`${place}. ${name} — ${gift.name} ⚠️ (выдача не удалась)`);
      notifyOwner(`⚠️ Не удалось передать подарок «${gift.name}» (${name}): ${sent.reason}. Открой админку сезона → склад → «Повторить».`);
    }
  }

  await broadcastText(
    [
      `<b>🏁 ${season.name} завершён!</b>`,
      '',
      'Победители:',
      ...results,
      '',
      'Новый сезон скоро — следи за объявлениями.',
      '',
      CLICKER_WARNING,
    ].join('\n'),
    true,
  ).catch((e) => console.error('[season] finish broadcast failed:', e instanceof Error ? e.message : e));
  return { ok: true };
}

async function dmUser(tgId: number, text: string): Promise<void> {
  const bot = getBot();
  if (!bot) return;
  await bot.api.sendMessage(tgId, text, { parse_mode: 'HTML' }).catch(() => {});
}
```

`formatMoneyShort` — не нужен, используй `formatMoney` из shared (импортируй). Убери несуществующую функцию.

- [ ] **Step 3: Планировщик + напоминание за 24 часа (в season.ts)**

```ts
let seasonSchedulerStarted = false;

export function startSeasonScheduler(): void {
  if (seasonSchedulerStarted) return;
  seasonSchedulerStarted = true;
  setInterval(seasonTick, 30_000).unref();
  console.log('[season] scheduler started');
}

let lastSeasonCheckMinute = -1;

function seasonTick(): void {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  if (minute === lastSeasonCheckMinute) return;
  lastSeasonCheckMinute = minute;
  const season = getActiveSeason();
  if (!season) return;
  // Auto-finish
  if (season.ends_at <= now) {
    void finishSeason(season.id).catch((e) => console.error('[season] auto-finish failed:', e instanceof Error ? e.message : e));
    return;
  }
  // 24h reminder, sent once
  if (season.reminder_sent === 0 && season.ends_at - now <= 24 * 3_600_000) {
    sendSeasonReminder(season).catch((e) => console.error('[season] reminder failed:', e instanceof Error ? e.message : e));
  }
}

async function sendSeasonReminder(season: SeasonRow): Promise<void> {
  db.prepare('UPDATE seasons SET reminder_sent = 1 WHERE id = ?').run(season.id);
  const board = seasonLeaderboard(season.id);
  const topText = board
    .slice(0, 3)
    .map((e) => `${['🥇', '🥈', '🥉'][e.rank - 1]} ${e.username} — ${formatMoney(e.balance)}`)
    .join('\n');
  const participants = db
    .prepare(
      `SELECT su.user_id, u.tg_id, su.balance, su.balance_updated_at
       FROM season_users su JOIN users u ON u.id = su.user_id WHERE su.season_id = ?`,
    )
    .all(season.id) as Array<{ user_id: number; tg_id: number; balance: number; balance_updated_at: number }>;
  const sorted = participants.sort(seasonTopCompare);
  const bot = getBot();
  if (!bot) return;
  for (const p of sorted) {
    const rank = sorted.indexOf(p) + 1;
    const text = [
      `⏳ До конца «${season.name}» — меньше суток!`,
      '',
      `Ты на ${rank}-м месте с балансом <b>${formatMoney(p.balance)}</b>.`,
      '',
      'Топ-3 получают NFT-подарки. Успей подняться!',
      '',
      CLICKER_WARNING,
    ].join('\n');
    await bot.api.sendMessage(p.tg_id, text, { parse_mode: 'HTML' }).catch(() => {});
    await new Promise((r) => setTimeout(r, 50));
  }
}
```

- [ ] **Step 4: `apps/server/src/index.ts` — добавить запуск**

```ts
import { startSeasonScheduler } from './season.js';
// рядом со startScheduler():
startSeasonScheduler();
```

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck -w @burnomer/server`
Expected: FAIL на отсутствие `./seasonGifts.js` — это следующий Task; чтобы typecheck прошёл, сначала сделай Task 6 Step 1 (seasonGifts.ts), потом возвращайся. Допустимо: выполнить Task 6 Step 1 перед этим шагом.

- [ ] **Step 6: Коммит (вместе с Task 6 Step 1, если typecheck требовал)**

```bash
git add apps/server/src
git commit -m "Season mode: lifecycle (start/finish/reminder/history) + scheduler"
```

---

### Task 6: Склад подарков + выдача + оплата в сезоне

**Files:**
- Create: `apps/server/src/seasonGifts.ts`
- Modify: `apps/server/src/season.ts` (админ-функции склада/призов)
- Modify: `apps/server/src/bot.ts` (successful_payment, kind=season)

**Interfaces (Produces):**
- `transferSeasonGift(gift: SeasonGiftRow, toTgId: number, toUserId: number): Promise<{ ok: true } | { ok: false; reason: string }>`
- `notifyOwner(text: string): Promise<void>`
- `listSeasonGifts(): SeasonGiftInfo[]`, `addSeasonGift(input)`, `deleteSeasonGift(id)`, `setSeasonPrizes(t1,t2,t3)`, `retrySeasonGift(id)`, `markSeasonGiftSent(id)`, `adminSeasonState(): SeasonAdminState`

- [ ] **Step 1: Создать `apps/server/src/seasonGifts.ts`**

```ts
/** Telegram Gifts delivery: the bot owns unique gifts (owner transferred them),
 *  the bot transfers them to winners via the Gifts API. Exact API support for
 *  bot-owned gift transfers depends on the current Bot API version — errors are
 *  classified and surfaced to the owner, who can also mark gifts as sent
 *  manually after transferring them by hand (fallback per the spec) */
import type { Bot } from 'grammy';
import { db, type SeasonGiftRow } from './db/index.js';
import { config } from './config.js';
import { getBot } from './notify.js';

export async function notifyOwner(text: string): Promise<void> {
  const bot = getBot();
  if (!bot) return;
  await bot.api.sendMessage(config.adminTgId, text).catch(() => {});
}

/** Attempt to transfer a unique gift owned by the bot to a user */
export async function transferSeasonGift(
  gift: SeasonGiftRow,
  toTgId: number,
  _toUserId: number,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const bot = getBot();
  if (!bot) return { ok: false, reason: 'бот недоступен' };
  // Bot-owned gift transfer: grammy/Bot API signature is
  // transferGift(businessConnectionId, ownedGiftId, newOwnerId, starCount?)
  // — empty businessConnectionId works where the API supports bot-owned gifts.
  try {
    await (bot.api as unknown as {
      transferGift: (a: string, b: string, c: number, d?: number) => Promise<unknown>;
    }).transferGift('', gift.gift_id, toTgId);
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    let reason = 'ошибка Telegram API';
    if (/business/i.test(msg)) reason = 'API требует business-connection — передай подарок вручную и нажми «Выдан»';
    else if (/star|balance|fund/i.test(msg)) reason = 'не хватает звёзд на балансе бота для комиссии перевода';
    else if (/not found|gift/i.test(msg)) reason = 'подарок не найден у бота — проверь gift_id';
    return { ok: false, reason };
  }
}
```

- [ ] **Step 2: Админ-функции склада (в season.ts)**

```ts
// ---------- admin: gift warehouse & prizes ----------

function giftInfo(g: SeasonGiftRow): SeasonGiftInfo {
  let sentToUsername: string | null = null;
  if (g.sent_to_user_id) {
    const u = db.prepare('SELECT username FROM users WHERE id = ?').get(g.sent_to_user_id) as { username: string | null } | undefined;
    sentToUsername = u?.username ?? null;
  }
  return {
    id: g.id,
    giftId: g.gift_id,
    name: g.name,
    details: g.details,
    status: g.status,
    tier: (g.tier as SeasonTier | null) ?? null,
    seasonId: g.season_id,
    sentToUsername,
    sentAt: g.sent_at,
    failReason: g.fail_reason,
  };
}

export function listSeasonGifts(): SeasonGiftInfo[] {
  return (db.prepare('SELECT * FROM season_gifts ORDER BY id DESC').all() as SeasonGiftRow[]).map(giftInfo);
}

export function addSeasonGift(input: SeasonGiftAddInput): { ok: true; gift: SeasonGiftInfo } | { ok: false; error: string } {
  const giftId = input.giftId.trim();
  const name = input.name.trim();
  if (!giftId) return { ok: false, error: 'Укажи идентификатор подарка (gift_id)' };
  if (!name) return { ok: false, error: 'Укажи название подарка' };
  const exists = db.prepare('SELECT 1 FROM season_gifts WHERE gift_id = ?').get(giftId);
  if (exists) return { ok: false, error: 'Подарок с таким gift_id уже на складе' };
  db.prepare(
    `INSERT INTO season_gifts (gift_id, name, details, status, created_at) VALUES (?, ?, ?, 'in_warehouse', ?)`,
  ).run(giftId, name, input.details?.trim() || null, Date.now());
  const row = db.prepare('SELECT * FROM season_gifts WHERE gift_id = ?').get(giftId) as SeasonGiftRow;
  return { ok: true, gift: giftInfo(row) };
}

export function deleteSeasonGift(id: number): { ok: true } | { ok: false; error: string } {
  const gift = db.prepare('SELECT * FROM season_gifts WHERE id = ?').get(id) as SeasonGiftRow | undefined;
  if (!gift) return { ok: false, error: 'Подарок не найден' };
  if (gift.status !== 'in_warehouse') return { ok: false, error: 'Подарок уже назначен/выдан' };
  db.prepare('DELETE FROM season_gifts WHERE id = ?').run(id);
  return { ok: true };
}

export function setSeasonPrizes(
  t1: number | null,
  t2: number | null,
  t3: number | null,
): { ok: true } | { ok: false; error: string } {
  const season = getActiveSeason();
  if (!season) return { ok: false, error: 'Нет активного сезона' };
  const wanted = [t1, t2, t3];
  const tx = db.transaction(() => {
    // release gifts currently assigned to this season but not in the new set
    db.prepare(`UPDATE season_gifts SET status = 'in_warehouse', tier = NULL, season_id = NULL
                WHERE season_id = ? AND status = 'assigned' AND id NOT IN (${wanted.map((v) => (v === null ? '-1' : '?')).join(',')})`)
      .run(...[season.id, ...wanted.filter((v): v is number => v !== null)]);
    wanted.forEach((giftId, idx) => {
      if (giftId === null) return;
      const gift = db.prepare('SELECT * FROM season_gifts WHERE id = ?').get(giftId) as SeasonGiftRow | undefined;
      if (!gift) throw new Error(`Подарок #${giftId} не найден`);
      if (gift.status !== 'in_warehouse' && !(gift.season_id === season.id && gift.status === 'assigned')) {
        throw new Error(`Подарок «${gift.name}» недоступен`);
      }
      db.prepare(`UPDATE season_gifts SET status = 'assigned', tier = ?, season_id = ?, fail_reason = NULL WHERE id = ?`).run(idx + 1, season.id, giftId);
    });
  });
  try {
    tx();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Не удалось назначить призы' };
  }
}

export async function retrySeasonGift(id: number): Promise<{ ok: true; gift: SeasonGiftInfo } | { ok: false; error: string }> {
  const gift = db.prepare('SELECT * FROM season_gifts WHERE id = ?').get(id) as SeasonGiftRow | undefined;
  if (!gift) return { ok: false, error: 'Подарок не найден' };
  if (gift.status !== 'failed') return { ok: false, error: 'Подарок не в статусе «ошибка»' };
  if (!gift.season_id || !gift.tier) return { ok: false, error: 'Подарок не привязан к месту' };
  const winner = db
    .prepare('SELECT w.user_id, u.tg_id, u.username FROM season_winners w JOIN users u ON u.id = w.user_id WHERE w.season_id = ? AND w.place = ?')
    .get(gift.season_id, gift.tier) as { user_id: number; tg_id: number; username: string | null } | undefined;
  if (!winner) return { ok: false, error: 'Победитель не найден' };
  const sent = await transferSeasonGift(gift, winner.tg_id, winner.user_id);
  if (sent.ok) {
    db.prepare(`UPDATE season_gifts SET status = 'sent', sent_to_user_id = ?, sent_at = ?, fail_reason = NULL WHERE id = ?`).run(winner.user_id, Date.now(), id);
    db.prepare('UPDATE season_winners SET gift_id = ?, gift_sent_at = ? WHERE season_id = ? AND place = ?').run(gift.gift_id, Date.now(), gift.season_id, gift.tier);
  } else {
    db.prepare('UPDATE season_gifts SET fail_reason = ? WHERE id = ?').run(sent.reason, id);
    return { ok: false, error: sent.reason };
  }
  const row = db.prepare('SELECT * FROM season_gifts WHERE id = ?').get(id) as SeasonGiftRow;
  return { ok: true, gift: giftInfo(row) };
}

/** Manual fallback: the owner transferred the gift by hand in Telegram */
export function markSeasonGiftSent(id: number): { ok: true; gift: SeasonGiftInfo } | { ok: false; error: string } {
  const gift = db.prepare('SELECT * FROM season_gifts WHERE id = ?').get(id) as SeasonGiftRow | undefined;
  if (!gift) return { ok: false, error: 'Подарок не найден' };
  if (gift.status === 'sent') return { ok: false, error: 'Уже отмечен как выданный' };
  let userId: number | null = null;
  if (gift.season_id && gift.tier) {
    const w = db.prepare('SELECT user_id FROM season_winners WHERE season_id = ? AND place = ?').get(gift.season_id, gift.tier) as { user_id: number } | undefined;
    userId = w?.user_id ?? null;
  }
  db.prepare(`UPDATE season_gifts SET status = 'sent', sent_to_user_id = ?, sent_at = ?, fail_reason = NULL WHERE id = ?`).run(userId, Date.now(), id);
  const row = db.prepare('SELECT * FROM season_gifts WHERE id = ?').get(id) as SeasonGiftRow;
  return { ok: true, gift: giftInfo(row) };
}

export function adminSeasonState(): SeasonAdminState {
  const season = getActiveSeason() ?? getLatestSeason();
  const gifts = listSeasonGifts();
  const prizes: [number | null, number | null, number | null] = [null, null, null];
  if (season) {
    for (const g of gifts) {
      if (g.seasonId === season.id && g.tier) prizes[g.tier - 1] = g.id;
    }
  }
  const participants = season
    ? (db.prepare('SELECT COUNT(*) AS c FROM season_users WHERE season_id = ?').get(season.id) as { c: number }).c
    : 0;
  return {
    season: season
      ? {
          id: season.id,
          name: season.name,
          status: season.status,
          durationDays: season.duration_days,
          startsAt: season.starts_at,
          endsAt: season.ends_at,
          finishedAt: season.finished_at,
        }
      : null,
    participants,
    gifts,
    prizes,
  };
}
```

- [ ] **Step 3: Оплата в сезоне — `apps/server/src/bot.ts`**

В `message:successful_payment` после парсинга payload добавить ветку season (до `if (kind !== 'item') return;`):

```ts
if (kind === 'season') {
  const item = SHOP_ITEMS[itemId as ShopItemId];
  if (!item) return;
  const tgIdFinal = ctx.from?.id ?? Number(tgId);
  const row = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(tgIdFinal) as { id: number } | undefined;
  if (!row) return;
  const credited = creditSeasonItem(row.id, item.id);
  const where = credited === 'season' ? 'сезонный инвентарь' : 'основной инвентарь (сезон уже завершился)';
  await ctx
    .reply(`✅ «${item.name}» куплен за ${payment.total_amount}⭐ — зачислено в ${where}!`, appKeyboardBody())
    .catch(() => {});
  return;
}
```

Вынеси текущий объект `appKeyboard` в функцию `appKeyboardBody()` (тот же код), чтобы переиспользовать в обеих ветках. Импорт: `import { creditSeasonItem } from './season.js';`

- [ ] **Step 4: Typecheck + тесты**

Run: `npm run typecheck && npm run test`
Expected: PASS

- [ ] **Step 5: Коммит**

```bash
git add apps/server
git commit -m "Season mode: gift warehouse, prize assignment, transfer flow, season payments"
```

---

### Task 7: Анти-кликер — детект, уведомление владельцу, обнуление сезонного аккаунта

**Files:**
- Create: `apps/server/src/seasonAnticheat.ts`
- Modify: `apps/server/src/season.ts` (resetSeasonUser + suspicious list/dismiss)

**Interfaces (Produces):**
- `checkSpinPattern(season: SeasonRow, user: UserRow, cooldownMs: number): void`
- `listSuspicious(seasonId: number): SeasonSuspiciousAccount[]`
- `dismissFlag(flagId: number)`, `resetSeasonUser(userId: number)`

- [ ] **Step 1: Создать `apps/server/src/seasonAnticheat.ts`**

```ts
/** Anti-autoclicker: an API request from a clicker is indistinguishable from a
 *  human/legit-autospin request, so decisions stay with the owner. The server
 *  only flags inhuman session patterns: very long uninterrupted spin runs
 *  (gap ≤ cooldown + tolerance) with no other actions. */
import { db, type SeasonFlagRow, type SeasonRow, type UserRow } from './db/index.js';
import { notifyOwner } from './seasonGifts.js';

const MIN_RUN_MINUTES = 120;
const MIN_RUN_SPINS = 150;
const GAP_TOLERANCE_MS = 3_000;

export function checkSpinPattern(season: SeasonRow, user: UserRow, cooldownMs: number): void {
  const rows = db
    .prepare(
      `SELECT created_at FROM season_spins WHERE season_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 400`,
    )
    .all(season.id, user.id) as Array<{ created_at: number }>;
  if (rows.length < MIN_RUN_SPINS) return;
  // Walk newest → oldest, tracking the longest run of near-cooldown gaps
  let runCount = 1;
  let runStart = rows[0]!.created_at;
  let bestCount = 1;
  let bestStart = runStart;
  let bestEnd = runStart;
  for (let i = 1; i < rows.length; i++) {
    const gap = rows[i - 1]!.created_at - rows[i]!.created_at;
    if (gap <= cooldownMs + GAP_TOLERANCE_MS) {
      runCount++;
      runStart = rows[i]!.created_at;
    } else {
      runCount = 1;
      runStart = rows[i]!.created_at;
    }
    if (runCount > bestCount) {
      bestCount = runCount;
      bestStart = runStart;
      bestEnd = rows[i - 1]!.created_at;
    }
  }
  const runMinutes = (bestEnd - bestStart) / 60_000;
  if (bestCount < MIN_RUN_SPINS || runMinutes < MIN_RUN_MINUTES) return;
  const unresolved = db
    .prepare('SELECT 1 FROM season_flags WHERE season_id = ? AND user_id = ? AND resolved = 0')
    .get(season.id, user.id);
  if (unresolved) return;
  const reason = `Непрерывные прокрутки ${Math.round(runMinutes)} мин (${bestCount} шт) без пауз`;
  db.prepare(
    `INSERT INTO season_flags (season_id, user_id, reason, spins, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).run(season.id, user.id, reason, bestCount, Date.now());
  const name = user.username ? `@${user.username}` : `Игрок ${user.tg_id}`;
  void notifyOwner(
    `⚠️ Подозрение на автокликер\n${name} — ${reason}.\nАдминка сезона → «Подозрительные аккаунты».`,
  );
}
```

- [ ] **Step 2: В spin-эндпоинт сезона (Task 8) после успешного `spin()` вызвать**

```ts
checkSpinPattern(season, user, result.result.lastSpinAt ? cooldownOf(user) : 10_000);
```

Фактический кулдаун проще передать из ответа: в Task 8 вычислим `stats` через `effectiveStats(computeStats(getUpgrades(su.id, store)), getActiveBuffs(su.id, store), Date.now())` и передадим `stats.cooldownMs`. (Вызов делается вне транзакции, fire-and-forget.)

- [ ] **Step 3: В season.ts — suspicious/dismiss/reset**

```ts
// ---------- admin: anti-clicker ----------

export function listSuspicious(seasonId: number): SeasonSuspiciousAccount[] {
  const rows = db
    .prepare(
      `SELECT f.id AS flag_id, f.user_id, f.reason, f.spins, f.created_at, u.username
       FROM season_flags f JOIN users u ON u.id = f.user_id
       WHERE f.season_id = ? AND f.resolved = 0 ORDER BY f.created_at DESC`,
    )
    .all(seasonId) as Array<{ flag_id: number; user_id: number; reason: string; spins: number; created_at: number; username: string | null }>;
  return rows.map((r) => ({
    flagId: r.flag_id,
    userId: r.user_id,
    username: r.username,
    reason: r.reason,
    spins: r.spins,
    flaggedAt: r.created_at,
  }));
}

export function dismissFlag(flagId: number): { ok: true } | { ok: false; error: string } {
  const res = db.prepare('UPDATE season_flags SET resolved = 1 WHERE id = ? AND resolved = 0').run(flagId);
  return res.changes > 0 ? { ok: true } : { ok: false, error: 'Флаг не найден' };
}

/** Wipe the player's season state (balance/plates/spins/upgrades/items/buffs)
 *  for the active season; the main account is untouched. Resolves flags. */
export function resetSeasonUser(userId: number): { ok: true } | { ok: false; error: string } {
  const season = getActiveSeason();
  if (!season) return { ok: false, error: 'Нет активного сезона' };
  const su = db
    .prepare('SELECT 1 FROM season_users WHERE season_id = ? AND user_id = ?')
    .get(season.id, userId);
  if (!su) return { ok: false, error: 'Игрок не участвует в сезоне' };
  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM season_plates WHERE season_id = ? AND user_id = ?').run(season.id, userId);
    db.prepare('DELETE FROM season_spins WHERE season_id = ? AND user_id = ?').run(season.id, userId);
    db.prepare('DELETE FROM season_items WHERE season_id = ? AND user_id = ?').run(season.id, userId);
    db.prepare('DELETE FROM season_buffs WHERE season_id = ? AND user_id = ?').run(season.id, userId);
    db.prepare('DELETE FROM season_upgrades WHERE season_id = ? AND user_id = ?').run(season.id, userId);
    db.prepare(
      `UPDATE season_users SET balance = ?, total_sold = 0, last_collect_at = ?, last_spin_at = NULL, balance_updated_at = ?
       WHERE season_id = ? AND user_id = ?`,
    ).run(SEASON_START_BALANCE, now, now, season.id, userId);
    db.prepare('UPDATE season_flags SET resolved = 1 WHERE season_id = ? AND user_id = ?').run(season.id, userId);
  });
  tx();
  const u = db.prepare('SELECT tg_id, username FROM users WHERE id = ?').get(userId) as { tg_id: number; username: string | null } | undefined;
  const bot = getBot();
  if (u && bot) {
    void bot.api
      .sendMessage(u.tg_id, `⛔ Твой сезонный аккаунт в «${season.name}» обнулён за нарушение правил (автокликер).`, { parse_mode: 'HTML' })
      .catch(() => {});
  }
  return { ok: true };
}
```

- [ ] **Step 4: Typecheck + коммит**

Run: `npm run typecheck -w @burnomer/server`
Expected: PASS

```bash
git add apps/server
git commit -m "Season mode: anti-clicker detection, owner notifications, season account reset"
```

---

### Task 8: API — сезонные эндпоинты игрока и админа

**Files:**
- Modify: `apps/server/src/api.ts`

**Interfaces (Consumes):** всё из Tasks 4–7.

- [ ] **Step 1: Импорты в api.ts**

```ts
import {
  adminSeasonState,
  addSeasonGift,
  creditSeasonItem,
  deleteSeasonGift,
  dismissFlag,
  finishSeason,
  getSeasonState,
  listSuspicious,
  markSeasonGiftSent,
  resetSeasonUser,
  retrySeasonGift,
  seasonHistory,
  seasonLeaderboard,
  seasonPublicInfo,
  seasonStore,
  setSeasonPrizes,
  startSeason,
  SEASON_DURATION_OPTIONS,
} from './season.js';
import { checkSpinPattern } from './seasonAnticheat.js';
import { seasonPriceStars } from '@burnomer/shared';
```

Плюс `getActiveSeason` и `getSeasonUser` из `./season.js`.

- [ ] **Step 2: Публичные эндпоинты без авторизации — правка preHandler-хука (api.ts:64)**

```ts
if (!request.url.startsWith('/api/') || request.url === '/api/auth' || request.url === '/api/leaderboard' || request.url === '/api/season/public' || request.url === '/api/season/leaderboard') return;
```

- [ ] **Step 3: Эндпоинты игрока (добавить в registerApi перед админ-блоком)**

```ts
// ---------- Season mode ----------

app.get('/api/season/public', async () => seasonPublicInfo());

app.get('/api/season/leaderboard', async () => {
  const season = getActiveSeason() ?? getLatestSeason();
  return { entries: season ? seasonLeaderboard(season.id) : [] };
});

/** Guard: every game action requires an active season */
async function requireSeason(): Promise<SeasonRow | null> {
  return getActiveSeason();
}

app.get('/api/season/state', async (request) => {
  const user = (request as unknown as { user: UserRow }).user;
  return getSeasonState(user);
});

app.post('/api/season/spin', async (request, reply) => {
  const user = (request as unknown as { user: UserRow }).user;
  const season = await requireSeason();
  if (!season) return reply.code(400).send({ error: 'Сезон не активен' });
  const su = getSeasonUser(user, season);
  if (!su) return reply.code(400).send({ error: 'Сезон не активен' });
  const body = request.body as { count?: number } | null;
  const store = seasonStore(season.id);
  const result = spin(su, Math.round(body?.count ?? 1), store);
  if (!result.ok) return reply.code(400).send({ error: result.error });
  // fire-and-forget anti-clicker check with the player's actual cooldown
  const stats = effectiveStats(computeStats(getUpgrades(su.id, store)), getActiveBuffs(su.id, store), Date.now());
  checkSpinPattern(season, user, stats.cooldownMs);
  return result.result;
});

app.post('/api/season/plates/:id/sell', async (request, reply) => {
  const user = (request as unknown as { user: UserRow }).user;
  const season = await requireSeason();
  if (!season) return reply.code(400).send({ error: 'Сезон не активен' });
  const su = getSeasonUser(user, season);
  if (!su) return reply.code(400).send({ error: 'Сезон не активен' });
  const id = Number((request.params as { id: string }).id);
  const result = sellPlate(su, id, seasonStore(season.id));
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return result;
});

app.post('/api/season/plates/:id/equip', ...); // аналог equip: setEquip(su, id, true, seasonStore(season.id))
app.post('/api/season/plates/:id/unequip', ...); // setEquip(su, id, false, ...)
app.post('/api/season/collect', ...); // collect(su, seasonStore(season.id))
app.post('/api/season/upgrades/:nodeId', ...); // buyUpgrade(su, nodeId, seasonStore(season.id))
app.get('/api/season/history', ...); // getHistory(su, 50, seasonStore(season.id))

app.post('/api/season/shop/invoice', async (request, reply) => {
  const user = (request as unknown as { user: UserRow }).user;
  const season = await requireSeason();
  if (!season) return reply.code(400).send({ error: 'Сезон не активен' });
  getSeasonUser(user, season);
  const body = request.body as { itemId?: string } | null;
  const item = body?.itemId ? SHOP_ITEMS[body.itemId as ShopItemId] : undefined;
  if (!item) return reply.code(400).send({ error: 'Предмет не найден' });
  const bot = getBot();
  if (!bot) return reply.code(503).send({ error: 'Платежи недоступны' });
  const price = seasonPriceStars(item);
  const url = await bot.api.createInvoiceLink(
    item.name.slice(0, 32),
    item.description.slice(0, 255),
    `season:${item.id}:${user.tg_id}`,
    '',
    'XTR',
    [{ label: item.name.slice(0, 32), amount: price }],
  );
  return { url, price };
});

app.post('/api/season/shop/dev-buy', async (request, reply) => {
  if (!config.devMode) return reply.code(403).send({ error: 'Доступно только в dev-режиме' });
  const user = (request as unknown as { user: UserRow }).user;
  const season = await requireSeason();
  if (!season) return reply.code(400).send({ error: 'Сезон не активен' });
  getSeasonUser(user, season);
  const body = request.body as { itemId?: string } | null;
  const itemId = body?.itemId as ShopItemId | undefined;
  if (!itemId || !SHOP_ITEMS[itemId]) return reply.code(400).send({ error: 'Предмет не найден' });
  grantItem(user.id, itemId, 1, seasonStore(season.id));
  return { items: getOwnedItems(user.id, seasonStore(season.id)) };
});

app.post('/api/season/items/:itemId/activate', async (request, reply) => {
  const user = (request as unknown as { user: UserRow }).user;
  const season = await requireSeason();
  if (!season) return reply.code(400).send({ error: 'Сезон не активен' });
  const su = getSeasonUser(user, season);
  if (!su) return reply.code(400).send({ error: 'Сезон не активен' });
  const itemId = (request.params as { itemId: string }).itemId as ShopItemId;
  const result = activateItem(su, itemId, seasonStore(season.id));
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return result;
});
```

Каждый `...` — полный эндпоинт по образцу основного (same shape, 400 + `{error}` на fail). Типы `SeasonRow` импортировать из `./db/index.js`.

- [ ] **Step 4: Админ-эндпоинты (внутри админ-блока api.ts)**

```ts
// ---------- Season admin ----------

app.post('/api/admin/season/start', async (request, reply) => {
  const body = request.body as { durationDays?: number } | null;
  const result = startSeason(Math.round(body?.durationDays ?? 7));
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return adminSeasonState();
});

app.post('/api/admin/season/finish', async (request, reply) => {
  const body = request.body as { confirm?: boolean } | null;
  if (body?.confirm !== true) return reply.code(400).send({ error: 'Требуется подтверждение' });
  const season = getActiveSeason();
  if (!season) return reply.code(400).send({ error: 'Нет активного сезона' });
  const result = await finishSeason(season.id);
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return adminSeasonState();
});

app.get('/api/admin/season/state', async () => adminSeasonState());
app.get('/api/admin/season/gifts', async () => ({ gifts: listSeasonGifts() }));

app.post('/api/admin/season/gifts', async (request, reply) => {
  const body = request.body as SeasonGiftAddInput | null;
  const result = addSeasonGift(body ?? { giftId: '', name: '' });
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return result.gift;
});

app.delete('/api/admin/season/gifts/:id', async (request, reply) => {
  const id = Number((request.params as { id: string }).id);
  const result = deleteSeasonGift(id);
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return result;
});

app.post('/api/admin/season/prizes', async (request, reply) => {
  const body = request.body as { t1?: number | null; t2?: number | null; t3?: number | null } | null;
  const result = setSeasonPrizes(body?.t1 ?? null, body?.t2 ?? null, body?.t3 ?? null);
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return adminSeasonState();
});

app.post('/api/admin/season/gifts/:id/retry', async (request, reply) => {
  const id = Number((request.params as { id: string }).id);
  const result = await retrySeasonGift(id);
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return result.gift;
});

app.post('/api/admin/season/gifts/:id/mark-sent', async (request, reply) => {
  const id = Number((request.params as { id: string }).id);
  const result = markSeasonGiftSent(id);
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return result.gift;
});

app.get('/api/admin/season/suspicious', async () => {
  const season = getActiveSeason();
  return { accounts: season ? listSuspicious(season.id) : [] };
});

app.post('/api/admin/season/reset-user', async (request, reply) => {
  const body = request.body as { userId?: number } | null;
  const result = resetSeasonUser(Math.round(body?.userId ?? 0));
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return result;
});

app.post('/api/admin/season/flags/:id/dismiss', async (request, reply) => {
  const id = Number((request.params as { id: string }).id);
  const result = dismissFlag(id);
  if (!result.ok) return reply.code(400).send({ error: result.error });
  return result;
});

app.get('/api/admin/season/history', async () => ({ seasons: seasonHistory() }));
```

Импортировать также `listSeasonGifts`, `getLatestSeason`, `SeasonGiftAddInput` (type из shared).

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck`
Expected: PASS

- [ ] **Step 6: Коммит**

```bash
git add apps/server/src
git commit -m "Season mode: player and admin API endpoints"
```

---

### Task 9: Мини-апп — слой API с режимами

**Files:**
- Modify: `apps/mini-app/src/api.ts`

**Interfaces (Produces):**
- `type ApiMode = 'main' | 'season'`, `setApiMode(m)`, `getApiMode()`
- Все игровые методы работают по активному режиму (префикс `/api/season`)
- `api.seasonPublic()`, `api.adminSeason*` методы

- [ ] **Step 1: Добавить режим в api.ts**

```ts
import type { SeasonAdminState, SeasonGiftAddInput, SeasonGiftInfo, SeasonHistoryEntry, SeasonPublicInfo, SeasonSuspiciousAccount } from '@burnomer/shared';

export type ApiMode = 'main' | 'season';

let apiMode: ApiMode = 'main';

export function setApiMode(mode: ApiMode): void {
  apiMode = mode;
}

export function getApiMode(): ApiMode {
  return apiMode;
}

/** Game endpoints route to the active mode; admin/market/promo/auth stay fixed */
function pfx(path: string): string {
  return apiMode === 'season' ? `/api/season${path}` : path;
}
```

- [ ] **Step 2: Обернуть игровые методы в pfx()**

Замены в объекте `api` (только перечисленные):
```ts
state: () => request<GameState>(pfx('/api/state')),
spin: (count: number) => request<SpinResult>(pfx('/api/spin'), 'POST', { count }),
sell: (id: number) => request<{ balance: number }>(pfx(`/api/plates/${id}/sell`), 'POST'),
sellBulk: (ids: number[]) => request<{ sold: number; total: number; balance: number }>(pfx('/api/plates/sell-bulk'), 'POST', { ids }),
equip: (id: number) => request<{ ok: boolean }>(pfx(`/api/plates/${id}/equip`), 'POST'),
unequip: (id: number) => request<{ ok: boolean }>(pfx(`/api/plates/${id}/unequip`), 'POST'),
collect: () => request<{ collected: number; balance: number }>(pfx('/api/collect'), 'POST'),
upgrade: (nodeId: string) => request<{ purchased: string[]; balance: number }>(pfx(`/api/upgrades/${nodeId}`), 'POST'),
leaderboard: () => request<{ entries: (LeaderboardEntry & { prizeGiftName?: string | null })[] }>(pfx('/api/leaderboard')),
history: () => request<{ items: HistoryItem[] }>(pfx('/api/history')),
shopInvoice: (itemId: string) => request<{ url: string; price?: number }>(pfx('/api/shop/invoice'), 'POST', { itemId }),
devBuy: (itemId: string) => request<{ items: OwnedItem[] }>(pfx('/api/shop/dev-buy'), 'POST', { itemId }),
activateItem: (itemId: string) => request<{ buffs: ActiveBuff[]; items: OwnedItem[] }>(pfx(`/api/items/${itemId}/activate`), 'POST'),
```

НЕ оборачивать: `authenticate`, `claimDaily`, `market*`, `playerProfile`, `redeemPromo`, все `admin*`.

- [ ] **Step 3: Добавить сезонные методы в объект api (в конец)**

```ts
seasonPublic: () => request<SeasonPublicInfo>('/api/season/public'),
adminSeasonState: () => request<SeasonAdminState>('/api/admin/season/state'),
adminSeasonStart: (durationDays: number) => request<SeasonAdminState>('/api/admin/season/start', 'POST', { durationDays }),
adminSeasonFinish: () => request<SeasonAdminState>('/api/admin/season/finish', 'POST', { confirm: true }),
adminSeasonAddGift: (input: SeasonGiftAddInput) => request<SeasonGiftInfo>('/api/admin/season/gifts', 'POST', input),
adminSeasonDeleteGift: (id: number) => request<{ ok: boolean }>(`/api/admin/season/gifts/${id}`, 'DELETE'),
adminSeasonSetPrizes: (t1: number | null, t2: number | null, t3: number | null) =>
  request<SeasonAdminState>('/api/admin/season/prizes', 'POST', { t1, t2, t3 }),
adminSeasonRetryGift: (id: number) => request<SeasonGiftInfo>(`/api/admin/season/gifts/${id}/retry`, 'POST'),
adminSeasonMarkGiftSent: (id: number) => request<SeasonGiftInfo>(`/api/admin/season/gifts/${id}/mark-sent`, 'POST'),
adminSeasonSuspicious: () => request<{ accounts: SeasonSuspiciousAccount[] }>('/api/admin/season/suspicious'),
adminSeasonResetUser: (userId: number) => request<{ ok: boolean }>('/api/admin/season/reset-user', 'POST', { userId }),
adminSeasonDismissFlag: (flagId: number) => request<{ ok: boolean }>(`/api/admin/season/flags/${flagId}/dismiss`, 'POST'),
adminSeasonHistory: () => request<{ seasons: SeasonHistoryEntry[] }>('/api/admin/season/history'),
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck -w @burnomer/mini-app`
Expected: PASS

- [ ] **Step 5: Коммит**

```bash
git add apps/mini-app/src/api.ts
git commit -m "Season mode: mode-aware api layer in mini-app"
```

---

### Task 10: Мини-апп — переключатель режимов, баннер, таймер, финал

**Files:**
- Modify: `apps/mini-app/src/state.tsx`
- Modify: `apps/mini-app/src/App.tsx`
- Modify: `apps/mini-app/src/screens/GeneratorScreen.tsx` (скрыть daily-banner)
- Modify: `apps/mini-app/src/screens/ShopScreen.tsx` (цены сезона)
- Modify: `apps/mini-app/src/screens/LeaderboardScreen.tsx` (призы у топ-3)
- Modify: `apps/mini-app/src/screens/ProfileScreen.tsx` (скрыть rewards/promo)

- [ ] **Step 1: state.tsx — режим и информация о сезоне**

В `Store`-интерфейс добавить:
```ts
mode: ApiMode;
seasonActive: boolean;
setMode(mode: ApiMode): void;
```
В провайдере:
```ts
const [mode, setModeState] = useState<ApiMode>('main');
const [seasonActive, setSeasonActive] = useState(false);

const refreshSeasonFlag = async () => {
  try {
    const info = await api.seasonPublic();
    setSeasonActive(info.season?.status === 'active');
  } catch { setSeasonActive(false); }
};

// внутри refresh() после setState(await api.state()): void refreshSeasonFlag();

const setMode = async (next: ApiMode) => {
  if (next === mode) return;
  setModeState(next);
  setApiMode(next);
  setSoldPlateIds(new Set());
  setPendingPlateIds(new Set());
  await refresh();
};
```
`useEffect` на маунте: `void refreshSeasonFlag();`. В value добавить `mode, seasonActive, setMode`. Импорт: `setApiMode, getApiMode, type ApiMode` из `./api`.

- [ ] **Step 2: App.tsx — переключатель, вкладки, баннер, таймер, финал**

1. В `Shell()`:
```ts
const { mode, seasonActive, setMode } = useStore();
const showSeasonUi = seasonActive || mode === 'season';
const tabs = TABS.filter((t) => mode !== 'season' || t.id !== 'market');
const [seasonFinished, setSeasonFinished] = useState(false);
```
2. Эффект: если `mode === 'season'` и `state === null` после refresh — значит сезон завершён → `setSeasonFinished(true)` (сбрасывать при setMode('main')). Проще: в `Header`/`Shell` проверять `state?.season?.status === 'finished'` при наличии поля (SeasonGameState). Используем `const seasonStatus = (state as SeasonGameState | null)?.season?.status ?? null;`
3. Рендер: если `mode === 'season' && (seasonFinished || seasonStatus === 'finished')` → экран итогов:
```tsx
<div className="screen">
  <div className="screen-title">СЕЗОН ЗАВЕРШЁН</div>
  <SeasonSummary />
  <button className="btn" onClick={() => void setMode('main')}>Вернуться в обычный режим</button>
</div>
```
`SeasonSummary` — компонент в App.tsx: `api.leaderboard()` (в season-режиме вернёт сезонный) → топ-3 строками.
4. Баннер над `<main>` в сезонном режиме:
```tsx
{mode === 'season' && seasonStatus !== 'finished' && (
  <div className="season-banner">⛔ <b>Автокликеры запрещены — аккаунт будет обнулён</b></div>
)}
```
5. Переключатель в Header (справа от баланса), только когда `showSeasonUi`:
```tsx
<div className="mode-switch">
  <button className={mode === 'main' ? 'active' : ''} onClick={() => void setMode('main')}>Обычный</button>
  <button className={mode === 'season' ? 'active' : ''} onClick={() => void setMode('season')}>Сезон</button>
</div>
```
6. Таймер сезона в Header в сезонном режиме (под баннером или в шапке):
```tsx
const endsAt = (state as SeasonGameState | null)?.season?.endsAt;
const [now, setNow] = useState(Date.now());
// в существующий секундный интервал добавить setNow(Date.now())
{mode === 'season' && endsAt && <div className="season-timer">⏳ до конца: {formatTimeLeft(endsAt - now)}</div>}
```
`formatTimeLeft(ms)` — локальная функция: `ЧЧ:ММ:СС` либо `N дн ЧЧ:ММ`:
```ts
function formatTimeLeft(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} дн ${h} ч` : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
```
7. `<nav className="tabbar">`: рендерить `tabs` вместо `TABS`.

- [ ] **Step 3: GeneratorScreen — скрыть daily-banner в сезоне**

В компоненте: `const { mode } = useStore();` и обернуть daily-banner (строка ~249):
```tsx
{mode !== 'season' && (
  <button className="daily-banner" onClick={onOpenRewards}> ... </button>
)}
```

- [ ] **Step 4: ShopScreen — цены сезона**

В карточке товара (строка ~141) заменить `{item.priceStars}`:
```tsx
{mode === 'season' ? seasonPriceStars(item) : item.priceStars}
```
`const { mode } = useStore();` + импорт `seasonPriceStars` из `@burnomer/shared`. Кнопка покупки вызывает `api.shopInvoice(item.id)` — цена с сервера совпадает (pfx).

- [ ] **Step 5: LeaderboardScreen — призы у топ-3**

```tsx
interface Entry {
  rank: number;
  username: string;
  balance: number;
  collectionValue: number;
  prizeGiftName?: string | null;
}
// в строке после имени:
{e.prizeGiftName && <span className="lb-prize">🎁 {e.prizeGiftName}</span>}
```
`collectionValue` в сезонном ответе отсутствует — рендерить `small` только если поле есть:
```tsx
<small>коллекция {formatMoney(e.collectionValue ?? 0)}</small>
```
→ заменить на `{e.collectionValue != null && <small>коллекция {formatMoney(e.collectionValue)}</small>}`

- [ ] **Step 6: ProfileScreen — скрыть rewards/promo в сезоне**

```tsx
const { mode } = useStore();
// в обзорном меню: rewards-кнопку (строка ~111) и promo-кнопку (строка ~144) обернуть:
{mode !== 'season' && ( ...кнопка... )}
// в секционном рендере guard:
{section === 'rewards' && mode !== 'season' && <RewardsScreen />}
{section === 'promo' && mode !== 'season' && <PromoScreen />}
```

- [ ] **Step 7: Typecheck**

Run: `npm run typecheck -w @burnomer/mini-app`
Expected: PASS

- [ ] **Step 8: Коммит**

```bash
git add apps/mini-app/src
git commit -m "Season mode: mode switcher, season banner/timer, finished screen, shop prices, prize chips"
```

---

### Task 11: Мини-апп — админка сезона и запуск из основной админки

**Files:**
- Create: `apps/mini-app/src/screens/SeasonAdminScreen.tsx`
- Modify: `apps/mini-app/src/screens/AdminScreen.tsx` (карточка сезона)
- Modify: `apps/mini-app/src/screens/ProfileScreen.tsx` (section 'season-admin')
- Modify: `apps/mini-app/src/styles.css` (стили)

- [ ] **Step 1: Создать `apps/mini-app/src/screens/SeasonAdminScreen.tsx`**

Компонент с секциями (реальный код, компактный):

```tsx
import { useEffect, useState } from 'react';
import { formatMoney } from '@burnomer/shared';
import { api } from '../api';
import type { SeasonAdminState, SeasonGiftAddInput, SeasonHistoryEntry, SeasonSuspiciousAccount } from '@burnomer/shared';

export function SeasonAdminScreen() {
  const [admin, setAdmin] = useState<SeasonAdminState | null>(null);
  const [history, setHistory] = useState<SeasonHistoryEntry[]>([]);
  const [suspicious, setSuspicious] = useState<SeasonSuspiciousAccount[]>([]);
  const [duration, setDuration] = useState(7);
  const [confirm1, setConfirm1] = useState(false);
  const [confirm2, setConfirm2] = useState(false);
  const [giftForm, setGiftForm] = useState<SeasonGiftAddInput>({ giftId: '', name: '', details: '' });
  const [error, setError] = useState<string | null>(null);

  const reload = async () => {
    try {
      const [a, h, s] = await Promise.all([api.adminSeasonState(), api.adminSeasonHistory(), api.adminSeasonSuspicious()]);
      setAdmin(a);
      setHistory(h.seasons);
      setSuspicious(s.accounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
    }
  };
  useEffect(() => { void reload(); }, []);

  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); await reload(); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Ошибка'); }
  };

  if (!admin) return <div className="screen"><div className="screen-title">АДМИНКА СЕЗОНА</div><div className="empty-note">Загрузка…{error ? ` — ${error}` : ''}</div></div>;

  const s = admin.season;

  return (
    <div className="screen season-admin">
      <div className="screen-title">АДМИНКА СЕЗОНА</div>
      {error && <div className="toast">{error}</div>}

      {!s && (
        <div className="card">
          <div className="shop-section-title">ЗАПУСК СЕЗОНА</div>
          <div className="season-duration">
            {duration === 3 && <button className="btn season-dur active">3 дня</button>}
            {duration !== 3 && <button className="btn season-dur" onClick={() => setDuration(3)}>3 дня</button>}
            {duration === 7 && <button className="btn season-dur active">7 дней</button>}
            {duration !== 7 && <button className="btn season-dur" onClick={() => setDuration(7)}>7 дней</button>}
            {duration === 14 && <button className="btn season-dur active">14 дней</button>}
            {duration !== 14 && <button className="btn season-dur" onClick={() => setDuration(14)}>14 дней</button>}
          </div>
          <button className="btn admin-reset-btn" onClick={() => void act(() => api.adminSeasonStart(duration))}>
            ЗАПУСТИТЬ СЕЗОН
          </button>
        </div>
      )}

      {s && (
        <div className="card">
          <div className="shop-section-title">{s.name.toUpperCase()} · {s.status === 'active' ? 'ИДЁТ' : 'ЗАВЕРШЁН'}</div>
          <div>Участников: {admin.participants}</div>
          {s.status === 'active' && !confirm1 && (
            <button className="btn admin-reset-btn" onClick={() => setConfirm1(true)}>ЗАВЕРШИТЬ СЕЙЧАС</button>
          )}
          {s.status === 'active' && confirm1 && !confirm2 && (
            <div>
              <p>Точно завершить? Призы будут переданы топ-3 автоматически.</p>
              <button className="btn admin-reset-btn" onClick={() => setConfirm2(true)}>ПОДТВЕРДИТЬ</button>
              <button className="btn" onClick={() => setConfirm1(false)}>Отмена</button>
            </div>
          )}
          {s.status === 'active' && confirm1 && confirm2 && (
            <div>
              <p><b>Финальное подтверждение. Действие необратимо.</b></p>
              <button className="btn admin-reset-btn" onClick={() => { setConfirm1(false); setConfirm2(false); void act(() => api.adminSeasonFinish()); }}>ЗАВЕРШИТЬ СЕЗОН</button>
              <button className="btn" onClick={() => { setConfirm1(false); setConfirm2(false); }}>Отмена</button>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <div className="shop-section-title">ПРИЗЫ Т1/Т2/Т3</div>
        {[1, 2, 3].map((tier) => {
          const selected = admin.prizes[tier - 1];
          const warehouse = admin.gifts.filter((g) => g.status === 'in_warehouse' || g.id === selected);
          return (
            <div className="season-prize-row" key={tier}>
              <span>Т{tier}</span>
              <select
                value={selected ?? ''}
                onChange={(e) => {
                  const v = e.target.value === '' ? null : Number(e.target.value);
                  const next = [...admin.prizes] as [number | null, number | null, number | null];
                  next[tier - 1] = v;
                  void act(() => api.adminSeasonSetPrizes(next[0], next[1], next[2]));
                }}
              >
                <option value="">— без приза —</option>
                {warehouse.map((g) => <option value={g.id} key={g.id}>{g.name}</option>)}
              </select>
            </div>
          );
        })}
        {!admin.season && <div className="empty-note">Назначать призы можно после запуска сезона</div>}
      </div>

      <div className="card">
        <div className="shop-section-title">СКЛАД ПОДАРКОВ ({admin.gifts.length})</div>
        {admin.gifts.map((g) => (
          <div className="season-gift-row" key={g.id}>
            <b>{g.name}</b>
            <span className="season-gift-status">{g.status}{g.tier ? ` · Т${g.tier}` : ''}{g.sentToUsername ? ` · @${g.sentToUsername}` : ''}</span>
            {g.status === 'failed' && <span className="season-gift-fail">{g.failReason}</span>}
            {g.status === 'failed' && <button className="btn" onClick={() => void act(() => api.adminSeasonRetryGift(g.id))}>Повторить</button>}
            {(g.status === 'failed' || g.status === 'assigned') && (
              <button className="btn" onClick={() => void act(() => api.adminSeasonMarkGiftSent(g.id))}>Выдан вручную</button>
            )}
            {g.status === 'in_warehouse' && <button className="btn" onClick={() => void act(() => api.adminSeasonDeleteGift(g.id))}>Удалить</button>}
          </div>
        ))}
        <div className="season-gift-add">
          <input className="promo-input" placeholder="gift_id" value={giftForm.giftId}
                 onChange={(e) => setGiftForm({ ...giftForm, giftId: e.target.value })} />
          <input className="promo-input" placeholder="Название" value={giftForm.name}
                 onChange={(e) => setGiftForm({ ...giftForm, name: e.target.value })} />
          <input className="promo-input" placeholder="Описание (модель/фон)" value={giftForm.details ?? ''}
                 onChange={(e) => setGiftForm({ ...giftForm, details: e.target.value })} />
          <button className="btn admin-reset-btn"
                  onClick={() => void act(async () => { await api.adminSeasonAddGift(giftForm); setGiftForm({ giftId: '', name: '', details: '' }); })}>
            ДОБАВИТЬ
          </button>
        </div>
      </div>

      <div className="card">
        <div className="shop-section-title">ПОДОЗРИТЕЛЬНЫЕ ({suspicious.length})</div>
        {suspicious.map((a) => (
          <div className="season-gift-row" key={a.flagId}>
            <b>{a.username ? `@${a.username}` : `Игрок ${a.userId}`}</b>
            <span>{a.reason}</span>
            <button className="btn admin-reset-btn" onClick={() => void act(() => api.adminSeasonResetUser(a.userId))}>Обнулить сезонный акк</button>
            <button className="btn" onClick={() => void act(() => api.adminSeasonDismissFlag(a.flagId))}>Отклонить</button>
          </div>
        ))}
        {suspicious.length === 0 && <div className="empty-note">Подозрений нет</div>}
      </div>

      <div className="card">
        <div className="shop-section-title">ИСТОРИЯ СЕЗОНОВ</div>
        {history.map((h) => (
          <div className="season-history-row" key={h.id}>
            <b>{h.name} · {h.status === 'active' ? 'идёт' : 'завершён'}</b>
            {h.top.map((w) => (
              <div key={w.place}>
                {['🥇', '🥈', '🥉'][w.place - 1]} {w.username} — {formatMoney(w.balance)}
                {w.giftName && ` · 🎁 ${w.giftName}${w.giftSentAt ? ' ✅' : ' ⚠️'}`}
              </div>
            ))}
          </div>
        ))}
        {history.length === 0 && <div className="empty-note">Пока пусто</div>}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: AdminScreen — карточка «СЕЗОН»**

В начало рендера AdminScreen добавить карточку:
```tsx
<div className="card admin-season-card">
  <div className="shop-section-title">СЕЗОН</div>
  {seasonInfo?.season?.status === 'active' ? (
    <button className="btn admin-reset-btn" onClick={() => setSection('season-admin')}>ОТКРЫТЬ АДМИНКУ СЕЗОНА</button>
  ) : (
    <div>
      <p>Сезон не активен. Запусти новый:</p>
      <div className="season-duration">
        {[3, 7, 14].map((d) => (
          <button key={d} className={`btn season-dur ${duration === d ? 'active' : ''}`} onClick={() => setDuration(d)}>{d} дней</button>
        ))}
      </div>
      {confirmStart ? (
        <div>
          <p>Запустить сезон на {duration} дней? Игроки получат объявление.</p>
          <button className="btn admin-reset-btn" onClick={() => void actStart()}>ЗАПУСТИТЬ</button>
          <button className="btn" onClick={() => setConfirmStart(false)}>Отмена</button>
        </div>
      ) : (
        <button className="btn admin-reset-btn" onClick={() => setConfirmStart(true)}>ЗАПУСТИТЬ СЕЗОН</button>
      )}
      {seasonStarted && <button className="btn" onClick={() => setSection('season-admin')}>Открыть админку сезона</button>}
    </div>
  )}
</div>
```
Состояния в AdminScreen: `seasonInfo` (`api.seasonPublic()` в общем useEffect загрузки), `duration` (7), `confirmStart`, `seasonStarted`; `actStart` = `api.adminSeasonStart(duration)` → `setSeasonStarted(true)`. `setSection` уже в пропсах (`ProfileSection`).
В `ProfileScreen`: `export type ProfileSection = 'overview' | 'rewards' | 'upgrades' | 'history' | 'top' | 'promo' | 'admin' | 'season-admin';` + рендер `{section === 'season-admin' && <SeasonAdminScreen />}`.

- [ ] **Step 3: styles.css — добавить стили (в конец)**

```css
/* Season mode */
.mode-switch { display: flex; gap: 4px; background: rgba(255,255,255,.06); border-radius: 10px; padding: 3px; }
.mode-switch button { border: 0; background: transparent; color: var(--text-dim, #9aa0b5); padding: 5px 10px; border-radius: 8px; font-size: 12px; font-weight: 600; }
.mode-switch button.active { background: var(--accent, #ffd34d); color: #111; }
.season-banner { background: rgba(255, 68, 68, .12); border: 1px solid rgba(255,68,68,.45); color: #ff6b6b; padding: 8px 12px; border-radius: 10px; margin: 0 12px 8px; font-size: 12px; }
.season-timer { text-align: center; font-size: 12px; color: var(--accent, #ffd34d); margin-bottom: 6px; }
.lb-prize { font-size: 11px; color: var(--accent, #ffd34d); display: block; }
.season-dur { min-width: 72px; margin-right: 6px; }
.season-dur.active { outline: 2px solid var(--accent, #ffd34d); }
.season-prize-row { display: flex; align-items: center; gap: 10px; margin: 8px 0; }
.season-prize-row select { flex: 1; background: rgba(255,255,255,.06); color: inherit; border: 1px solid rgba(255,255,255,.15); border-radius: 8px; padding: 8px; }
.season-gift-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,.08); font-size: 13px; }
.season-gift-status { color: var(--text-dim, #9aa0b5); font-size: 12px; }
.season-gift-fail { color: #ff6b6b; font-size: 12px; width: 100%; }
.season-gift-add { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.season-history-row { padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,.08); font-size: 13px; }
```

- [ ] **Step 4: Typecheck + build**

Run: `npm run typecheck && npm run build`
Expected: PASS

- [ ] **Step 5: Коммит**

```bash
git add apps/mini-app/src
git commit -m "Season mode: season admin screen, start card, styles"
```

---

### Task 12: Финальная проверка

- [ ] **Step 1: Полная проверка**

Run: `npm run typecheck && npm run test && npm run build`
Expected: всё PASS

- [ ] **Step 2: Ручной смоук в dev (`npm run dev:server`, DEV_MODE=1)**

Чек-лист:
1. Вход в мини-апп (dev-режим) → в основной админке (профиль → Админ) появляется «Запустить сезон» → запуск на 7 дней.
2. В шапке появился переключатель «Обычный/Сезон» → переход в «Сезон»: баланс 75 000, рынка нет, ежедневки/промо скрыты, магазин показывает цены ×1.5 (гаранты/×10 — базовые), баннер про кликеры.
3. Крутка/продажа/прокачка/коллекция в сезоне работают, основной баланс не меняется.
4. Админка сезона: склад пуст → добавить тестовый подарок → назначить Т1 → в топе у первого места появился 🎁.
5. «Завершить сейчас» → два подтверждения → сезон завершается, экран «Сезон завершён» с топ-3 → «Вернуться в обычный режим».
6. В dev (бота нет) рассылки пропускаются молча — это норма; при живом боте проверить анонс/финал/24ч-напоминание на тестовом подарке.
7. История сезонов в админке показывает завершённый сезон с топом.

- [ ] **Step 3: Коммит (если остались изменения)**

```bash
git add -A
git commit -m "Season mode: final touches from smoke test"
```

---

## Self-Review (выполнено при написании)

- Спека → задачи: старт/финал/двойное подтверждение (T5, T8, T11), склад+призы+выдача+fallback (T6), рассылки старт/24ч/финал (T5), история (T5, T11), анти-кликер с жирными предупреждениями (T7, T10, T11), донат ×1.5 с исключениями (T1, T6, T10), рынок/промо/ежедневки скрыты (T9, T10), топ-3 по балансу с тай-брейком (T1, T4), опциональность призов (T6, T11), оплата season-payload (T6), фолбэк «выдан вручную» (T6, T11).
- Типы согласованы: `SeasonGiftInfo`/`SeasonAdminState`/`SeasonLeaderboardEntry` одинаково в T1 и потребителях T4/T6/T8/T11.
- Placeholder-скан: нет TBD/TODO; шаги с кодом содержат код.
