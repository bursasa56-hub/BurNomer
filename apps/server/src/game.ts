import { randomBytes } from 'node:crypto';
import {
  SPIN_COST,
  START_BALANCE,
  computeStats,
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
  moneyMultiplier,
  activeBuffs,
  generateGuaranteedPlate,
  guaranteeRarityOf,
  rollBestPlate,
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
import { broadcastRarePlate } from './notify.js';
import { config } from './config.js';

function rngNext(): number {
  return randomBytes(4).readUInt32LE(0) / 0x1_0000_0000;
}

export function computePendingIncome(user: UserRow): number {
  const now = Date.now();
  const buffs = getActiveBuffs(user.id);
  const money = buffs.find((b) => b.category === 'money');
  const moneyStart = money ? Math.max(money.startedAt ?? now, user.last_collect_at) : null;
  const equipped = db
    .prepare('SELECT price, equipped_at FROM plates WHERE user_id = ? AND equipped = 1')
    .all(user.id) as Array<{ price: number; equipped_at: number | null }>;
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
  return Math.floor(total);
}

export function getOwnedItems(userId: number): OwnedItem[] {
  const rows = db
    .prepare('SELECT item_id, qty FROM items WHERE user_id = ? AND qty > 0')
    .all(userId) as ItemRow[];
  return rows.map((r) => ({ itemId: r.item_id as ShopItemId, qty: r.qty }));
}

export function getActiveBuffs(userId: number): ActiveBuff[] {
  const rows = db
    .prepare('SELECT category, item_id, value, expires_at, started_at FROM buffs WHERE user_id = ?')
    .all(userId) as BuffRow[];
  return rows.map((r) => ({
    itemId: r.item_id as ShopItemId,
    category: r.category as ActiveBuff['category'],
    value: r.value,
    expiresAt: r.expires_at,
    startedAt: r.started_at,
  }));
}

/** Add freshly paid items to the inventory (payment webhook / dev buy) */
export function grantItem(userId: number, itemId: ShopItemId, qty = 1): void {
  if (!SHOP_ITEMS[itemId]) throw new Error(`Unknown shop item: ${itemId}`);
  db.prepare(
    `INSERT INTO items (user_id, item_id, qty) VALUES (?, ?, ?)
     ON CONFLICT(user_id, item_id) DO UPDATE SET qty = qty + excluded.qty`,
  ).run(userId, itemId, qty);
}

export function activateItem(
  user: UserRow,
  itemId: ShopItemId,
): { ok: true; buffs: ActiveBuff[]; items: OwnedItem[] } | { ok: false; error: string } {
  const item = SHOP_ITEMS[itemId];
  if (!item) return { ok: false, error: 'Предмет не найден' };
  const check = canActivate(getOwnedItems(user.id), getActiveBuffs(user.id), itemId, Date.now());
  if (!check.ok) return check;
  const now = Date.now();
  const expiresAt = item.durationMs === null ? null : now + item.durationMs;
  const tx = db.transaction(() => {
    db.prepare('UPDATE items SET qty = qty - 1 WHERE user_id = ? AND item_id = ?').run(user.id, itemId);
    db.prepare('DELETE FROM items WHERE user_id = ? AND item_id = ? AND qty <= 0').run(user.id, itemId);
    db.prepare(
      `INSERT INTO buffs (user_id, category, item_id, value, expires_at, started_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, category) DO UPDATE SET
         item_id = excluded.item_id, value = excluded.value, expires_at = excluded.expires_at, started_at = excluded.started_at`,
    ).run(user.id, item.category, itemId, item.value, expiresAt, now);
  });
  tx();
  return { ok: true, buffs: getActiveBuffs(user.id), items: getOwnedItems(user.id) };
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

export function getUpgrades(userId: number): string[] {
  const rows = db.prepare('SELECT node_id FROM upgrades WHERE user_id = ?').all(userId) as Array<{ node_id: string }>;
  return [...new Set(rows.map((r) => LEGACY_NODE_IDS[r.node_id] ?? r.node_id))];
}

export function getSpinsCount(userId: number): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM spins WHERE user_id = ?').get(userId) as { c: number };
  return row.c;
}

export function levelFromSpins(spins: number): number {
  return Math.floor(spins / 50) + 1;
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

export function getState(user: UserRow): GameState {
  const purchased = getUpgrades(user.id);
  const buffs = getActiveBuffs(user.id);
  const stats = effectiveStats(computeStats(purchased), buffs, Date.now());
  const inventory = db
    .prepare(
      `SELECT * FROM plates WHERE user_id = ? AND equipped = 0
       AND id NOT IN (SELECT plate_id FROM market_listings WHERE status = 'active')
       ORDER BY created_at DESC`,
    )
    .all(user.id) as PlateRow[];
  const equipped = db
    .prepare('SELECT * FROM plates WHERE user_id = ? AND equipped = 1 ORDER BY created_at DESC')
    .all(user.id) as PlateRow[];
  const spins = getSpinsCount(user.id);
  const publicUser: PublicUser = {
    id: user.id,
    tgId: user.tg_id,
    username: user.username,
    balance: user.balance,
    pendingIncome: computePendingIncome(user),
    stats,
    totalSold: user.total_sold,
    spins,
    level: levelFromSpins(spins),
    isAdmin: user.tg_id === config.adminTgId,
  };
  return {
    user: publicUser,
    inventory: inventory.map(toPublicPlate),
    equipped: equipped.map(toPublicPlate),
    upgrades: purchased,
    lastSpinAt: user.last_spin_at,
    daily: getDailyState(user),
    items: getOwnedItems(user.id),
    buffs,
    devMode: config.devMode,
  };
}

export function rollPlate(luck: number) {
  return rollBestPlate(luck, { next: rngNext });
}

export function spin(user: UserRow, count: number): { ok: true; result: SpinResult } | { ok: false; error: string } {
  const purchased = getUpgrades(user.id);
  const buffs = getActiveBuffs(user.id);
  const now = Date.now();
  const stats = effectiveStats(computeStats(purchased), buffs, now);
  if (count < 1 || count > stats.maxSpins) {
    return { ok: false, error: `Можно крутить от 1 до ${stats.maxSpins} за раз` };
  }
  const guarantee = activeBuffs(buffs, now).find((b) => b.category === 'guarantee');
  if (guarantee && count !== 1) {
    return { ok: false, error: 'Гарантированный номер выпадает только при одиночной крутке' };
  }
  if (user.last_spin_at !== null && now - user.last_spin_at < stats.cooldownMs) {
    return { ok: false, error: 'Кулдаун ещё не прошёл' };
  }
  const cost = guarantee ? 0 : SPIN_COST * count;
  if (user.balance < cost) {
    return { ok: false, error: 'Недостаточно средств' };
  }

  let balance = user.balance - cost;
  const spins: SpinResult['spins'] = [];
  const insertPlate = db.prepare(
    'INSERT INTO plates (user_id, chars, region, rarity, quality, price, equipped, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
  );
  const insertSpin = db.prepare(
    'INSERT INTO spins (user_id, chars, region, rarity, price, spent, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );

  const comboTaken = db.prepare('SELECT 1 FROM plates WHERE chars = ? AND region = ? LIMIT 1');

  /** Every live plate combination is unique across the game: re-roll until we
   *  hit a combo nobody owns. Selling to the system frees the combo again.
   *  Space is ~96M combinations so collisions are rare */
  const rollUnique = (freeGuaranteed: boolean): GeneratedPlate => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const plate = freeGuaranteed
        ? generateGuaranteedPlate(guaranteeRarityOf(guarantee!.itemId)!, stats.luck, { next: rngNext })
        : rollPlate(stats.luck);
      if (!comboTaken.get(plate.chars, plate.region)) return plate;
    }
    return rollPlate(stats.luck);
  };

  const doSpin = db.transaction(() => {
    if (guarantee) {
      db.prepare('DELETE FROM buffs WHERE user_id = ? AND category = ?').run(user.id, 'guarantee');
    }
    for (let i = 0; i < count; i++) {
      const freeGuaranteed = guarantee !== undefined && i === 0;
      const plate = rollUnique(freeGuaranteed);
      const info = insertPlate.run(user.id, plate.chars, plate.region, plate.rarity, plate.quality, plate.price, now);
      spins.push({ plate, plateId: Number(info.lastInsertRowid) });
      insertSpin.run(user.id, plate.chars, plate.region, plate.rarity, plate.price, freeGuaranteed ? 0 : SPIN_COST, 'kept', now);
      // announce only after the player's reel animation is over, not instantly
      const plateInfo = plate;
      setTimeout(() => broadcastRarePlate(user.username, user.tg_id, plateInfo), stats.cooldownMs);
    }
    db.prepare('UPDATE users SET balance = ?, last_spin_at = ? WHERE id = ?').run(balance, now, user.id);
  });
  doSpin();

  user.balance = balance;
  user.last_spin_at = now;
  return { ok: true, result: { spins, balance, lastSpinAt: now } };
}

export function sellPlate(user: UserRow, plateId: number): { ok: true; balance: number } | { ok: false; error: string } {
  const plate = db
    .prepare('SELECT * FROM plates WHERE id = ? AND user_id = ?')
    .get(plateId, user.id) as PlateRow | undefined;
  if (!plate) return { ok: false, error: 'Номер не найден' };
  if (isListed(plate.id)) return { ok: false, error: 'Номер выставлен на рынок — сначала снимите лот' };
  const moneyMult = moneyMultiplier(getActiveBuffs(user.id), Date.now());
  const sellPrice = Math.round(plate.price * moneyMult);
  const sell = db.transaction(() => {
    db.prepare('DELETE FROM plates WHERE id = ?').run(plate.id);
    db.prepare('UPDATE users SET balance = balance + ?, total_sold = total_sold + ? WHERE id = ?').run(
      sellPrice,
      sellPrice,
      user.id,
    );
    // Mark the matching history row as sold so the earned stats stay true
    markHistorySold(user.id, plate);
  });
  sell();
  user.balance += sellPrice;
  user.total_sold += sellPrice;
  return { ok: true, balance: user.balance };
}

/** Plate combo uniqueness helper — is the plate sitting in an active lot */
function isListed(plateId: number): boolean {
  return db.prepare("SELECT 1 FROM market_listings WHERE plate_id = ? AND status = 'active'").get(plateId) !== undefined;
}

/** Flip the newest matching "kept" history row to "sold_later" */
function markHistorySold(userId: number, plate: PlateRow): void {
  db.prepare(
    `UPDATE spins SET outcome = 'sold_later'
     WHERE id = (
       SELECT id FROM spins
       WHERE user_id = ? AND chars = ? AND region = ? AND price = ? AND outcome = 'kept'
       ORDER BY id DESC LIMIT 1
     )`,
  ).run(userId, plate.chars, plate.region, plate.price);
}

export function sellBulk(
  user: UserRow,
  ids: number[],
): { ok: true; sold: number; total: number; balance: number } | { ok: false; error: string } {
  if (ids.length === 0) return { ok: false, error: 'Не выбрано ни одного номера' };
  const moneyMult = moneyMultiplier(getActiveBuffs(user.id), Date.now());
  const totalTx = db.transaction(() => {
    let total = 0;
    let sold = 0;
    const find = db.prepare('SELECT * FROM plates WHERE id = ? AND user_id = ?');
    for (const id of ids) {
      const plate = find.get(id, user.id) as PlateRow | undefined;
      if (!plate || isListed(plate.id)) continue;
      db.prepare('DELETE FROM plates WHERE id = ?').run(plate.id);
      total += Math.round(plate.price * moneyMult);
      sold++;
      markHistorySold(user.id, plate);
    }
    if (sold === 0) return { ok: false as const, error: 'Номера не найдены' };
    db.prepare('UPDATE users SET balance = balance + ?, total_sold = total_sold + ? WHERE id = ?').run(
      total,
      total,
      user.id,
    );
    return { ok: true as const, sold, total };
  });
  const result = totalTx();
  if (!result.ok) return result;
  user.balance += result.total;
  user.total_sold += result.total;
  return { ok: true, sold: result.sold, total: result.total, balance: user.balance };
}

export function setEquip(user: UserRow, plateId: number, equip: boolean): { ok: true } | { ok: false; error: string } {
  const plate = db
    .prepare('SELECT * FROM plates WHERE id = ? AND user_id = ?')
    .get(plateId, user.id) as PlateRow | undefined;
  if (!plate) return { ok: false, error: 'Номер не найден' };
  if (isListed(plate.id)) return { ok: false, error: 'Номер выставлен на рынок — сначала снимите лот' };
  const stats = computeStats(getUpgrades(user.id));
  if (equip) {
    const equippedCount = db
      .prepare('SELECT COUNT(*) AS c FROM plates WHERE user_id = ? AND equipped = 1')
      .get(user.id) as { c: number };
    if (equippedCount.c >= stats.slots) return { ok: false, error: 'Все слоты заняты' };
  }
  db.prepare(
    'UPDATE plates SET equipped = ?, equipped_at = ? WHERE id = ?',
  ).run(equip ? 1 : 0, equip ? Date.now() : null, plateId);
  return { ok: true };
}

export function collect(user: UserRow): { ok: true; collected: number; balance: number } {
  const pending = computePendingIncome(user);
  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET balance = balance + ?, last_collect_at = ? WHERE id = ?').run(pending, now, user.id);
  });
  tx();
  user.balance += pending;
  user.last_collect_at = now;
  return { ok: true, collected: pending, balance: user.balance };
}

export function buyUpgrade(
  user: UserRow,
  nodeId: string,
): { ok: true; purchased: string[]; balance: number } | { ok: false; error: string } {
  const node = UPGRADE_NODES_BY_ID[nodeId];
  if (!node) return { ok: false, error: 'Улучшение не найдено' };
  const purchased = getUpgrades(user.id);
  if (!canBuyNode(purchased, nodeId)) return { ok: false, error: 'Улучшение недоступно' };
  if (user.balance < node.cost) return { ok: false, error: 'Недостаточно средств' };
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO upgrades (user_id, node_id) VALUES (?, ?)').run(user.id, nodeId);
    db.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(node.cost, user.id);
  });
  tx();
  user.balance -= node.cost;
  return { ok: true, purchased: [...purchased, nodeId], balance: user.balance };
}

export function getHistory(user: UserRow, limit = 50): HistoryItem[] {
  const rows = db
    .prepare('SELECT * FROM spins WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(user.id, limit) as SpinRow[];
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
       LIMIT 20`,
    )
    .all() as Array<{ id: number; username: string | null; balance: number; collectionValue: number }>;
  return rows.map((r, i) => ({
    rank: i + 1,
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
    db.prepare(
      `UPDATE users SET balance = ?, total_sold = 0, last_collect_at = ?, last_spin_at = NULL,
       daily_streak = 0, daily_last_claim = NULL WHERE id = ?`,
    ).run(START_BALANCE, Date.now(), user.id);
    return { username: user.username ?? username, clearedBalance: user.balance, removedPlates, removedSpins };
  });
  return { ok: true, result: tx() };
}
