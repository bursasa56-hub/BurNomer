/** Broadcast media library: a photo / video the owner attaches once. At save
 *  time the file is forwarded to the owner's chat so Telegram returns a
 *  file_id — the broadcast then re-sends the stored file_id to every player
 *  without re-uploading megabytes per chat */
import { InputFile } from 'grammy';
import type { BroadcastMediaInfo, BroadcastMediaKind } from '@burnomer/shared';
import { db } from './db/index.js';
import { config } from './config.js';
import { getBot } from './notify.js';

const MAX_PHOTO = 3 * 1024 * 1024;
const MAX_VIDEO = 16 * 1024 * 1024;
/** base64 inflates by 4/3; slack covers the data-URL prefix */
const MAX_PHOTO_B64 = Math.ceil((MAX_PHOTO / 3) * 4) + 64;
const MAX_VIDEO_B64 = Math.ceil((MAX_VIDEO / 3) * 4) + 64;

interface MediaRow {
  id: number;
  kind: BroadcastMediaKind;
  file_id: string;
  thumb: Buffer | null;
  created_at: number;
}

/** Validates an uploaded photo (JPEG ≤ 3 MB) or video (MP4 ≤ 16 MB) */
export function decodeBroadcastMedia(
  kind: unknown,
  raw: unknown,
): { ok: true; kind: BroadcastMediaKind; data: Buffer } | { ok: false; error: string } {
  if (kind !== 'photo' && kind !== 'video') return { ok: false, error: 'Неверный тип медиа' };
  if (typeof raw !== 'string' || raw.length === 0) return { ok: false, error: 'Файл пустой' };
  const limit = kind === 'photo' ? MAX_PHOTO_B64 : MAX_VIDEO_B64;
  if (raw.length > limit) return { ok: false, error: kind === 'photo' ? 'Фото — до 3 МБ' : 'Видео — до 16 МБ' };
  const base64 = raw.replace(/^data:(?:image|video)\/[\w.+-]+;base64,/, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) {
    return { ok: false, error: 'Не удалось прочитать файл' };
  }
  const data = Buffer.from(base64, 'base64');
  const isJpeg = data.length > 2 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  const isMp4 = data.length > 11 && data.toString('latin1', 4, 8) === 'ftyp';
  if (kind === 'photo' && !isJpeg) return { ok: false, error: 'Это не JPG-фото' };
  if (kind === 'video' && !isMp4) return { ok: false, error: 'Это не MP4-видео' };
  return { ok: true, kind, data };
}

export async function saveBroadcastMedia(
  kind: BroadcastMediaKind,
  data: Buffer,
): Promise<{ ok: true; media: BroadcastMediaInfo } | { ok: false; error: string }> {
  const bot = getBot();
  if (!bot) return { ok: false, error: 'Бот недоступен' };
  const input = new InputFile(data, kind === 'photo' ? 'photo.jpg' : 'video.mp4');
  let fileId = '';
  try {
    if (kind === 'photo') {
      const msg = await bot.api.sendPhoto(config.adminTgId, input, { caption: '✅ Медиа для рассылки сохранено' });
      const sizes = msg.photo ?? [];
      fileId = sizes[sizes.length - 1]?.file_id ?? '';
    } else {
      const msg = await bot.api.sendVideo(config.adminTgId, input);
      fileId = msg.video?.file_id ?? '';
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/403|blocked|chat not found/i.test(msg)) {
      return {
        ok: false,
        error: 'Не удалось отправить медиа тебе в личку — нажми /start у бота и попробуй снова',
      };
    }
    return { ok: false, error: 'Telegram не принял файл — попробуй поменьше' };
  }
  if (!fileId) return { ok: false, error: 'Telegram не вернул file_id' };
  const info = db
    .prepare('INSERT INTO broadcast_media (kind, file_id, thumb, created_at) VALUES (?, ?, ?, ?)')
    .run(kind, fileId, kind === 'photo' ? data : null, Date.now());
  return { ok: true, media: { id: Number(info.lastInsertRowid), kind, createdAt: Date.now() } };
}

export function listBroadcastMedia(): BroadcastMediaInfo[] {
  return (
    db.prepare('SELECT id, kind, created_at FROM broadcast_media ORDER BY id DESC LIMIT 50').all() as Array<{
      id: number;
      kind: BroadcastMediaKind;
      created_at: number;
    }>
  ).map((r) => ({ id: r.id, kind: r.kind, createdAt: r.created_at }));
}

export function getBroadcastMedia(id: number): { kind: BroadcastMediaKind; fileId: string; thumb: Buffer | null } | null {
  const row = db.prepare('SELECT * FROM broadcast_media WHERE id = ?').get(id) as MediaRow | undefined;
  if (!row) return null;
  return { kind: row.kind, fileId: row.file_id, thumb: row.thumb };
}

/** Kind + file_id only — no thumb BLOB (used by the send path) */
export function getBroadcastMediaRef(id: number): { kind: BroadcastMediaKind; fileId: string } | null {
  const row = db.prepare('SELECT kind, file_id FROM broadcast_media WHERE id = ?').get(id) as
    | { kind: BroadcastMediaKind; file_id: string }
    | undefined;
  if (!row) return null;
  return { kind: row.kind, fileId: row.file_id };
}

export function deleteBroadcastMedia(id: number): { ok: true } | { ok: false; error: string } {
  const res = db.prepare('DELETE FROM broadcast_media WHERE id = ?').run(id);
  return res.changes > 0 ? { ok: true } : { ok: false, error: 'Медиа не найдено' };
}
