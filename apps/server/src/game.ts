import { randomBytes } from 'node:crypto';
import {
  SPIN_COST,
  START_BALANCE,
  FREE_SPIN_INTERVAL_MS,
  computeStats,
  freeSpinWaitMs,
  generatePlate,
  randomRolls,
  plateIncomePerHour,
  UPGRADE_NODES_BY_ID,
  canBuyNode,
  DAILY_REWARDS,
  dailyDayToClaim,
  dailyStateFor,
  SHOP_ITEMS,
  canActivate,
  effectiveStats,
  inventoryFree,
  moneyMultiplier,
  activeBuffs,
  generateGuaranteedPlate,
  guaranteeRarityOf,
  rollBestPlate,
  passLevelFromXp,
  type GameState,
  type GeneratedPlate,
  type PublicPlate,
  type PublicUser,
  type SpinResult,
  type LeaderboardEntry,
  type HistoryItem,
  type ActiveBuff,
  type OwnedItem,
  type ShopItemId,
  type AdminPlayerPreview,
  type AdminResetResult,
} from '@burnomer/shared';
import { db, type PlateRow, type UserRow, type SpinRow, type ItemRow, type BuffRow } from './db/index.js';
import { isCaptchaRequired } from './captcha.js';
import { broadcastRarePlate } from './notify.js';
import { config } from './config.js';
import { countClaimable, getActivePass } from './pass.js';
import { activeDiscounts } from './discounts.js';
import { popQuestToast, trackQuest } from './quests.js';

/** Rarities that count for the daily «rare plate» quest (everything above uncommon) */
const QUEST_RARE_RARITIES = new Set(['rare', 'epic', 'mythic', 'legendary', 'secret']);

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
      lastFreeSpinAt?: number | null;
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
    if (p.lastFreeSpinAt !== undefined) { sets.push('last_free_spin_at = ?'); vals.push(p.lastFreeSpinAt); }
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

function rngNext(): number {
  return randomBytes(4).readUInt32LE(0) / 0x1_0000_0000;
}

export function computePendingIncome(user: UserRow, store: GameStore = MAIN_STORE): number {
  const now = Date.now();
  // activeBuffs filters out EXPIRED rows — an expired money ×2 must not boost
  // the income accrued after its expiry
  const money = activeBuffs(getActiveBuffs(user.id, store), now).find((b) => b.category === 'money');
  const moneyStart = money ? Math.max(money.startedAt ?? now, user.last_collect_at) : null;
  const equipped = db
    .prepare(`SELECT price, equipped_at FROM ${store.t.plate} WHERE user_id = ?${store.scope} AND equipped = 1`)
    .all(user.id, ...store.scopeParams) as Array<{ price: number; equipped_at: number | null }>;
  // Each plate earns only while it sits in the slot: accrual starts at the
  // later of last collect and the moment it was equipped (no retroactive pay)
  let total = 0;
  for (const p of equipped) {
    const since = Math.max(user.last_collect_at, p.equipped_at ?? user.last_collect_at);
    const hours = Math.max(0, (now - since) / 3_600_000);
    const mult = money ? money.value || 2 : 1;
    const boostedHours = moneyStart ? Math.max(0, (now - Math.max(moneyStart, since)) / 3_600_000) : 0;
    total += plateIncomePerHour(p.price) * (hours + (mult - 1) * boostedHours);
  }
  // frozen pot: income already earned by plates that have LEFT the slots —
  // it stays claimable until collected
  return Math.floor(total) + (user.frozen_income ?? 0);
}

/** Move a plate's accrued-but-uncollected slot income into the frozen pot so
 *  it stays claimable after the plate leaves the slot (sold/listed/unequipped).
 *  Call BEFORE the plate is deleted or unequipped */
export function freezePlateIncome(user: UserRow, plate: PlateRow, store: GameStore = MAIN_STORE): void {
  if (plate.equipped !== 1) return;
  const now = Date.now();
  const money = activeBuffs(getActiveBuffs(user.id, store), now).find((b) => b.category === 'money');
  const moneyStart = money ? Math.max(money.startedAt ?? now, user.last_collect_at) : null;
  const since = Math.max(user.last_collect_at, plate.equipped_at ?? user.last_collect_at);
  const hours = Math.max(0, (now - since) / 3_600_000);
  const mult = money ? money.value || 2 : 1;
  const boostedHours = moneyStart ? Math.max(0, (now - Math.max(moneyStart, since)) / 3_600_000) : 0;
  const earned = Math.floor(plateIncomePerHour(plate.price) * (hours + (mult - 1) * boostedHours));
  if (earned > 0) {
    db.prepare('UPDATE users SET frozen_income = frozen_income + ? WHERE id = ?').run(earned, user.id);
    user.frozen_income = (user.frozen_income ?? 0) + earned;
  }
}

export function getOwnedItems(userId: number, store: GameStore = MAIN_STORE): OwnedItem[] {
  const rows = db
    .prepare(`SELECT item_id, qty FROM ${store.t.item} WHERE user_id = ?${store.scope} AND qty > 0`)
    .all(userId, ...store.scopeParams) as ItemRow[];
  return rows.map((r) => ({ itemId: r.item_id as ShopItemId, qty: r.qty }));
}

export function getActiveBuffs(userId: number, store: GameStore = MAIN_STORE): ActiveBuff[] {
  const rows = db
    .prepare(`SELECT category, item_id, value, expires_at, started_at FROM ${store.t.buff} WHERE user_id = ?${store.scope}`)
    .all(userId, ...store.scopeParams) as BuffRow[];
  return rows.map((r) => ({
    itemId: r.item_id as ShopItemId,
    category: r.category as ActiveBuff['category'],
    value: r.value,
    expiresAt: r.expires_at,
    startedAt: r.started_at,
  }));
}

/** Add freshly paid items to the inventory (payment webhook / dev buy) */
export function grantItem(userId: number, itemId: ShopItemId, qty = 1, store: GameStore = MAIN_STORE): void {
  if (!SHOP_ITEMS[itemId]) throw new Error(`Unknown shop item: ${itemId}`);
  store.insertItem(userId, itemId, qty);
}

export function activateItem(
  user: UserRow,
  itemId: ShopItemId,
  store: GameStore = MAIN_STORE,
): { ok: true; buffs: ActiveBuff[]; items: OwnedItem[] } | { ok: false; error: string } {
  const item = SHOP_ITEMS[itemId];
  if (!item) return { ok: false, error: 'Предмет не найден' };
  const check = canActivate(getOwnedItems(user.id, store), getActiveBuffs(user.id, store), itemId, Date.now());
  if (!check.ok) return check;
  const now = Date.now();
  const expiresAt = item.durationMs === null ? null : now + item.durationMs;
  const tx = db.transaction(() => {
    db.prepare(`UPDATE ${store.t.item} SET qty = qty - 1 WHERE user_id = ?${store.scope} AND item_id = ?`).run(user.id, ...store.scopeParams, itemId);
    db.prepare(`DELETE FROM ${store.t.item} WHERE user_id = ?${store.scope} AND item_id = ? AND qty <= 0`).run(user.id, ...store.scopeParams, itemId);
    store.upsertBuff(user.id, { category: item.category, itemId, value: item.value, expiresAt, startedAt: now });
  });
  tx();
  if (store.market && item.category !== 'wheel') trackQuest(user.id, 'activate_buff', 1);
  return { ok: true, buffs: getActiveBuffs(user.id, store), items: getOwnedItems(user.id, store) };
}

/** Активация предмета «Прокрутка колеса»: не создаёт бафф, а пополняет
 *  счётчик бесплатных прокруток колеса (account-level, работает в обоих
 *  режимах). Возвращает обновлённый инвентарь магазина */
export function activateWheelSpin(
  user: UserRow,
  store: GameStore = MAIN_STORE,
): { ok: true; items: OwnedItem[]; wheelSpins: number } | { ok: false; error: string } {
  const tx = db.transaction(() => {
    const used = db
      .prepare(`UPDATE ${store.t.item} SET qty = qty - 1 WHERE user_id = ?${store.scope} AND item_id = 'wheel_spin' AND qty > 0`)
      .run(user.id, ...store.scopeParams);
    if (used.changes === 0) throw new Error('Нет прокруток колеса в инвентаре');
    db.prepare(`DELETE FROM ${store.t.item} WHERE user_id = ?${store.scope} AND item_id = 'wheel_spin' AND qty <= 0`).run(user.id, ...store.scopeParams);
    db.prepare('UPDATE users SET wheel_spins = wheel_spins + 1 WHERE id = ?').run(user.id);
    user.wheel_spins = (user.wheel_spins ?? 0) + 1;
  });
  try {
    tx();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Ошибка активации' };
  }
  return { ok: true, items: getOwnedItems(user.id, store), wheelSpins: user.wheel_spins ?? 0 };
}

export function toPublicPlate(row: PlateRow): PublicPlate {
  return {
    id: row.id,
    chars: row.chars,
    region: row.region,
    rarity: row.rarity,
    quality: row.quality,
    price: row.price,
    equipped: row.equipped === 1,
    incomePerHour: plateIncomePerHour(row.price),
    createdAt: row.created_at,
  };
}

/** Old multispin nodes lived at the end of the speed branch; they moved to
 *  their own "multi" branch — translate legacy ids so players keep the effect */
const LEGACY_NODE_IDS: Record<string, string> = {
  multispin_x2: 'multi_x2',
  multispin_x3: 'multi_x3',
  multispin_x4: 'multi_x4',
};

export function getUpgrades(userId: number, store: GameStore = MAIN_STORE): string[] {
  const rows = db
    .prepare(`SELECT node_id FROM ${store.t.upgrade} WHERE user_id = ?${store.scope}`)
    .all(userId, ...store.scopeParams) as Array<{ node_id: string }>;
  return [...new Set(rows.map((r) => LEGACY_NODE_IDS[r.node_id] ?? r.node_id))];
}

export function getSpinsCount(userId: number, store: GameStore = MAIN_STORE): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM ${store.t.spin} WHERE user_id = ?${store.scope}`)
    .get(userId, ...store.scopeParams) as { c: number };
  return row.c;
}

export function getDailyState(user: UserRow) {
  return dailyStateFor(user.daily_last_claim, Date.now(), user.daily_streak);
}

/** Claim the daily login reward — unlocks 24h after the previous claim */
export function claimDaily(
  user: UserRow,
): { ok: true; reward: number; day: number; balance: number } | { ok: false; error: string } {
  const now = Date.now();
  const day = dailyDayToClaim(user.daily_last_claim, now, user.daily_streak);
  if (day === null) return { ok: false, error: 'Награда ещё не готова — дождитесь таймера' };
  const reward = DAILY_REWARDS[day - 1]!;
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET balance = balance + ?, daily_streak = ?, daily_last_claim = ? WHERE id = ?').run(
      reward,
      day,
      now,
      user.id,
    );
  });
  tx();
  user.balance += reward;
  user.daily_streak = day;
  user.daily_last_claim = now;
  return { ok: true, reward, day, balance: user.balance };
}

/** WHERE suffix selecting the plates lying free in the inventory: unequipped,
 *  and (main mode) not listed on the market — a listed plate takes no place */
function inventoryFilter(store: GameStore): string {
  return ` AND equipped = 0${
    store.market ? " AND id NOT IN (SELECT plate_id FROM market_listings WHERE status = 'active')" : ''
  }`;
}

/** Plates lying free in the inventory — what the capacity cap applies to */
export function countInventory(userId: number, store: GameStore = MAIN_STORE): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM ${store.t.plate} WHERE user_id = ?${store.scope}${inventoryFilter(store)}`)
    .get(userId, ...store.scopeParams) as { c: number };
  return row.c;
}

/** Full player state snapshot (main or rozgrysh mode via store) */
export function getState(
  user: UserRow,
  store: GameStore = MAIN_STORE,
): GameState {
  const purchased = getUpgrades(user.id, store);
  const buffs = getActiveBuffs(user.id, store);
  const stats = effectiveStats(computeStats(purchased), buffs, Date.now());
  const inventory = db
    .prepare(`SELECT * FROM ${store.t.plate} WHERE user_id = ?${store.scope}${inventoryFilter(store)} ORDER BY created_at DESC`)
    .all(user.id, ...store.scopeParams) as PlateRow[];
  const equipped = db
    .prepare(`SELECT * FROM ${store.t.plate} WHERE user_id = ?${store.scope} AND equipped = 1 ORDER BY created_at DESC`)
    .all(user.id, ...store.scopeParams) as PlateRow[];
  const spins = getSpinsCount(user.id, store);
  const publicUser: PublicUser = {
    id: user.id,
    tgId: user.tg_id,
    username: user.username,
    balance: user.balance,
    pendingIncome: computePendingIncome(user, store),
    stats,
    totalSold: user.total_sold,
    spins,
    level: passLevelFromXp(user.pass_xp ?? 0),
    passXp: user.pass_xp ?? 0,
    isAdmin: user.tg_id === config.adminTgId,
    lastFreeSpinAt: user.last_free_spin_at,
    tutorialDone: user.tutorial_done === 1,
    tutorialStep: user.tutorial_step,
    seasonIntroSeen: user.season_intro_seen === 1,
    seasonIntroSeason: user.season_intro_season,
    wheelSpins: user.wheel_spins ?? 0,
  };
  return {
    user: publicUser,
    inventory: inventory.map(toPublicPlate),
    equipped: equipped.map(toPublicPlate),
    upgrades: purchased,
    lastSpinAt: user.last_spin_at,
    daily: getDailyState(user),
    items: getOwnedItems(user.id, store),
    buffs,
    discounts: activeDiscounts(),
    passClaimable: store.market ? countClaimable(user) : 0,
    passPremium: store.market ? (getActivePass() !== null && user.pass_premium_pass_id === getActivePass()!.id) : false,
    passActive: store.market ? getActivePass() !== null : false,
    passBadge:
      store.market && getActivePass() !== null && user.pass_seen_pass_id !== getActivePass()!.id,
    questToast: store.market ? popQuestToast(user.id) : null,
    devMode: config.devMode,
    serverNow: Date.now(),
    captcha: { required: isCaptchaRequired(user) },
  };
}

export function rollPlate(luck: number) {
  return rollBestPlate(luck, { next: rngNext });
}

export function spin(
  user: UserRow,
  count: number,
  store: GameStore = MAIN_STORE,
): { ok: true; result: SpinResult } | { ok: false; error: string; captchaRequired?: boolean } {
  // Anti-autoclicker gate: strictly every 100 spins the spin waits for the captcha
  if (isCaptchaRequired(user)) {
    return { ok: false, captchaRequired: true, error: 'Сначала пройди проверку, что ты человек' };
  }
  const purchased = getUpgrades(user.id, store);
  const buffs = getActiveBuffs(user.id, store);
  const now = Date.now();
  const stats = effectiveStats(computeStats(purchased), buffs, now);
  if (count < 1 || count > stats.maxSpins) {
    return { ok: false, error: `Можно крутить от 1 до ${stats.maxSpins} за раз` };
  }
  // Every new plate needs a free place in the inventory
  const freePlaces = inventoryFree(stats, countInventory(user.id, store));
  if (freePlaces < count) {
    return {
      ok: false,
      error:
        freePlaces === 0
          ? 'Инвентарь переполнен — продайте номера или прокачайте вместимость'
          : `В инвентаре мало места (свободно ${freePlaces}, нужно ${count}) — продайте номера или прокачайте вместимость`,
    };
  }
  const guarantee = activeBuffs(buffs, now).find((b) => b.category === 'guarantee');
  if (guarantee && count !== 1) {
    return { ok: false, error: 'Гарантированный номер выпадает только при одиночной крутке' };
  }
  if (user.last_spin_at !== null && now - user.last_spin_at < stats.cooldownMs) {
    return { ok: false, error: 'Кулдаун ещё не прошёл' };
  }
  const cost = guarantee ? 0 : SPIN_COST * count;
  // Broke-safety-net: a single free spin every 10 min while the balance
  // cannot cover even one spin
  let free = false;
  if (!guarantee && count === 1 && user.balance < SPIN_COST) {
    const waitMs = freeSpinWaitMs(user.last_free_spin_at ?? null, now);
    if (waitMs === 0) {
      free = true;
    } else {
      const waitMin = Math.ceil(waitMs / 60_000);
      return {
        ok: false,
        error:
          waitMin < 1
            ? 'Недостаточно средств. Бесплатная крутка — меньше минуты'
            : `Недостаточно средств. Бесплатная крутка через ~${waitMin} мин`,
      };
    }
  }
  if (!free && user.balance < cost) {
    return { ok: false, error: 'Недостаточно средств' };
  }
  const charged = free || guarantee ? 0 : cost;

  let balance = user.balance - charged;
  const spins: SpinResult['spins'] = [];

  const comboTaken = db.prepare(`SELECT 1 FROM ${store.t.plate} WHERE chars = ? AND region = ?${store.scope} LIMIT 1`);

  /** Every live plate combination is unique across the game: re-roll until we
   *  hit a combo nobody owns. Selling to the system frees the combo again.
   *  Space is ~96M combinations so collisions are rare */
  const rollUnique = (freeGuaranteed: boolean): GeneratedPlate => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const plate = freeGuaranteed
        ? generateGuaranteedPlate(guaranteeRarityOf(guarantee!.itemId)!, stats.luck, { next: rngNext })
        : rollPlate(stats.luck);
      if (!comboTaken.get(plate.chars, plate.region, ...store.scopeParams)) return plate;
    }
    return rollPlate(stats.luck);
  };

  const doSpin = db.transaction(() => {
    if (guarantee) {
      store.deleteBuff(user.id, 'guarantee');
    }
    for (let i = 0; i < count; i++) {
      const freeGuaranteed = guarantee !== undefined && i === 0;
      const plate = rollUnique(freeGuaranteed);
      const info = store.insertPlate(user.id, plate, 0, null, now);
      spins.push({ plate, plateId: info });
      store.insertSpin(user.id, { chars: plate.chars, region: plate.region, rarity: plate.rarity, price: plate.price, spent: freeGuaranteed || free ? 0 : SPIN_COST, outcome: 'kept' }, now);
      // announce only after the player's reel animation is over, not instantly
      const plateInfo = plate;
      const modeLabel = store.market ? 'обычный' : 'розыгрыш';
      const announce = setTimeout(() => broadcastRarePlate(user.username, user.tg_id, plateInfo, modeLabel), stats.cooldownMs);
      announce.unref?.();
    }
    store.updateUser(user.id, { balance, lastSpinAt: now, lastFreeSpinAt: free ? now : user.last_free_spin_at });
    // every spin (any mode) moves the player closer to the next captcha
    db.prepare('UPDATE users SET spins_since_captcha = spins_since_captcha + ? WHERE id = ?').run(count, user.id);
    user.spins_since_captcha = (user.spins_since_captcha ?? 0) + count;
  });
  doSpin();
  if (store.market) {
    trackQuest(user.id, 'spin_50', count);
    trackQuest(user.id, 'spins_500', count);
    if (spins.some((s) => QUEST_RARE_RARITIES.has(s.plate.rarity))) trackQuest(user.id, 'rare_plate', 1);
  }

  user.balance = balance;
  user.last_spin_at = now;
  if (free) user.last_free_spin_at = now;
  return { ok: true, result: { spins, balance, lastSpinAt: now } };
}

export function sellPlate(
  user: UserRow,
  plateId: number,
  store: GameStore = MAIN_STORE,
): { ok: true; balance: number } | { ok: false; error: string } {
  const plate = db
    .prepare(`SELECT * FROM ${store.t.plate} WHERE id = ? AND user_id = ?${store.scope}`)
    .get(plateId, user.id, ...store.scopeParams) as PlateRow | undefined;
  if (!plate) return { ok: false, error: 'Номер не найден' };
  if (store.market && isListed(plate.id)) return { ok: false, error: 'Номер выставлен на рынок — сначала снимите лот' };
  // income the plate earned while in its slot stays claimable
  freezePlateIncome(user, plate, store);
  const moneyMult = moneyMultiplier(getActiveBuffs(user.id, store), Date.now());
  const sellPrice = Math.round(plate.price * moneyMult);
  const sell = db.transaction(() => {
    db.prepare(`DELETE FROM ${store.t.plate} WHERE id = ?`).run(plate.id);
    store.updateUser(user.id, { balanceDelta: sellPrice, totalSoldDelta: sellPrice });
    // Mark the matching history row as sold so the earned stats stay true
    markHistorySold(user.id, plate, store);
  });
  sell();
  user.balance += sellPrice;
  user.total_sold += sellPrice;
  if (store.market) {
    trackQuest(user.id, 'sell', 1);
    trackQuest(user.id, 'sell_10', 1);
    trackQuest(user.id, 'sales_100k', sellPrice);
  }
  return { ok: true, balance: user.balance };
}

/** Plate combo uniqueness helper — is the plate sitting in an active lot */
function isListed(plateId: number): boolean {
  return db.prepare("SELECT 1 FROM market_listings WHERE plate_id = ? AND status = 'active'").get(plateId) !== undefined;
}

/** Flip the newest matching "kept" history row to "sold_later" */
function markHistorySold(userId: number, plate: PlateRow, store: GameStore = MAIN_STORE): void {
  store.markHistorySold(userId, plate);
}

export function sellBulk(
  user: UserRow,
  ids: number[],
  store: GameStore = MAIN_STORE,
): { ok: true; sold: number; total: number; balance: number } | { ok: false; error: string } {
  if (ids.length === 0) return { ok: false, error: 'Не выбрано ни одного номера' };
  const moneyMult = moneyMultiplier(getActiveBuffs(user.id, store), Date.now());
  const totalTx = db.transaction(() => {
    let total = 0;
    let sold = 0;
    const find = db.prepare(`SELECT * FROM ${store.t.plate} WHERE id = ? AND user_id = ?${store.scope}`);
    for (const id of ids) {
      const plate = find.get(id, user.id, ...store.scopeParams) as PlateRow | undefined;
      if (!plate || (store.market && isListed(plate.id))) continue;
      // income earned in the slot stays claimable
      freezePlateIncome(user, plate, store);
      db.prepare(`DELETE FROM ${store.t.plate} WHERE id = ?`).run(plate.id);
      total += Math.round(plate.price * moneyMult);
      sold++;
      markHistorySold(user.id, plate, store);
    }
    if (sold === 0) return { ok: false as const, error: 'Номера не найдены' };
    store.updateUser(user.id, { balanceDelta: total, totalSoldDelta: total });
    return { ok: true as const, sold, total };
  });
  const result = totalTx();
  if (!result.ok) return result;
  if (store.market) {
    trackQuest(user.id, 'sell', result.sold);
    trackQuest(user.id, 'sell_10', result.sold);
    trackQuest(user.id, 'sales_100k', result.total);
  }
  user.balance += result.total;
  user.total_sold += result.total;
  return { ok: true, sold: result.sold, total: result.total, balance: user.balance };
}

export function setEquip(
  user: UserRow,
  plateId: number,
  equip: boolean,
  store: GameStore = MAIN_STORE,
): { ok: true } | { ok: false; error: string } {
  const plate = db
    .prepare(`SELECT * FROM ${store.t.plate} WHERE id = ? AND user_id = ?${store.scope}`)
    .get(plateId, user.id, ...store.scopeParams) as PlateRow | undefined;
  if (!plate) return { ok: false, error: 'Номер не найден' };
  if (store.market && isListed(plate.id)) return { ok: false, error: 'Номер выставлен на рынок — сначала снимите лот' };
  const stats = computeStats(getUpgrades(user.id, store));
  // Unequipping into a full inventory is allowed: it creates no new plate,
  // the player just has to make room before the next spin
  if (equip) {
    const equippedCount = db
      .prepare(`SELECT COUNT(*) AS c FROM ${store.t.plate} WHERE user_id = ?${store.scope} AND equipped = 1`)
      .get(user.id, ...store.scopeParams) as { c: number };
    if (equippedCount.c >= stats.slots) return { ok: false, error: 'Все слоты заняты' };
  }
  if (!equip) {
    // unequip: the plate's earned income goes to the frozen pot
    freezePlateIncome(user, plate, store);
  }
  db.prepare(
    `UPDATE ${store.t.plate} SET equipped = ?, equipped_at = ? WHERE id = ?`,
  ).run(equip ? 1 : 0, equip ? Date.now() : null, plateId);
  if (equip && store.market) trackQuest(user.id, 'equip_plate', 1);
  return { ok: true };
}

export function collect(user: UserRow, store: GameStore = MAIN_STORE): { ok: true; collected: number; balance: number } {
  const pending = computePendingIncome(user, store);
  const now = Date.now();
  const tx = db.transaction(() => {
    store.updateUser(user.id, { balanceDelta: pending, lastCollectAt: now });
    // the frozen pot is paid out together with the equipped accrual
    db.prepare('UPDATE users SET frozen_income = 0 WHERE id = ?').run(user.id);
    user.frozen_income = 0;
  });
  tx();
  user.balance += pending;
  user.last_collect_at = now;
  if (store.market && pending > 0) {
    trackQuest(user.id, 'collect_income', 1);
    trackQuest(user.id, 'slots_200k', pending);
    trackQuest(user.id, 'slots_500k', pending);
  }
  return { ok: true, collected: pending, balance: user.balance };
}

export function buyUpgrade(
  user: UserRow,
  nodeId: string,
  store: GameStore = MAIN_STORE,
): { ok: true; purchased: string[]; balance: number } | { ok: false; error: string } {
  const node = UPGRADE_NODES_BY_ID[nodeId];
  if (!node) return { ok: false, error: 'Улучшение не найдено' };
  const purchased = getUpgrades(user.id, store);
  if (!canBuyNode(purchased, nodeId)) return { ok: false, error: 'Улучшение недоступно' };
  if (user.balance < node.cost) return { ok: false, error: 'Недостаточно средств' };
  const tx = db.transaction(() => {
    store.insertUpgrade(user.id, nodeId);
    store.updateUser(user.id, { balanceDelta: -node.cost });
  });
  tx();
  user.balance -= node.cost;
  if (store.market) trackQuest(user.id, 'buy_upgrade', 1);
  return { ok: true, purchased: [...purchased, nodeId], balance: user.balance };
}

export function getHistory(user: UserRow, limit = 50, store: GameStore = MAIN_STORE): HistoryItem[] {
  const rows = db
    .prepare(`SELECT * FROM ${store.t.spin} WHERE user_id = ?${store.scope} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(user.id, ...store.scopeParams, limit) as SpinRow[];
  return rows.map((r) => ({
    id: r.id,
    chars: r.chars,
    region: r.region,
    rarity: r.rarity,
    price: r.price,
    spent: r.spent,
    outcome: r.outcome as HistoryItem['outcome'],
    createdAt: r.created_at,
  }));
}

export function getLeaderboard(): LeaderboardEntry[] {
  const rows = db
    .prepare(
      `SELECT u.id, u.username, u.balance, COALESCE(SUM(p.price), 0) AS collectionValue
       FROM users u LEFT JOIN plates p ON p.user_id = u.id
       GROUP BY u.id
       ORDER BY u.balance DESC
       LIMIT 100`,
    )
    .all() as Array<{ id: number; username: string | null; balance: number; collectionValue: number }>;
  return rows.map((r, i) => ({
    rank: i + 1,
    userId: r.id,
    username: r.username ?? `Игрок ${r.id}`,
    balance: r.balance,
    collectionValue: r.collectionValue,
  }));
}

// ---------- Admin: player lookup & full progress reset ----------

const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@/, '');
}

/** Player summary by username (case-insensitive) for the reset confirmation */
export function findPlayerByUsername(rawUsername: string): AdminPlayerPreview | null {
  const username = normalizeUsername(rawUsername);
  if (!USERNAME_RE.test(username)) return null;
  const user = db
    .prepare('SELECT id, username, balance, total_sold FROM users WHERE LOWER(username) = LOWER(?)')
    .get(username) as { id: number; username: string; balance: number; total_sold: number } | undefined;
  if (!user) return null;
  const spins = getSpinsCount(user.id);
  const plates = (db.prepare('SELECT COUNT(*) AS c FROM plates WHERE user_id = ?').get(user.id) as { c: number }).c;
  return {
    id: user.id,
    username: user.username,
    balance: user.balance,
    totalSold: user.total_sold,
    spins,
    plates,
  };
}

/** Wipe ALL player progress: plates, listings, spins, upgrades, items, buffs,
 *  daily cycle — balance back to the starting amount. The user row itself
 *  (tg_id, username) stays so the player can start over */
export function resetPlayerProgress(rawUsername: string): { ok: true; result: AdminResetResult } | { ok: false; error: string } {
  const username = normalizeUsername(rawUsername);
  const user = db
    .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)')
    .get(username) as UserRow | undefined;
  if (!user) return { ok: false, error: 'Игрок с таким юзернеймом не найден' };

  const tx = db.transaction(() => {
    const removedPlates = (db.prepare('SELECT COUNT(*) AS c FROM plates WHERE user_id = ?').get(user.id) as { c: number }).c;
    const removedSpins = getSpinsCount(user.id);
    // Active listings cascade away with their plates; drop sold rows explicitly
    db.prepare('DELETE FROM market_listings WHERE seller_id = ?').run(user.id);
    db.prepare('DELETE FROM plates WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM spins WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM items WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM buffs WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM upgrades WHERE user_id = ?').run(user.id);
    // subscription tasks become claimable again — but only via the manual press
    db.prepare('DELETE FROM task_rewards WHERE user_id = ?').run(user.id);
    // battle pass: XP, premium, quests, claims — all of it
    db.prepare('DELETE FROM quest_progress WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM pass_claims WHERE user_id = ?').run(user.id);
    db.prepare(
      `UPDATE users SET balance = ?, total_sold = 0, last_collect_at = ?, last_spin_at = NULL,
       daily_streak = 0, daily_last_claim = NULL, tutorial_done = 0, tutorial_step = 0,
       pass_xp = 0, pass_premium_pass_id = NULL, streak_days = 0, last_active_date = NULL,
       pass_seen_pass_id = NULL, wheel_spins = 0, spins_since_captcha = 0, captcha_solved_at = NULL,
       frozen_income = 0 WHERE id = ?`,
    ).run(START_BALANCE, Date.now(), user.id);
    return { username: user.username ?? username, clearedBalance: user.balance, removedPlates, removedSpins };
  });
  return { ok: true, result: tx() };
}

/** Wipe ALL players' main-mode progress in one shot: balances, plates, spins,
 *  upgrades, items, buffs, listings, promo redemptions, quests, pass claims,
 *  and the pass itself (active + drafts + rewards) — the section shows the
 *  «next pass soon» placeholder afterwards. Keeps: accounts, promo CODES,
 *  discounts, support chats. Destructive */
export function resetAllPlayersProgress(): { ok: true; players: number } {
  const players = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM market_listings').run();
    db.prepare('DELETE FROM plates').run();
    db.prepare('DELETE FROM spins').run();
    db.prepare('DELETE FROM items').run();
    db.prepare('DELETE FROM buffs').run();
    db.prepare('DELETE FROM upgrades').run();
    db.prepare('DELETE FROM task_rewards').run();
    db.prepare('DELETE FROM promo_redeems').run();
    db.prepare('DELETE FROM quest_progress').run();
    db.prepare('DELETE FROM pass_claims').run();
    db.prepare('DELETE FROM pass_rewards').run();
    db.prepare('DELETE FROM passes').run();
    db.prepare('DELETE FROM captcha_challenges').run();
    db.prepare(
      `UPDATE users SET balance = ?, total_sold = 0, last_collect_at = ?, last_spin_at = NULL,
       daily_streak = 0, daily_last_claim = NULL, tutorial_done = 0, tutorial_step = 0,
       pass_xp = 0, pass_premium_pass_id = NULL, streak_days = 0, last_active_date = NULL,
       pass_seen_pass_id = NULL, wheel_spins = 0, spins_since_captcha = 0, captcha_solved_at = NULL,
       frozen_income = 0`,
    ).run(START_BALANCE, Date.now());
  });
  tx();
  return { ok: true, players };
}
