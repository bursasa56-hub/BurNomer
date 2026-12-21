import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id INTEGER UNIQUE NOT NULL,
  username TEXT,
  balance INTEGER NOT NULL DEFAULT 50000,
  total_sold INTEGER NOT NULL DEFAULT 0,
  last_collect_at INTEGER NOT NULL,
  last_spin_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS plates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chars TEXT NOT NULL,
  region TEXT NOT NULL,
  rarity TEXT NOT NULL,
  quality REAL NOT NULL,
  price INTEGER NOT NULL,
  equipped INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS upgrades (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  PRIMARY KEY (user_id, node_id)
);

CREATE TABLE IF NOT EXISTS spins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chars TEXT NOT NULL,
  region TEXT NOT NULL,
  rarity TEXT NOT NULL,
  price INTEGER NOT NULL,
  spent INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS buffs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  item_id TEXT NOT NULL,
  value REAL NOT NULL,
  expires_at INTEGER,
  started_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, category)
);

CREATE TABLE IF NOT EXISTS market_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plate_id INTEGER NOT NULL REFERENCES plates(id) ON DELETE CASCADE,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  price INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  buyer_id INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL,
  sold_at INTEGER
);

CREATE TABLE IF NOT EXISTS promo_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  kind TEXT NOT NULL,
  item_id TEXT,
  amount INTEGER NOT NULL DEFAULT 1,
  max_uses INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS promo_redeems (
  code_id INTEGER NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redeemed_at INTEGER NOT NULL,
  PRIMARY KEY (code_id, user_id)
);

CREATE TABLE IF NOT EXISTS broadcast_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  attach_button INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS broadcast_schedule (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  text TEXT NOT NULL,
  time_hm TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  last_sent_date TEXT
);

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

/* Ссылки на стартовые анонсы розыгрыша (канал + лички) — чтобы можно было
   ТИХО отредактировать их (например, при смене призов) */
CREATE TABLE IF NOT EXISTS season_messages (
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  chat_ref TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  PRIMARY KEY (season_id, chat_ref)
);

CREATE TABLE IF NOT EXISTS task_rewards (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, task_id)
);

CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender TEXT NOT NULL,
  text TEXT,
  photo BLOB,
  created_at INTEGER NOT NULL,
  read_by_admin INTEGER NOT NULL DEFAULT 0,
  read_by_player INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS broadcast_media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  file_id TEXT NOT NULL,
  thumb BLOB,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS captcha_challenges (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  answer TEXT NOT NULL,
  text TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  flagged INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS captcha_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  minutes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0
);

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
  claimed_at INTEGER,
  PRIMARY KEY (user_id, period_key, quest_id)
);

CREATE TABLE IF NOT EXISTS discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target TEXT NOT NULL UNIQUE,
  percent INTEGER NOT NULL,
  ends_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_season_plates_user ON season_plates(season_id, user_id);
CREATE INDEX IF NOT EXISTS idx_season_spins_user ON season_spins(season_id, user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_season_gifts_status ON season_gifts(status);
CREATE INDEX IF NOT EXISTS idx_support_user ON support_messages(user_id, id);

CREATE INDEX IF NOT EXISTS idx_plates_user ON plates(user_id);
CREATE INDEX IF NOT EXISTS idx_spins_user ON spins(user_id);
CREATE INDEX IF NOT EXISTS idx_listings_status ON market_listings(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_listings_active_plate ON market_listings(plate_id) WHERE status = 'active';
`);

function addColumnIfMissing(table: string, definition: string): void {
  const column = definition.split(/\s+/)[0]!;
  const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
  }
}

addColumnIfMissing('users', 'daily_streak INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('users', 'daily_last_claim INTEGER');
/** Last broke-safety-net free spin — one per 10 min while balance < SPIN_COST */
addColumnIfMissing('users', 'last_free_spin_at INTEGER');
addColumnIfMissing('season_users', 'last_free_spin_at INTEGER');
/** Telegram profile photo URL from initData (avatars for users unknown to the bot) */
addColumnIfMissing('users', 'photo_url TEXT');
/** Onboarding tutorial: 0 = must show on next login, 1 = completed */
addColumnIfMissing('users', 'tutorial_done INTEGER NOT NULL DEFAULT 0');
/** Onboarding progress: 0 = not started, 1..6 = current step, 7 = finished */
addColumnIfMissing('users', 'tutorial_step INTEGER NOT NULL DEFAULT 0');
/** The one-time «what is the raffle» intro was already shown to this player */
addColumnIfMissing('users', 'season_intro_seen INTEGER NOT NULL DEFAULT 0');
/** Id of the season whose intro was last dismissed — the intro replays on every new raffle */
addColumnIfMissing('users', 'season_intro_season INTEGER NOT NULL DEFAULT 0');
/** Last solved anti-autoclicker captcha — the counter gates again after 100 spins */
addColumnIfMissing('users', 'captcha_solved_at INTEGER');
/** Spins since the last captcha — every 100 (any mode) the next spin is gated */
addColumnIfMissing('users', 'spins_since_captcha INTEGER NOT NULL DEFAULT 0');
/** Last authenticated API activity — drives the admin «online» counter */
addColumnIfMissing('users', 'last_seen_at INTEGER');
/** Free wheel-of-fortune spins granted by promo codes */
addColumnIfMissing('users', 'wheel_spins INTEGER NOT NULL DEFAULT 0');
/** When the plate was put into a slot — income accrues only from that moment */
addColumnIfMissing('plates', 'equipped_at INTEGER');
/** When the buff was activated — money ×2 applies only to income accrued after it */
addColumnIfMissing('buffs', 'started_at INTEGER NOT NULL DEFAULT 0');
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
/** Slot income already earned but not collected from REMOVED plates — stays claimable */
addColumnIfMissing('users', 'frozen_income INTEGER NOT NULL DEFAULT 0');
/** Referral system: users.id of the inviter (bound once, at account creation) */
addColumnIfMissing('users', 'referrer_id INTEGER');
/** Accumulated active playtime in seconds — drives the 5-minute referral goal */
addColumnIfMissing('users', 'play_seconds INTEGER NOT NULL DEFAULT 0');
/** How many «every 3 qualified friends» buff milestones were already paid out */
addColumnIfMissing('users', 'ref_buff_paid INTEGER NOT NULL DEFAULT 0');

/** Referral bindings: who invited whom and when the friend qualified (5 min) */
db.exec(`
CREATE TABLE IF NOT EXISTS referrals (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  referrer_id INTEGER NOT NULL,
  bound_at INTEGER NOT NULL,
  qualified_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id);
`);

/** Trusted /start ref_ presses in the bot: the inviter is notified right away
 *  (notified = no duplicate when the account later binds) and the record binds
 *  the referral at account creation even without a startapp deep link */
db.exec(`
CREATE TABLE IF NOT EXISTS referral_starts (
  tg_id INTEGER PRIMARY KEY,
  referrer_tg_id INTEGER NOT NULL,
  notified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
`);

/** Finished play sessions: continuous activity with gaps under 15 minutes.
 *  Drives the admin «average time in game before exit» metric */
db.exec(`
CREATE TABLE IF NOT EXISTS user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL,
  duration_seconds INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
`);
// quest_progress.claimed_at — added manually (not via addColumnIfMissing) so
// the backfill runs exactly once: rows completed by the OLD build had their
// XP paid instantly on completion, so they must land as already claimed
{
  const qcols = (db.prepare('PRAGMA table_info(quest_progress)').all() as Array<{ name: string }>).map((c) => c.name);
  if (!qcols.includes('claimed_at')) {
    db.exec('ALTER TABLE quest_progress ADD COLUMN claimed_at INTEGER');
    db.exec('UPDATE quest_progress SET claimed_at = completed_at WHERE completed_at IS NOT NULL');
  }
}

/** Every live plate combination is unique across the whole game: the same
 *  (chars, region) can not exist twice at the same time. Older duplicate rows
 *  (pre-market data) are removed first so the unique index can be created.
 *  Selling to the system deletes the row → the combination can roll again */
dedupePlates();
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_plates_combo ON plates(chars, region)');

function dedupePlates(): void {
  const hasIndex = (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_plates_combo'").all() as unknown[]
  ).length > 0;
  if (hasIndex) return;
  db.exec(
    `DELETE FROM plates WHERE id NOT IN (SELECT MAX(id) FROM plates GROUP BY chars, region)`,
  );
}

export interface UserRow {
  id: number;
  tg_id: number;
  username: string | null;
  balance: number;
  total_sold: number;
  last_collect_at: number;
  last_spin_at: number | null;
  created_at: number;
  daily_streak: number;
  daily_last_claim: number | null;
  last_free_spin_at: number | null;
  photo_url: string | null;
  tutorial_done: number;
  tutorial_step: number;
  season_intro_seen: number;
  /** Season id whose intro was last dismissed (0 = none) */
  season_intro_season: number;
  captcha_solved_at: number | null;
  spins_since_captcha: number;
  wheel_spins: number;
  last_seen_at: number | null;
  frozen_income: number;
  pass_xp: number;
  pass_premium_pass_id: number | null;
  streak_days: number;
  last_active_date: string | null;
  pass_seen_pass_id: number | null;
  referrer_id: number | null;
  play_seconds: number;
  ref_buff_paid: number;
}

export interface PlateRow {
  id: number;
  user_id: number;
  chars: string;
  region: string;
  rarity: string;
  quality: number;
  price: number;
  equipped: number;
  equipped_at: number | null;
  created_at: number;
}

export interface SpinRow {
  id: number;
  user_id: number;
  chars: string;
  region: string;
  rarity: string;
  price: number;
  spent: number;
  outcome: string;
  created_at: number;
}

export interface ItemRow {
  user_id: number;
  item_id: string;
  qty: number;
}

export interface BuffRow {
  user_id: number;
  category: string;
  item_id: string;
  value: number;
  expires_at: number | null;
  started_at: number;
}

export interface ListingRow {
  id: number;
  plate_id: number;
  seller_id: number;
  price: number;
  status: string;
  buyer_id: number | null;
  created_at: number;
  sold_at: number | null;
}

export interface PromoRow {
  id: number;
  code: string;
  kind: string;
  item_id: string | null;
  amount: number;
  max_uses: number;
  created_by: number;
  created_at: number;
}

export interface BroadcastTemplateRow {
  id: number;
  text: string;
  attach_button: number;
  created_at: number;
}

export interface ScheduleRow {
  id: number;
  text: string;
  time_hm: string;
  enabled: number;
  last_sent_date: string | null;
}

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
