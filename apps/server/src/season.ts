/** Season mode: parallel economy with its own lifecycle, prizes and admin.
 *  Spec: docs/superpowers/specs/2026-12-13-season-mode-design.md */
import {
  formatMoney,
  seasonTopCompare,
  type OwnerGiftInfo,
  type SeasonAdminPlayerPreview,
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
  type ShopItemId,
} from '@burnomer/shared';
import { db, type SeasonGiftRow, type SeasonRow, type SeasonUserRow, type SeasonWinnerDBRow, type UserRow } from './db/index.js';
import { MAIN_STORE, getSpinsCount, getState, grantItem, type GameStore } from './game.js';
import { broadcastSeasonStart, broadcastText, getBot } from './notify.js';
import { notifyOwner, transferSeasonGift } from './seasonGifts.js';
import { config } from './config.js';

export const SEASON_START_BALANCE = 25_000;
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
    startBalance: SEASON_START_BALANCE,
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
      if (p.lastFreeSpinAt !== undefined) { sets.push('last_free_spin_at = ?'); vals.push(p.lastFreeSpinAt); }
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
 *  placeholders (seasons have no dailies). The tutorial / intro flags are
 *  account-level and MUST be selected here — a season state without them
 *  reported «tutorial not done» and restarted the tutorial on every mode switch.
 *  Never cast raw season_users rows */
const SEASON_USER_SELECT = `SELECT su.user_id AS id, su.balance, su.total_sold, su.last_collect_at, su.last_spin_at,
       su.last_free_spin_at, su.balance_updated_at, su.created_at, u.tg_id, u.username,
       u.tutorial_done, u.tutorial_step, u.season_intro_seen, u.season_intro_season, u.captcha_solved_at, u.spins_since_captcha,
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
  // Shared level: main-mode spins + rozgrysh spins
  const levelSpins = getSpinsCount(su.id, MAIN_STORE) + getSpinsCount(su.id, store);
  const state = getState(su, store, { levelSpins });
  return { season: seasonInfoOf(season), state: { ...state, season: seasonInfoOf(season) } };
}

/** Rozgrysh spin count for a player (shared-level accounting) */
export function getSeasonSpinsCount(userId: number, seasonId: number): number {
  return (
    db.prepare('SELECT COUNT(*) AS c FROM season_spins WHERE season_id = ? AND user_id = ?').get(seasonId, userId) as {
      c: number;
    }
  ).c;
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

// ---------- lifecycle: start / reminder / finish ----------

const CLICKER_WARNING = '⛔ <b>Автокликеры запрещены — аккаунт будет обнулён.</b>';

/** Telegram HTML mode: escape & < > in user/admin-supplied strings */
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Telegram HTML link to the NFT gift page (t.me/nft/<name>) */
export function nftAnchor(name: string): string {
  return `<a href="https://t.me/nft/${encodeURIComponent(name)}">NFT «${esc(name)}»</a>`;
}

function formatPrizes(info: SeasonInfo): string {
  const medals = ['🥇', '🥈', '🥉'] as const;
  return info.prizes
    .map((p, i) => `${medals[i]} ${p.giftName ? nftAnchor(p.giftName) : 'приз не предусмотрен'}`)
    .join('\n');
}

function daysLeftText(endsAt: number): string {
  const until = new Date(endsAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return `Итоги — ${until} МСК`;
}

export function startSeason(durationDays: number): { ok: true; season: SeasonRow } | { ok: false; error: string } {
  if (!SEASON_DURATION_OPTIONS.includes(durationDays)) {
    return { ok: false, error: `Длительность: ${SEASON_DURATION_OPTIONS.join('/')} дней` };
  }
  if (getActiveSeason()) return { ok: false, error: 'Розыгрыш уже идёт — сначала заверши его' };
  const now = Date.now();
  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO seasons (name, status, duration_days, starts_at, ends_at, created_at) VALUES (?, 'active', ?, ?, ?, ?)`,
      )
      .run('Розыгрыш', durationDays, now, now + durationDays * 86_400_000, now);
    const id = Number(info.lastInsertRowid);
    db.prepare('UPDATE seasons SET name = ? WHERE id = ?').run(`Розыгрыш ${id}`, id);
    // Bind pre-start prize reservations (season_id NULL) to the new season
    db.prepare(`UPDATE season_gifts SET season_id = ? WHERE status = 'assigned' AND tier IS NOT NULL AND season_id IS NULL`).run(id);
    return id;
  });
  const id = tx();
  const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(id) as SeasonRow;
  const info = seasonInfoOf(season);
  void broadcastSeasonStart(
    [
      '🎁 <b>Розыгрыш NFT — старт!</b>',
      '',
      `У всех участников — ${formatMoney(SEASON_START_BALANCE)} и чистый лист: рынка и ежедневных бонусов нет.`,
      'Наращивай баланс — топ-3 заберут призы:',
      '',
      formatPrizes(info),
      '',
      `⏳ ${daysLeftText(info.endsAt)}`,
      '',
      CLICKER_WARNING,
    ].join('\n'),
    true,
  ).catch((e) => console.error('[season] start broadcast failed:', e instanceof Error ? e.message : e));
  return { ok: true, season };
}

type SeasonWinnerDBRowPlus = SeasonWinnerDBRow & { gift_name: string | null };

export function seasonHistory(): SeasonHistoryEntry[] {
  const rows = db.prepare('SELECT * FROM seasons ORDER BY id DESC LIMIT 50').all() as SeasonRow[];
  const winners = db
    .prepare(
      `SELECT w.*, g.name AS gift_name FROM season_winners w
       LEFT JOIN season_gifts g ON g.gift_id = w.gift_id
       ORDER BY w.season_id DESC, w.place ASC`,
    )
    .all() as Array<SeasonWinnerDBRowPlus>;
  const countParticipants = db.prepare('SELECT COUNT(*) AS c FROM season_users WHERE season_id = ?');
  return rows.map((s) => {
    const participants = (countParticipants.get(s.id) as { c: number }).c;
    return {
      id: s.id,
      name: s.name,
      status: s.status,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      finishedAt: s.finished_at,
      participants,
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
    };
  });
}

/** Delete the selected finished seasons. All season_* tables cascade on the
 *  seasons row. A prize nobody won (fewer participants than tiers) goes back
 *  to the warehouse; sent / failed gift records keep their history, detached
 *  from the season. Returns how many seasons were removed */
function removeFinishedSeasons(where: string, params: unknown[]): number {
  const tx = db.transaction((): number => {
    const ids = (
      db.prepare(`SELECT id FROM seasons WHERE status = 'finished' AND ${where}`).all(...params) as Array<{ id: number }>
    ).map((r) => r.id);
    for (const id of ids) {
      db.prepare("UPDATE season_gifts SET status = 'in_warehouse' WHERE season_id = ? AND status = 'assigned'").run(id);
      db.prepare('UPDATE season_gifts SET season_id = NULL, tier = NULL WHERE season_id = ?').run(id);
      db.prepare('DELETE FROM seasons WHERE id = ?').run(id);
    }
    // The numbering follows the visible history: AUTOINCREMENT keeps dead ids
    // in sqlite_sequence, so after a wipe the counter is pulled back to the
    // highest remaining id — the next raffle becomes №1 again
    const maxId = (db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM seasons').get() as { m: number }).m;
    if (maxId === 0) {
      db.prepare("DELETE FROM sqlite_sequence WHERE name = 'seasons'").run();
    } else {
      db.prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'seasons'").run(maxId);
    }
    return ids.length;
  });
  return tx();
}

/** Remove one FINISHED season (participants, plates, spins, upgrades, items,
 *  buffs, winners snapshot, flags). An active season can never be deleted */
export function deleteSeasonHistory(seasonId: number): { ok: true; removed: number } | { ok: false; error: string } {
  const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(seasonId) as SeasonRow | undefined;
  if (!season) return { ok: false, error: 'Розыгрыш не найден' };
  if (season.status !== 'finished') return { ok: false, error: 'Нельзя удалить активный розыгрыш' };
  return { ok: true, removed: removeFinishedSeasons('id = ?', [seasonId]) };
}

/** Wipe every finished season — the active one stays untouched */
export function clearSeasonHistory(): { ok: true; removed: number } {
  return { ok: true, removed: removeFinishedSeasons('1 = 1', []) };
}

export async function finishSeason(seasonId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(seasonId) as SeasonRow | undefined;
  if (!season) return { ok: false, error: 'Розыгрыш не найден' };
  if (season.status !== 'active') return { ok: false, error: 'Розыгрыш уже завершён' };
  const now = Date.now();
  // Freeze first: any concurrent /api/season/* action now fails the active check
  db.prepare(`UPDATE seasons SET status = 'finished', finished_at = ?, reminder_sent = 1 WHERE id = ?`).run(now, seasonId);

  // Snapshot top-10 (same ordering as the leaderboard)
  const rows = db
    .prepare(
      `SELECT su.user_id AS userId, u.tg_id, u.username, su.balance, su.balance_updated_at AS balanceUpdatedAt
       FROM season_users su JOIN users u ON u.id = su.user_id
       WHERE su.season_id = ?`,
    )
    .all(seasonId) as Array<{ userId: number; tg_id: number; username: string | null; balance: number; balanceUpdatedAt: number }>;
  const top = rows.sort(seasonTopCompare).slice(0, 10);
  const insertWinner = db.prepare(
    `INSERT OR REPLACE INTO season_winners (season_id, place, user_id, tg_id, username, balance, balance_updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (let i = 0; i < top.length; i++) {
    insertWinner.run(seasonId, i + 1, top[i]!.userId, top[i]!.tg_id, top[i]!.username, top[i]!.balance, top[i]!.balanceUpdatedAt);
  }

  // Hand out assigned gifts to places 1-3
  const medals = ['🥇', '🥈', '🥉'] as const;
  const results: string[] = [];
  for (let place = 1; place <= 3; place++) {
    const winner = top[place - 1];
    if (!winner) { results.push(`${medals[place - 1]} —`); continue; }
    const name = winner.username ? `@${esc(winner.username)}` : `Игрок ${winner.tg_id}`;
    const gift = db
      .prepare(`SELECT * FROM season_gifts WHERE season_id = ? AND tier = ? AND status = 'assigned'`)
      .get(seasonId, place) as SeasonGiftRow | undefined;
    if (!gift) { results.push(`${medals[place - 1]} ${name} — заработал ${formatMoney(winner.balance)} · приз не предусмотрен`); continue; }
    const sent = await transferSeasonGift(gift, winner.tg_id, winner.userId);
    if (sent.ok) {
      db.prepare(`UPDATE season_gifts SET status = 'sent', sent_to_user_id = ?, sent_at = ? WHERE id = ?`).run(winner.userId, Date.now(), gift.id);
      db.prepare(`UPDATE season_winners SET gift_id = ?, gift_sent_at = ? WHERE season_id = ? AND place = ?`).run(gift.gift_id, Date.now(), seasonId, place);
      results.push(`${medals[place - 1]} ${name} — заработал ${formatMoney(winner.balance)} · приз ${nftAnchor(gift.name)} ✅`);
      await dmUser(winner.tg_id, [
        `🏆 Поздравляем — ты забрал ${place}-е место в «${esc(season.name)}»!`,
        `Заработано: ${formatMoney(winner.balance)}`,
        `Твой приз ${nftAnchor(gift.name)} уже у тебя 🎁`,
        '',
        CLICKER_WARNING,
      ].join('\n'));
    } else {
      db.prepare(`UPDATE season_gifts SET status = 'failed', fail_reason = ? WHERE id = ?`).run(sent.reason, gift.id);
      results.push(`${medals[place - 1]} ${name} — заработал ${formatMoney(winner.balance)} · приз ${nftAnchor(gift.name)} не передан ⚠️`);
      void notifyOwner(`⚠️ Не удалось передать подарок «${gift.name}» (${name}): ${sent.reason}. Открой админку розыгрыша → склад → «Повторить».`);
    }
  }

  await broadcastText(
    [
      '🏁 <b>Розыгрыш завершён!</b>',
      '',
      'Победители:',
      ...results,
      '',
      'Следующий розыгрыш скоро — не пропусти.',
      '',
      CLICKER_WARNING,
    ].join('\n'),
    true,
    true,
  ).catch((e) => console.error('[season] finish broadcast failed:', e instanceof Error ? e.message : e));
  return { ok: true };
}

async function dmUser(tgId: number, text: string): Promise<void> {
  const bot = getBot();
  if (!bot) return;
  await bot.api.sendMessage(tgId, text, { parse_mode: 'HTML' }).catch(() => {});
}

// ---------- scheduler ----------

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
    .map((e) => `${['🥇', '🥈', '🥉'][e.rank - 1]} ${esc(e.username)} — ${formatMoney(e.balance)}`)
    .join('\n');
  const participants = db
    .prepare(
      `SELECT su.user_id AS userId, u.tg_id, su.balance, su.balance_updated_at AS balanceUpdatedAt
       FROM season_users su JOIN users u ON u.id = su.user_id WHERE su.season_id = ?`,
    )
    .all(season.id) as Array<{ userId: number; tg_id: number; balance: number; balanceUpdatedAt: number }>;
  const sorted = participants.sort(seasonTopCompare);
  const bot = getBot();
  if (!bot) return;
  for (const p of sorted) {
    const rank = sorted.indexOf(p) + 1;
    const text = [
      '⏳ До итогов розыгрыша — меньше суток!',
      '',
      `Ты на ${rank}-м месте — баланс <b>${formatMoney(p.balance)}</b>.`,
      '',
      ...(topText ? [topText, ''] : []),
      'Топ-3 забирают NFT-призы — время подняться ещё есть.',
      '',
      CLICKER_WARNING,
    ].join('\n');
    await bot.api.sendMessage(p.tg_id, text, { parse_mode: 'HTML' }).catch(() => {});
    await new Promise((r) => setTimeout(r, 50));
  }
}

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

// ---------- telegram gifts sync ----------

/** The bot owner's unique gifts — deposit sources for the warehouse.
 *  onBot flags gifts already present in the warehouse */
export async function fetchOwnerGifts(): Promise<OwnerGiftInfo[]> {
  const bot = getBot();
  if (!bot) throw new Error('Бот недоступен');
  const res = await bot.api.getUserGifts(config.adminTgId, { limit: 100 });
  const known = new Set(
    (db.prepare('SELECT gift_id FROM season_gifts').all() as Array<{ gift_id: string }>).map((r) => r.gift_id),
  );
  const out: OwnerGiftInfo[] = [];
  for (const og of res.gifts) {
    if (og.type !== 'unique') continue;
    const g = og.gift;
    out.push({
      name: g.name,
      baseName: g.base_name,
      model: g.model.name,
      backdrop: g.backdrop.name,
      onBot: known.has(g.name),
    });
  }
  return out;
}

/** Mirror the bot's own unique gifts into the warehouse (best-effort).
 *  Existing rows — in any status — are never touched */
export async function syncBotGifts(): Promise<number> {
  const bot = getBot();
  const botId = (bot as { botInfo?: { id: number } } | null)?.botInfo?.id;
  if (!bot || !botId) return 0;
  const res = await bot.api.getUserGifts(botId, { limit: 100 });
  let added = 0;
  for (const og of res.gifts) {
    if (og.type !== 'unique') continue;
    const g = og.gift;
    const exists = db.prepare('SELECT 1 FROM season_gifts WHERE gift_id = ?').get(g.name);
    if (exists) continue;
    db.prepare(
      `INSERT INTO season_gifts (gift_id, name, details, status, created_at) VALUES (?, ?, ?, 'in_warehouse', ?)`,
    ).run(g.name, g.base_name, `${g.model.name} · ${g.backdrop.name}`, Date.now());
    added++;
  }
  return added;
}

/** Player lookup by username for the SEASON-account reset (season stats only) */
export function findSeasonPlayer(rawUsername: string): SeasonAdminPlayerPreview | null {
  const username = rawUsername.trim().replace(/^@/, '');
  if (!/^[a-zA-Z0-9_]{3,32}$/.test(username)) return null;
  const user = db
    .prepare('SELECT id, username FROM users WHERE LOWER(username) = LOWER(?)')
    .get(username) as { id: number; username: string | null } | undefined;
  if (!user) return null;
  const season = getActiveSeason();
  const su = season
    ? (db.prepare('SELECT balance FROM season_users WHERE season_id = ? AND user_id = ?').get(season.id, user.id) as
        | { balance: number }
        | undefined)
    : undefined;
  const spins = season
    ? (db.prepare('SELECT COUNT(*) AS c FROM season_spins WHERE season_id = ? AND user_id = ?').get(season.id, user.id) as { c: number }).c
    : 0;
  const plates = season
    ? (db.prepare('SELECT COUNT(*) AS c FROM season_plates WHERE season_id = ? AND user_id = ?').get(season.id, user.id) as { c: number }).c
    : 0;
  return {
    userId: user.id,
    username: user.username ?? username,
    seasonBalance: su?.balance ?? 0,
    seasonSpins: spins,
    seasonPlates: plates,
    participates: su !== undefined,
  };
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
  // With an active season prizes bind to it; otherwise this is a pre-start
  // reservation (season_id NULL) that startSeason() binds to the new season
  const targetSeasonId = season?.id ?? null;
  const wanted = [t1, t2, t3];
  const tx = db.transaction(() => {
    // release gifts currently assigned to this scope but not in the new set
    const releaseScope = targetSeasonId === null ? 'season_id IS NULL' : 'season_id = ?';
    const releaseParams = targetSeasonId === null ? [] : [targetSeasonId];
    db.prepare(`UPDATE season_gifts SET status = 'in_warehouse', tier = NULL, season_id = NULL
                WHERE ${releaseScope} AND status = 'assigned' AND id NOT IN (${wanted.map((v) => (v === null ? '-1' : '?')).join(',')})`)
      .run(...releaseParams, ...wanted.filter((v): v is number => v !== null));
    wanted.forEach((giftId, idx) => {
      if (giftId === null) return;
      const gift = db.prepare('SELECT * FROM season_gifts WHERE id = ?').get(giftId) as SeasonGiftRow | undefined;
      if (!gift) throw new Error(`Подарок #${giftId} не найден`);
      const mine = targetSeasonId === null
        ? gift.season_id === null && gift.status === 'assigned'
        : gift.season_id === targetSeasonId && gift.status === 'assigned';
      if (gift.status !== 'in_warehouse' && !mine) {
        throw new Error(`Подарок «${gift.name}» недоступен`);
      }
      db.prepare(`UPDATE season_gifts SET status = 'assigned', tier = ?, season_id = ?, fail_reason = NULL WHERE id = ?`).run(idx + 1, targetSeasonId, giftId);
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
  if (gift.season_id && gift.tier) {
    db.prepare('UPDATE season_winners SET gift_id = ?, gift_sent_at = ? WHERE season_id = ? AND place = ?').run(gift.gift_id, Date.now(), gift.season_id, gift.tier);
  }
  const row = db.prepare('SELECT * FROM season_gifts WHERE id = ?').get(id) as SeasonGiftRow;
  return { ok: true, gift: giftInfo(row) };
}

export async function adminSeasonState(): Promise<SeasonAdminState> {
  // Mirror the bot's inventory into the warehouse before answering
  try {
    await syncBotGifts();
  } catch (e) {
    console.error('[season] warehouse sync failed:', e instanceof Error ? e.message : e);
  }
  const active = getActiveSeason();
  const season = active ?? getLatestSeason();
  const gifts = listSeasonGifts();
  const prizes: [number | null, number | null, number | null] = [null, null, null];
  if (active) {
    for (const g of gifts) {
      if (g.seasonId === active.id && g.tier) prizes[g.tier - 1] = g.id;
    }
  } else {
    // No active raffle → the next one starts from the pre-start reservations;
    // prizes of finished raffles are history and are never offered again
    for (const g of gifts) {
      if (g.status === 'assigned' && g.tier && g.seasonId === null) prizes[g.tier - 1] = g.id;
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

// ---------- admin: anti-clicker ----------

export function listSuspicious(seasonId: number): SeasonSuspiciousAccount[] {
  const rows = db
    .prepare(
      `SELECT f.id AS flag_id, f.user_id, f.reason, f.spins, f.created_at, u.username
       FROM season_flags f JOIN users u ON u.id = f.user_id
       WHERE f.season_id = ? AND f.resolved = 0 ORDER BY f.created_at DESC`,
    )
    .all(seasonId) as Array<{ flag_id: number; user_id: number; reason: string; spins: number; created_at: number; username: string | null }>;
  return rows.map((r) => {
    // Live session stats: newest uninterrupted spin run (gap ≤ 15 s covers
    // every achievable cooldown incl. the 1 s speed buff + tolerance)
    const spinTimes = db
      .prepare(
        'SELECT created_at FROM season_spins WHERE season_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 2000',
      )
      .all(seasonId, r.user_id) as Array<{ created_at: number }>;
    const lastSpinAt = spinTimes[0]?.created_at ?? null;
    let runSpins = 0;
    if (lastSpinAt !== null) {
      runSpins = 1;
      for (let i = 1; i < spinTimes.length; i++) {
        if (spinTimes[i - 1]!.created_at - spinTimes[i]!.created_at > 15_000) break;
        runSpins++;
      }
    }
    const runStart = runSpins > 0 ? spinTimes[runSpins - 1]!.created_at : null;
    const runMinutes =
      runStart !== null && lastSpinAt !== null ? Math.max(0, Math.round((lastSpinAt - runStart) / 60_000)) : null;
    const live = lastSpinAt !== null && Date.now() - lastSpinAt <= 120_000;
    return {
      flagId: r.flag_id,
      userId: r.user_id,
      username: r.username,
      reason: r.reason,
      spins: r.spins,
      flaggedAt: r.created_at,
      lastSpinAt,
      runMinutes,
      runSpins,
      live,
    };
  });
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
    // NOTE: the tutorial flags belong to the main account — a season reset
    // must not restart the onboarding in the main mode
    db.prepare('UPDATE season_flags SET resolved = 1 WHERE season_id = ? AND user_id = ?').run(season.id, userId);
  });
  tx();
  const u = db.prepare('SELECT tg_id, username FROM users WHERE id = ?').get(userId) as { tg_id: number; username: string | null } | undefined;
  const bot = getBot();
  if (u && bot) {
    // no raffle number/name here — that is admin-only information
    void bot.api.sendMessage(u.tg_id, '⛔ Твой аккаунт в текущем розыгрыше обнулён за использование автокликера.').catch(() => {});
  }
  return { ok: true };
}
