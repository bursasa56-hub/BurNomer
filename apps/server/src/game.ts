import { randomBytes } from 'node:crypto';
import {
  SPIN_COST,
  MAX_MULTI_SPIN,
  computeStats,
  generatePlate,
  randomRolls,
  plateIncomePerHour,
  UPGRADE_NODES_BY_ID,
  canBuyNode,
  DAILY_REWARDS,
  dailyDateKey,
  dailyDayToClaim,
  dailyStateFor,
  type GameState,
  type PublicPlate,
  type PublicUser,
  type SpinResult,
  type LeaderboardEntry,
  type HistoryItem,
} from '@burnomer/shared';
import { db, type PlateRow, type UserRow, type SpinRow } from './db/index.js';
import { broadcastRarePlate } from './notify.js';

function rngNext(): number {
  return randomBytes(4).readUInt32LE(0) / 0x1_0000_0000;
}

export function computePendingIncome(user: UserRow): number {
  const elapsedHours = Math.max(0, (Date.now() - user.last_collect_at) / 3_600_000);
  const equipped = db
    .prepare('SELECT price FROM plates WHERE user_id = ? AND equipped = 1')
    .all(user.id) as Array<{ price: number }>;
  const perHour = equipped.reduce((sum, p) => sum + plateIncomePerHour(p.price), 0);
  return Math.floor(perHour * elapsedHours);
}

function toPublicPlate(row: PlateRow): PublicPlate {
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

function getSpinsCount(userId: number): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM spins WHERE user_id = ?').get(userId) as { c: number };
  return row.c;
}

function levelFromSpins(spins: number): number {
  return Math.floor(spins / 50) + 1;
}

export function getDailyState(user: UserRow) {
  return dailyStateFor(user.daily_last_claim, Date.now(), user.daily_streak);
}

/** Claim today's daily login reward (once per calendar day) */
export function claimDaily(
  user: UserRow,
): { ok: true; reward: number; day: number; balance: number } | { ok: false; error: string } {
  const now = Date.now();
  const day = dailyDayToClaim(
    user.daily_last_claim === null ? null : dailyDateKey(user.daily_last_claim),
    dailyDateKey(now),
    user.daily_streak,
  );
  if (day === null) return { ok: false, error: 'Награда за сегодня уже получена' };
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
  const stats = computeStats(purchased);
  // TEMP: all multi-spins available for everyone during testing.
  // To revert: delete the line below here and in spin().
  stats.maxSpins = MAX_MULTI_SPIN;
  const inventory = db
    .prepare('SELECT * FROM plates WHERE user_id = ? AND equipped = 0 ORDER BY created_at DESC')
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
  };
  return {
    user: publicUser,
    inventory: inventory.map(toPublicPlate),
    equipped: equipped.map(toPublicPlate),
    upgrades: purchased,
    lastSpinAt: user.last_spin_at,
    daily: getDailyState(user),
  };
}

export function rollPlate(luck: number) {
  return generatePlate(luck, randomRolls({ next: rngNext }));
}

export function spin(user: UserRow, count: number): { ok: true; result: SpinResult } | { ok: false; error: string } {
  const purchased = getUpgrades(user.id);
  const stats = computeStats(purchased);
  // TEMP: all multi-spins available for everyone during testing
  stats.maxSpins = MAX_MULTI_SPIN;
  if (count < 1 || count > stats.maxSpins) {
    return { ok: false, error: `Можно крутить от 1 до ${stats.maxSpins} за раз` };
  }
  const now = Date.now();
  if (user.last_spin_at !== null && now - user.last_spin_at < stats.cooldownMs) {
    return { ok: false, error: 'Кулдаун ещё не прошёл' };
  }
  const cost = SPIN_COST * count;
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

  for (let i = 0; i < count; i++) {
    const plate = rollPlate(stats.luck);
    const info = insertPlate.run(user.id, plate.chars, plate.region, plate.rarity, plate.quality, plate.price, now);
    spins.push({ plate, plateId: Number(info.lastInsertRowid) });
    insertSpin.run(user.id, plate.chars, plate.region, plate.rarity, plate.price, SPIN_COST, 'kept', now);
    broadcastRarePlate(user.username, user.tg_id, plate);
  }

  db.prepare('UPDATE users SET balance = ?, last_spin_at = ? WHERE id = ?').run(balance, now, user.id);
  user.balance = balance;
  user.last_spin_at = now;
  return { ok: true, result: { spins, balance, lastSpinAt: now } };
}

export function sellPlate(user: UserRow, plateId: number): { ok: true; balance: number } | { ok: false; error: string } {
  const plate = db
    .prepare('SELECT * FROM plates WHERE id = ? AND user_id = ?')
    .get(plateId, user.id) as PlateRow | undefined;
  if (!plate) return { ok: false, error: 'Номер не найден' };
  const sell = db.transaction(() => {
    db.prepare('DELETE FROM plates WHERE id = ?').run(plate.id);
    db.prepare('UPDATE users SET balance = balance + ?, total_sold = total_sold + ? WHERE id = ?').run(
      plate.price,
      plate.price,
      user.id,
    );
    // Mark the matching history row as sold so the earned stats stay true
    markHistorySold(user.id, plate);
  });
  sell();
  user.balance += plate.price;
  user.total_sold += plate.price;
  return { ok: true, balance: user.balance };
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
  const totalTx = db.transaction(() => {
    let total = 0;
    let sold = 0;
    const find = db.prepare('SELECT * FROM plates WHERE id = ? AND user_id = ?');
    for (const id of ids) {
      const plate = find.get(id) as PlateRow | undefined;
      if (!plate) continue;
      db.prepare('DELETE FROM plates WHERE id = ?').run(plate.id);
      total += plate.price;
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
  const stats = computeStats(getUpgrades(user.id));
  if (equip) {
    const equippedCount = db
      .prepare('SELECT COUNT(*) AS c FROM plates WHERE user_id = ? AND equipped = 1')
      .get(user.id) as { c: number };
    if (equippedCount.c >= stats.slots) return { ok: false, error: 'Все слоты заняты' };
  }
  db.prepare('UPDATE plates SET equipped = ? WHERE id = ?').run(equip ? 1 : 0, plateId);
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
