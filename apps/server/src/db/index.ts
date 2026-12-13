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
/** When the plate was put into a slot — income accrues only from that moment */
addColumnIfMissing('plates', 'equipped_at INTEGER');
/** When the buff was activated — money ×2 applies only to income accrued after it */
addColumnIfMissing('buffs', 'started_at INTEGER NOT NULL DEFAULT 0');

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
