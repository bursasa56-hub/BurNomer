/** Support chat between players and the bot owner. Messages (with an optional
 *  photo) live in SQLite; the owner answers from the admin panel. The bot DMs
 *  the owner about every new player message and DMs the player every answer */
import { InputFile } from 'grammy';
import type { SupportMessageInfo, SupportSender, SupportThreadInfo } from '@burnomer/shared';
import { db, type UserRow } from './db/index.js';
import { config } from './config.js';
import { getBot } from './notify.js';

const MAX_TEXT = 2000;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
/** base64 inflates by 4/3; slack covers the data-URL prefix */
const MAX_PHOTO_BASE64 = Math.ceil((MAX_PHOTO_BYTES / 3) * 4) + 64;
/** Minimum pause between two player messages */
const SEND_THROTTLE_MS = 2000;
/** Tickets one player may send per rolling 24 h (photos live in the main DB) */
const MAX_TICKETS_PER_DAY = 30;
const DAY_MS = 86_400_000;
const THREAD_LIMIT = 300;
const INBOX_LIMIT = 100;
const lastSentAt = new Map<number, number>();

/** Message columns as listed in a conversation. The photo BLOB is never read
 *  here — polls would re-read megabytes; has_photo replaces it */
const MESSAGE_LIST_SELECT = `SELECT id, user_id, sender, text, COALESCE(LENGTH(photo), 0) > 0 AS has_photo, created_at,
  read_by_admin, read_by_player FROM support_messages`;

interface SupportMessageRow {
  id: number;
  user_id: number;
  sender: SupportSender;
  text: string | null;
  has_photo: number;
  created_at: number;
  read_by_admin: number;
  read_by_player: number;
}

function toInfo(row: SupportMessageRow): SupportMessageInfo {
  return {
    id: row.id,
    sender: row.sender,
    text: row.text,
    hasPhoto: row.has_photo === 1,
    createdAt: row.created_at,
  };
}

function textError(): { ok: false; error: string } {
  return { ok: false, error: `Сообщение — от 1 до ${MAX_TEXT} символов` };
}

/** The client uploads the photo as a JPEG data URL or plain base64. Anything
 *  that is not a JPEG (or is too big) is refused before it reaches the DB */
export function decodePhotoUpload(raw: unknown): { ok: true; data: Buffer | null } | { ok: false; error: string } {
  if (typeof raw !== 'string' || raw.length === 0) return { ok: true, data: null };
  if (raw.length > MAX_PHOTO_BASE64) return { ok: false, error: 'Фото слишком большое (до 3 МБ)' };
  const base64 = raw.replace(/^data:image\/[\w.+-]+;base64,/, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { ok: false, error: 'Не удалось прочитать фото' };
  const data = Buffer.from(base64, 'base64');
  // JPEG magic bytes
  if (data.length < 3 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) {
    return { ok: false, error: 'Не удалось прочитать фото' };
  }
  return { ok: true, data };
}

// ---------- player side ----------

export function sendSupportMessage(
  user: UserRow,
  rawText: string,
  photo: Buffer | null = null,
): { ok: true; message: SupportMessageInfo } | { ok: false; error: string } {
  const text = rawText.trim();
  if (text.length > MAX_TEXT) return textError();
  if (!text && !photo) return { ok: false, error: 'Напишите текст или прикрепите фото' };
  if (photo && photo.length > MAX_PHOTO_BYTES) return { ok: false, error: 'Фото слишком большое (до 3 МБ)' };

  const now = Date.now();
  if (now - (lastSentAt.get(user.id) ?? 0) < SEND_THROTTLE_MS) {
    return { ok: false, error: 'Не так быстро — подождите пару секунд' };
  }
  const sentLastDay = (
    db
      .prepare("SELECT COUNT(*) AS c FROM support_messages WHERE user_id = ? AND sender = 'player' AND created_at > ?")
      .get(user.id, now - DAY_MS) as { c: number }
  ).c;
  if (sentLastDay >= MAX_TICKETS_PER_DAY) {
    return { ok: false, error: 'Лимит обращений на сегодня исчерпан — напишите завтра' };
  }
  const info = db
    .prepare('INSERT INTO support_messages (user_id, sender, text, photo, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, 'player', text || null, photo ?? null, now);
  lastSentAt.set(user.id, now);

  const row = db.prepare(`${MESSAGE_LIST_SELECT} WHERE id = ?`).get(info.lastInsertRowid) as SupportMessageRow;
  notifyAdmin(user, text, photo);
  return { ok: true, message: toInfo(row) };
}

/** The player's conversation, oldest first */
export function getSupportThread(userId: number): SupportMessageInfo[] {
  return (
    db.prepare(`${MESSAGE_LIST_SELECT} WHERE user_id = ? ORDER BY id DESC LIMIT ?`).all(userId, THREAD_LIMIT) as SupportMessageRow[]
  )
    .reverse()
    .map(toInfo);
}

/** Photo bytes of a message (null when the message has none) */
export function getSupportPhoto(messageId: number): { userId: number; data: Buffer } | null {
  const row = db.prepare('SELECT user_id, photo FROM support_messages WHERE id = ?').get(messageId) as
    | { user_id: number; photo: Buffer | null }
    | undefined;
  if (!row || !row.photo || row.photo.length === 0) return null;
  return { userId: row.user_id, data: row.photo };
}

/** `admin` has read the player's messages / `player` has read the admin's */
export function markSupportRead(userId: number, who: SupportSender): void {
  if (who === 'admin') {
    db.prepare("UPDATE support_messages SET read_by_admin = 1 WHERE user_id = ? AND sender = 'player'").run(userId);
  } else {
    db.prepare("UPDATE support_messages SET read_by_player = 1 WHERE user_id = ? AND sender = 'admin'").run(userId);
  }
}

// ---------- admin side ----------

/** Owner's answer in the conversation + a DM to the player */
export function replySupport(
  userId: number,
  rawText: string,
): { ok: true; message: SupportMessageInfo } | { ok: false; error: string } {
  const text = rawText.trim();
  if (!text || text.length > MAX_TEXT) return textError();
  const target = db.prepare('SELECT tg_id FROM users WHERE id = ?').get(userId) as { tg_id: number } | undefined;
  if (!target) return { ok: false, error: 'Игрок не найден' };

  const info = db
    .prepare(
      `INSERT INTO support_messages (user_id, sender, text, photo, created_at, read_by_admin, read_by_player)
       VALUES (?, 'admin', ?, NULL, ?, 1, 0)`,
    )
    .run(userId, text, Date.now());
  const row = db.prepare(`${MESSAGE_LIST_SELECT} WHERE id = ?`).get(info.lastInsertRowid) as SupportMessageRow;

  const bot = getBot();
  if (bot) {
    const keyboard =
      config.webappUrl.startsWith('https://')
        ? { reply_markup: { inline_keyboard: [[{ text: '💬 Открыть чат', web_app: { url: config.webappUrl } }]] } }
        : {};
    void bot.api.sendMessage(target.tg_id, `💬 Ответ поддержки:\n${text}`, keyboard).catch(() => {
      // player never started the bot — the answer is still in the app
    });
  }
  return { ok: true, message: toInfo(row) };
}

/** Player messages the owner has not read yet (any conversation) */
export function countUnreadSupport(): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM support_messages WHERE sender = 'player' AND read_by_admin = 0").get() as { c: number }).c;
}

/** Owner's inbox: one entry per player, newest conversation first */
export function listSupportThreads(): { threads: SupportThreadInfo[]; unread: number } {
  const rows = db
    .prepare(
      `SELECT m.user_id, u.username,
              (SELECT COUNT(*) FROM support_messages x
                WHERE x.user_id = m.user_id AND x.sender = 'player' AND x.read_by_admin = 0) AS unread
       FROM support_messages m JOIN users u ON u.id = m.user_id
       GROUP BY m.user_id
       ORDER BY MAX(m.id) DESC
       LIMIT ?`,
    )
    .all(INBOX_LIMIT) as Array<{ user_id: number; username: string | null; unread: number }>;
  const lastOf = db.prepare(`${MESSAGE_LIST_SELECT} WHERE user_id = ? ORDER BY id DESC LIMIT 1`);
  const threads = rows.map((r) => ({
    userId: r.user_id,
    username: r.username,
    unread: r.unread,
    last: toInfo(lastOf.get(r.user_id) as SupportMessageRow),
  }));
  return { threads, unread: threads.reduce((sum, t) => sum + t.unread, 0) };
}

// ---------- Telegram notifications ----------

function notifyAdmin(user: UserRow, text: string, photo: Buffer | null): void {
  const bot = getBot();
  if (!bot) return;
  const name = user.username ? `@${user.username}` : `Игрок ${user.tg_id}`;
  const caption = `💬 ${name} (ID ${user.id}) пишет в поддержку:\n${text || '(фото)'}`;
  const send = photo
    ? bot.api.sendPhoto(config.adminTgId, new InputFile(photo, 'photo.jpg'), { caption: caption.slice(0, 1024) })
    : bot.api.sendMessage(config.adminTgId, caption.slice(0, 4096));
  void send.catch(() => {
    // owner never started the bot — the message is still in the admin panel
  });
}
