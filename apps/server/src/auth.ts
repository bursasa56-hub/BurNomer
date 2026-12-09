import crypto from 'node:crypto';
import { db, type UserRow } from './db/index.js';
import { START_BALANCE } from '@burnomer/shared';
import { config } from './config.js';

export interface TelegramUser {
  id: number;
  username?: string;
  first_name?: string;
}

/**
 * Validate Telegram WebApp initData per Telegram docs:
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateInitData(initData: string): TelegramUser | null {
  if (!config.botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  params.delete('signature');
  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(config.botToken).digest();
  const computed = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  if (computed !== hash) return null;

  const authDate = Number(params.get('auth_date') ?? 0);
  if (authDate > 0 && Date.now() / 1000 - authDate > 24 * 3600) return null;

  const userJson = params.get('user');
  if (!userJson) return null;
  try {
    const user = JSON.parse(userJson) as TelegramUser;
    if (typeof user.id !== 'number') return null;
    return user;
  } catch {
    return null;
  }
}

export function signSession(userId: number, ttlMs = 30 * 24 * 3600 * 1000): string {
  const expires = Date.now() + ttlMs;
  const payload = `${userId}.${expires}`;
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySession(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userId, expires, sig] = parts as [string, string, string];
  const payload = `${userId}.${expires}`;
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  if (sig !== expected) return null;
  if (Number(expires) < Date.now()) return null;
  const id = Number(userId);
  return Number.isFinite(id) ? id : null;
}

export function getOrCreateUser(tgId: number, username: string | null): UserRow {
  const existing = db.prepare('SELECT * FROM users WHERE tg_id = ?').get(tgId) as UserRow | undefined;
  if (existing) {
    if (username !== null && existing.username !== username) {
      db.prepare('UPDATE users SET username = ? WHERE id = ?').run(username, existing.id);
      return { ...existing, username };
    }
    return existing;
  }
  const now = Date.now();
  const info = db
    .prepare('INSERT INTO users (tg_id, username, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(tgId, username, START_BALANCE, now, now);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as UserRow;
}
