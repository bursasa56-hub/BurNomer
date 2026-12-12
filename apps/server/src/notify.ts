import type { Bot } from 'grammy';
import { RARITIES, type Rarity } from '@burnomer/shared';
import { db } from './db/index.js';

let bot: Bot | null = null;

export function setNotifyBot(instance: Bot | null): void {
  bot = instance;
}

export interface RarePlateInfo {
  chars: string;
  region: string;
  rarity: string;
  price: number;
}

/** Rarities worth a public announcement */
export const RARE_ANNOUNCE_RARITIES: ReadonlySet<Rarity> = new Set(['mythic', 'legendary', 'secret']);

function playerDisplayName(username: string | null, tgId: number): string {
  return username ? `@${username}` : `Игрок ${tgId}`;
}

function formatRarePlateAnnouncement(username: string | null, tgId: number, plate: RarePlateInfo): string {
  const info = RARITIES[plate.rarity as Rarity];
  const price = plate.price.toLocaleString('ru-RU');
  return [
    `🔥 Игрок ${playerDisplayName(username, tgId)} выбил ${info.name.toUpperCase()} номер!`,
    `🎯 ${plate.chars} ${plate.region} — ${info.name}`,
    `💰 Цена: ${price}`,
  ].join('\n');
}

/** Send the rare-plate announcement to every known player (DM). Fire-and-forget,
 *  failures (e.g. user never started the bot) are silently ignored. */
export function broadcastRarePlate(username: string | null, tgId: number, plate: RarePlateInfo): void {
  if (!bot) return;
  if (!RARE_ANNOUNCE_RARITIES.has(plate.rarity as Rarity)) return;
  const text = formatRarePlateAnnouncement(username, tgId, plate);
  const chatIds = (db.prepare('SELECT tg_id FROM users').all() as Array<{ tg_id: number }>).map((r) => r.tg_id);
  void (async () => {
    for (const chatId of chatIds) {
      try {
        await bot!.api.sendMessage(chatId, text, { parse_mode: 'HTML' });
      } catch {
        // chat not found / blocked bot — skip
      }
    }
  })();
}
