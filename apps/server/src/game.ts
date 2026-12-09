import { randomBytes } from 'node:crypto';
import {
  SPIN_COST,
  computeStats,
  generatePlate,
  randomRolls,
  plateIncomePerHour,
  UPGRADE_NODES_BY_ID,
  canBuyNode,
  type GameState,
  type PublicPlate,
  type PublicUser,
  type SpinResult,
  type LeaderboardEntry,
  type Rarity,
} from '@burnomer/shared';
import { db, type PlateRow, type UserRow } from './db/index.js';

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
  };
}

export function getUpgrades(userId: number): string[] {
  const rows = db.prepare('SELECT node_id FROM upgrades WHERE user_id = ?').all(userId) as Array<{ node_id: string }>;
  return rows.map((r) => r.node_id);
}

export function getState(user: UserRow): GameState {
  const purchased = getUpgrades(user.id);
  const stats = computeStats(purchased);
  const inventory = db
    .prepare('SELECT * FROM plates WHERE user_id = ? AND equipped = 0 ORDER BY created_at DESC')
    .all(user.id) as PlateRow[];
  const equipped = db
    .prepare('SELECT * FROM plates WHERE user_id = ? AND equipped = 1 ORDER BY created_at DESC')
    .all(user.id) as PlateRow[];
  const publicUser: PublicUser = {
    id: user.id,
    tgId: user.tg_id,
    username: user.username,
    balance: user.balance,
    pendingIncome: computePendingIncome(user),
    stats,
    totalSold: user.total_sold,
  };
  return {
    user: publicUser,
    inventory: inventory.map(toPublicPlate),
    equipped: equipped.map(toPublicPlate),
    upgrades: purchased,
    lastSpinAt: user.last_spin_at,
  };
}

export function rollPlate(luck: number) {
  return generatePlate(luck, randomRolls({ next: rngNext }));
}

const AUTO_SELL_RARITIES: Rarity[] = ['common', 'uncommon', 'rare'];

export function spin(user: UserRow, count: number): { ok: true; result: SpinResult } | { ok: false; error: string } {
  const stats = computeStats(getUpgrades(user.id));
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
  const insert = db.prepare(
    'INSERT INTO plates (user_id, chars, region, rarity, quality, price, equipped, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
  );

  for (let i = 0; i < count; i++) {
    const plate = rollPlate(stats.luck);
    if (stats.autoSell && AUTO_SELL_RARITIES.includes(plate.rarity)) {
      balance += plate.price;
      spins.push({ plate, autoSold: true, plateId: null });
    } else {
      const info = insert.run(user.id, plate.chars, plate.region, plate.rarity, plate.quality, plate.price, now);
      spins.push({ plate, autoSold: false, plateId: Number(info.lastInsertRowid) });
    }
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
  });
  sell();
  user.balance += plate.price;
  user.total_sold += plate.price;
  return { ok: true, balance: user.balance };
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
