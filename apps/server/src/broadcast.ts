/** Broadcast media: a photo / video the owner attaches to ONE broadcast. At
 *  save time the file is forwarded to the owner's chat so Telegram returns a
 *  file_id; the send consumes it and the row is removed — nothing stays
 *  attached after the message went out */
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
    .prepare('INSERT INTO broadcast_media (kind, file_id, created_at) VALUES (?, ?, ?)')
    .run(kind, fileId, Date.now());
  return { ok: true, media: { id: Number(info.lastInsertRowid), kind, createdAt: Date.now() } };
}

/** Media is one-shot: the broadcast takes the file_id and the row is removed —
 *  nothing stays attached after the message went out */
export function consumeBroadcastMedia(id: number): { kind: BroadcastMediaKind; fileId: string } | null {
  const tx = db.transaction((): { kind: BroadcastMediaKind; fileId: string } | null => {
    const row = db.prepare('SELECT kind, file_id FROM broadcast_media WHERE id = ?').get(id) as
      | { kind: BroadcastMediaKind; file_id: string }
      | undefined;
    if (!row) return null;
    db.prepare('DELETE FROM broadcast_media WHERE id = ?').run(id);
    return { kind: row.kind, fileId: row.file_id };
  });
  return tx();
}
