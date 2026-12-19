import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { UserRow } from './db/index.js';

// Whole file runs on an in-memory DB: must be set before the db module loads
process.env.DB_PATH = ':memory:';

const { db } = await import('./db/index.js');
const { collect, countInventory, getState, spin, computePendingIncome, sellPlate } = await import('./game.js');
const { plateIncomePerHour } = await import('@burnomer/shared');

const now = Date.now();
let tgId = 5000;
let plateNo = 0;

function newUser(): UserRow {
  tgId += 1;
  const id = Number(
    db
      .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, NULL, 50000, ?, ?)')
      .run(tgId, now, now).lastInsertRowid,
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

/** Unique plate combination (chars are unique per region across the game) */
function addPlate(user: UserRow, equipped = 0): number {
  plateNo += 1;
  return Number(
    db
      .prepare(
        `INSERT INTO plates (user_id, chars, region, rarity, quality, price, equipped, equipped_at, created_at)
         VALUES (?, ?, '77', 'common', 1, 1000, ?, ?, ?)`,
      )
      .run(user.id, `A${String(plateNo).padStart(3, '0')}AA`, equipped, equipped ? now : null, now).lastInsertRowid,
  );
}

function platesOf(user: UserRow): number {
  return (db.prepare('SELECT COUNT(*) AS c FROM plates WHERE user_id = ?').get(user.id) as { c: number }).c;
}

function fillInventory(user: UserRow, upTo = 5, offset = 0): number[] {
  const ids: number[] = [];
  for (let i = offset; i < upTo; i++) ids.push(addPlate(user));
  return ids;
}

test('countInventory counts free plates only — equipped and listed ones take no place', () => {
  const user = newUser();
  fillInventory(user, 3);
  addPlate(user, 1); // sitting in a slot
  const listed = addPlate(user);
  db
    .prepare("INSERT INTO market_listings (plate_id, seller_id, price, status, created_at) VALUES (?, ?, 100, 'active', ?)")
    .run(listed, user.id, now);

  assert.equal(countInventory(user.id), 3);
  const state = getState(user);
  assert.equal(state.inventory.length, 3);
  assert.equal(state.user.stats.inventoryCap, 5);
});

test('spin is refused while the inventory is full', () => {
  const user = newUser();
  fillInventory(user, 5);

  const res = spin(user, 1);

  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.match(res.error, /Инвентарь/);
  assert.equal(platesOf(user), 5);
  assert.equal(user.balance, 50000, 'a refused spin must not charge');
});

test('a multi-spin needs a free place for every plate', () => {
  const user = newUser();
  db.prepare('INSERT INTO upgrades (user_id, node_id) VALUES (?, ?)').run(user.id, 'multi_x2');
  fillInventory(user, 4);

  // one free place, two plates requested
  const refused = spin(user, 2);
  assert.equal(refused.ok, false);
  assert.equal(platesOf(user), 4);

  // a single spin still fits
  const ok = spin(user, 1);
  assert.equal(ok.ok, true);
  assert.equal(platesOf(user), 5);
});

test('storage upgrades raise the inventory cap', () => {
  const user = newUser();
  db.prepare('INSERT INTO upgrades (user_id, node_id) VALUES (?, ?)').run(user.id, 'storage_1');
  fillInventory(user, 5);

  assert.equal(getState(user).user.stats.inventoryCap, 12);
  const res = spin(user, 1);
  assert.equal(res.ok, true);
  assert.equal(platesOf(user), 6);
});

test('the cap applies in the raffle mode too (season store)', async () => {
  const { seasonStore } = await import('./season.js');
  const seasonId = Number(
    db
      .prepare(
        `INSERT INTO seasons (name, status, duration_days, starts_at, ends_at, created_at)
         VALUES ('Розыгрыш T', 'active', 7, ?, ?, ?)`,
      )
      .run(now, now + 7 * 86_400_000, now).lastInsertRowid,
  );
  const user = newUser();
  db.prepare(
    `INSERT INTO season_users (season_id, user_id, balance, last_collect_at, balance_updated_at, created_at)
     VALUES (?, ?, 25000, ?, ?, ?)`,
  ).run(seasonId, user.id, now, now, now);
  const store = seasonStore(seasonId);
  const seasonPlates = `SELECT COUNT(*) AS c FROM season_plates WHERE season_id = ${seasonId} AND user_id = ?`;
  for (let i = 1; i <= 5; i++) {
    plateNo += 1;
    db.prepare(
      `INSERT INTO season_plates (season_id, user_id, chars, region, rarity, quality, price, equipped, created_at)
       VALUES (?, ?, ?, '77', 'common', 1, 1000, 0, ?)`,
    ).run(seasonId, user.id, `C${String(plateNo).padStart(3, '0')}CC`, now);
  }

  assert.equal(countInventory(user.id, store), 5);
  const res = spin(user, 1, store);
  assert.equal(res.ok, false);
  assert.equal((db.prepare(seasonPlates).get(user.id) as { c: number }).c, 5);
});

test('expired money buff does not boost pending income', () => {
  const user = newUser();
  addPlate(user, 1); // equipped at 1000 price
  const t0 = Date.now();
  // buff ran 120s ago..60s ago (expired 1 minute ago)
  db
    .prepare(
      "INSERT INTO buffs (user_id, category, item_id, value, expires_at, started_at) VALUES (?, 'money', 'money_5', 2, ?, ?)",
    )
    .run(user.id, t0 - 60_000, t0 - 120_000);
  db.prepare('UPDATE plates SET equipped_at = ? WHERE user_id = ?').run(t0 - 120_000, user.id);
  db.prepare('UPDATE users SET last_collect_at = ? WHERE id = ?').run(t0 - 120_000, user.id);
  // production passes a freshly loaded user row — mirror that here
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;

  const pending = computePendingIncome(fresh);
  const elapsedHours = (Date.now() - (t0 - 120_000)) / 3_600_000;
  const base = Math.floor(plateIncomePerHour(1000) * elapsedHours);
  assert.ok(
    Math.abs(pending - base) <= 2,
    `pending ${pending} must be ~base ${base} (expired boost must not apply)`,
  );
});

test('expired money buff does not boost sell price', () => {
  const user = newUser();
  const plateId = addPlate(user); // base price 1000
  const t0 = Date.now();
  db
    .prepare(
      "INSERT INTO buffs (user_id, category, item_id, value, expires_at, started_at) VALUES (?, 'money', 'money_5', 2, ?, ?)",
    )
    .run(user.id, t0 - 60_000, t0 - 120_000);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;

  const res = sellPlate(fresh, plateId);
  assert.ok(res.ok);
  // 50000 start + base 1000 (no expired ×2)
  assert.equal(res.ok ? res.balance : 0, 51_000);
});

test('slot income stays claimable after the plate is sold', () => {
  const user = newUser();
  const plateId = addPlate(user, 1); // equipped at price 1000
  const t0 = Date.now();
  db.prepare('UPDATE plates SET equipped_at = ? WHERE id = ?').run(t0 - 120_000, plateId);
  db.prepare('UPDATE users SET last_collect_at = ? WHERE id = ?').run(t0 - 120_000, user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;

  const withPlate = computePendingIncome(fresh);
  assert.ok(withPlate >= 6, `accrued income should exist (${withPlate})`);

  const res = sellPlate(fresh, plateId);
  assert.ok(res.ok); // sells +1000 and freezes ~6₽ of slot income

  const after = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  const frozenOnly = computePendingIncome(after);
  assert.ok(frozenOnly >= 5, `frozen income must survive the sale (${frozenOnly} of ${withPlate})`);

  // collect pays the frozen pot on top of the sale price
  const c = collect(after);
  assert.equal(c.collected, frozenOnly);
  assert.equal(c.balance, 51_000 + c.collected);
  // pot drained
  const drained = db.prepare('SELECT frozen_income FROM users WHERE id = ?').get(user.id) as { frozen_income: number };
  assert.equal(drained.frozen_income, 0);
});

test('resetPlayerProgress also wipes pass xp, premium, quests and claims', async () => {
  const { resetPlayerProgress } = await import('./game.js');
  const user = newUser();
  db.prepare('UPDATE users SET username = ?, balance = 999999, pass_xp = 5000, pass_premium_pass_id = 1, streak_days = 3 WHERE id = ?').run('wipeme', user.id);
  db.prepare("INSERT INTO quest_progress (user_id, period_key, quest_id, progress, target, completed_at) VALUES (?, 'd:x', 'login', 1, 1, ?)").run(user.id, Date.now());
  db.prepare("INSERT INTO pass_claims (user_id, pass_id, level, track, claimed_at) VALUES (?, 1, 1, 'free', ?)").run(user.id, Date.now());

  const res = resetPlayerProgress('wipeme');
  assert.ok(res.ok);

  const row = db.prepare('SELECT balance, pass_xp, pass_premium_pass_id, streak_days, frozen_income FROM users WHERE id = ?').get(user.id) as { balance: number; pass_xp: number; pass_premium_pass_id: number | null; streak_days: number; frozen_income: number };
  assert.equal(row.balance, 50000);
  assert.equal(row.pass_xp, 0);
  assert.equal(row.pass_premium_pass_id, null);
  assert.equal(row.streak_days, 0);
  assert.equal(row.frozen_income, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM quest_progress WHERE user_id = ?').get(user.id) as { c: number }).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM pass_claims WHERE user_id = ?').get(user.id) as { c: number }).c, 0);
});
test('resetAllPlayersProgress wipes everyone: balance, plates, promos, quests, pass', async () => {
  const { resetAllPlayersProgress } = await import('./game.js');
  const passMod = await import('./pass.js');
  // an ACTIVE pass with rewards exists
  const saved = passMod.savePassDraft({ name: 't', endsInDays: 30 });
  assert.ok(saved.ok);
  const launched = passMod.launchPass(saved.draft.id);
  assert.ok(launched.ok);
  const activePassId = launched.ok ? launched.pass.id : 0;
  passMod.setPassReward(activePassId, 1, 'free', 'money', '5000');

  const a = newUser();
  const b = newUser();
  addPlate(a);
  db.prepare('UPDATE users SET balance = 777777, pass_xp = 4200, pass_premium_pass_id = ? WHERE id = ?').run(activePassId, b.id);
  db.prepare(
    "INSERT INTO promo_codes (code, kind, item_id, amount, max_uses, created_by, created_at) VALUES ('TEST10', 'item', 'luck_x2', 1, 10, 1, ?)",
  ).run(Date.now());
  const code = db.prepare("SELECT id FROM promo_codes WHERE code = 'TEST10'").get() as { id: number };
  db.prepare('INSERT INTO promo_redeems (code_id, user_id, redeemed_at) VALUES (?, ?, ?)').run(code.id, a.id, Date.now());
  db.prepare(
    "INSERT INTO quest_progress (user_id, period_key, quest_id, progress, target, completed_at) VALUES (?, 'd:x', 'login', 1, 1, ?)",
  ).run(a.id, Date.now());
  db.prepare(
    "INSERT INTO pass_claims (user_id, pass_id, level, track, claimed_at) VALUES (?, 1, 1, 'free', ?)",
  ).run(b.id, Date.now());

  const res = resetAllPlayersProgress();
  assert.ok(res.ok);
  assert.ok(res.players >= 2);

  const ba = (db.prepare('SELECT balance, pass_xp, pass_premium_pass_id FROM users WHERE id = ?').get(a.id) as { balance: number; pass_xp: number }).balance;
  assert.equal(ba, 50000);
  assert.equal((db.prepare('SELECT pass_xp, pass_premium_pass_id FROM users WHERE id = ?').get(b.id) as { pass_xp: number; pass_premium_pass_id: number | null }).pass_xp, 0);
  assert.equal((db.prepare('SELECT pass_premium_pass_id FROM users WHERE id = ?').get(b.id) as { pass_premium_pass_id: number | null }).pass_premium_pass_id, null);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM plates').get() as { c: number }).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM promo_redeems').get() as { c: number }).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM quest_progress').get() as { c: number }).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM pass_claims').get() as { c: number }).c, 0);
  // the pass itself (active + drafts + rewards) is gone
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM passes').get() as { c: number }).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM pass_rewards').get() as { c: number }).c, 0);
  assert.equal(passMod.getActivePass(), null);
  // promo CODES stay in the list (deletable manually)
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM promo_codes WHERE code = 'TEST10'").get() as { c: number }).c, 1);
});
