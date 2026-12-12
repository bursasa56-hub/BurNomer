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

CREATE INDEX IF NOT EXISTS idx_plates_user ON plates(user_id);
CREATE INDEX IF NOT EXISTS idx_spins_user ON spins(user_id);
`);

export interface UserRow {
  id: number;
  tg_id: number;
  username: string | null;
  balance: number;
  total_sold: number;
  last_collect_at: number;
  last_spin_at: number | null;
  created_at: number;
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
