import crypto from 'node:crypto';
import { db, type UserRow } from './db/index.js';
import { START_BALANCE } from '@burnomer/shared';
import { config } from './config.js';
import { bindFromStartRecord, bindReferral } from './referrals.js';

export interface TelegramUser {
  id: number;
  username?: string;
  first_name?: string;
  /** Avatar URL handed out by Telegram in initData */
  photo_url?: string;
}

/**
 * Validate Telegram WebApp initData per Telegram docs:
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateInitData(initData: string): TelegramUser | null {
  if (!config.botToken) return null;
  const rawItems = initData.split('&').filter((item) => item.includes('='));
  const getRaw = (key: string): string | null => {
    for (const item of rawItems) {
      const idx = item.indexOf('=');
      if (idx > 0 && item.slice(0, idx) === key) return item.slice(idx + 1);
    }
    return null;
  };
  const hash = getRaw('hash');
  if (!hash) return null;

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(config.botToken).digest();
  // Telegram signs the data-check-string built from RAW (still percent-encoded)
  // values; some tools sign the decoded form. Only `hash` is excluded from the
  // chain per Telegram docs — `signature` (if present) must stay included.
  const rawCheckString = rawItems
    .filter((item) => item.slice(0, item.indexOf('=')) !== 'hash')
    .sort()
    .join('\n');
  const decoded = new URLSearchParams(initData);
  const decodedCheckString = [...decoded.entries()]
    .filter(([k]) => k !== 'hash')
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');
  const computedRaw = crypto.createHmac('sha256', secretKey).update(rawCheckString).digest('hex');
  const computedDecoded = crypto.createHmac('sha256', secretKey).update(decodedCheckString).digest('hex');
  if (computedRaw !== hash && computedDecoded !== hash) {
    console.error(
      `[auth] initData hash mismatch: got=${hash.slice(0, 16)} raw=${computedRaw.slice(0, 16)} decoded=${computedDecoded.slice(0, 16)} fields=${rawItems.map((i) => i.slice(0, i.indexOf('='))).join(',')}`,
    );
    return null;
  }

  const authDate = Number(decoded.get('auth_date') ?? 0);
  if (authDate > 0 && Date.now() / 1000 - authDate > 24 * 3600) return null;

  const userJson = decoded.get('user');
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

export function getOrCreateUser(
  tgId: number,
  username: string | null,
  photoUrl: string | null = null,
  /** Deep-link payload (t.me/bot?startapp=ref_...): binds the referral once,
   *  at account creation only */
  startParam: string | null = null,
): UserRow {
  const existing = db.prepare('SELECT * FROM users WHERE tg_id = ?').get(tgId) as UserRow | undefined;
  if (existing) {
    const dirty =
      (username !== null && existing.username !== username) ||
      (photoUrl !== null && existing.photo_url !== photoUrl);
    if (dirty) {
      db.prepare('UPDATE users SET username = COALESCE(?, username), photo_url = COALESCE(?, photo_url) WHERE id = ?').run(
        username,
        photoUrl,
        existing.id,
      );
      return db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id) as UserRow;
    }
    return existing;
  }
  const now = Date.now();
  const info = db
    .prepare('INSERT INTO users (tg_id, username, photo_url, balance, last_collect_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(tgId, username, photoUrl, START_BALANCE, now, now);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as UserRow;

  // Referral binding: brand-new accounts only, referrer resolved by Telegram id.
  // Preferred: the startapp payload; fallback: the trusted /start ref_ record
  let bound = false;
  if (startParam?.startsWith('ref_')) {
    const refTgId = Number(startParam.slice(4));
    if (Number.isFinite(refTgId) && refTgId > 0) {
      const referrer = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(refTgId) as { id: number } | undefined;
      if (referrer && referrer.id !== user.id) bound = bindReferral(user.id, referrer.id);
    }
  }
  if (!bound) bindFromStartRecord(user.id, tgId);
  return user;
}
