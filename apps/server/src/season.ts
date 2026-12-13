/** Season mode: parallel economy with its own lifecycle, prizes and admin.
 *  Spec: docs/superpowers/specs/2026-12-13-season-mode-design.md */
import {
  seasonTopCompare,
  type SeasonGameState,
  type SeasonInfo,
  type SeasonLeaderboardEntry,
  type SeasonPrizeInfo,
  type SeasonPublicInfo,
  type SeasonTier,
  type ShopItemId,
} from '@burnomer/shared';
import { db, type SeasonRow, type SeasonUserRow, type UserRow } from './db/index.js';
import { getState, grantItem, type GameStore } from './game.js';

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

/** JOIN projection into SeasonUserRow: `id` = users.id; daily_* are
 *  placeholders (seasons have no dailies). Never cast raw season_users rows */
const SEASON_USER_SELECT = `SELECT su.user_id AS id, su.balance, su.total_sold, su.last_collect_at, su.last_spin_at,
       su.balance_updated_at, su.created_at, u.tg_id, u.username,
       0 AS daily_streak, NULL AS daily_last_claim
FROM season_users su JOIN users u ON u.id = su.user_id
WHERE su.season_id = ? AND su.user_id = ?`;

/** Lazy-create the season profile (stars/balance start at SEASON_START_BALANCE) */
export function getSeasonUserById(userId: number, season: SeasonRow): SeasonUserRow | null {
  const existing = db.prepare(SEASON_USER_SELECT).get(season.id, userId) as SeasonUserRow | undefined;
  if (existing) return existing;
  const now = Date.now();
  db.prepare(
    `INSERT OR IGNORE INTO season_users (season_id, user_id, balance, last_collect_at, balance_updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(season.id, userId, SEASON_START_BALANCE, now, now, now);
  return db.prepare(SEASON_USER_SELECT).get(season.id, userId) as SeasonUserRow | null;
}

export function getSeasonUser(user: UserRow, season: SeasonRow): SeasonUserRow | null {
  return getSeasonUserById(user.id, season);
}

// ---------- player-facing season state ----------

export function seasonLeaderboard(seasonId: number): SeasonLeaderboardEntry[] {
  const rows = db
    .prepare(
      `SELECT su.user_id AS userId, u.username, su.balance, su.balance_updated_at AS balanceUpdatedAt
       FROM season_users su JOIN users u ON u.id = su.user_id
       WHERE su.season_id = ?`,
    )
    .all(seasonId) as Array<{ userId: number; username: string | null; balance: number; balanceUpdatedAt: number }>;
  const sorted = rows.sort(seasonTopCompare).slice(0, 20);
  const prizeName = (place: number): string | null => seasonPrizes(seasonId).find((p) => p.tier === place)?.giftName ?? null;
  return sorted.map((r, i) => ({
    rank: i + 1,
    userId: r.userId,
    username: r.username ?? `Игрок ${r.userId}`,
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
