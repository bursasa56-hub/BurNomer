import type { Bot } from 'grammy';
import { InlineKeyboard } from 'grammy';
import { RARITIES, toCyrillic, type BroadcastMediaKind, type Rarity } from '@burnomer/shared';
import { db } from './db/index.js';
import { config } from './config.js';

let bot: Bot | null = null;

export function setNotifyBot(instance: Bot | null): void {
  bot = instance;
}

/** Access the shared bot instance (e.g. for invoice links) */
export function getBot(): Bot | null {
  return bot;
}

export interface RarePlateInfo {
  chars: string;
  region: string;
  rarity: string;
  price: number;
}

/** Rarities worth a public announcement — legendary and above */
export const RARE_ANNOUNCE_RARITIES: ReadonlySet<Rarity> = new Set(['legendary', 'secret']);

function playerDisplayName(username: string | null, tgId: number): string {
  return username ? `@${username}` : `Игрок ${tgId}`;
}

const RARITY_ADJECTIVE: Record<string, string> = {
  mythic: 'мифический',
  legendary: 'легендарный',
  secret: 'секретный',
};

/** Short flavour text describing the pattern of a rare plate (Latin chars) */
function platePatternText(chars: string): string {
  const L1 = chars[0]!;
  const L2 = chars[4]!;
  const L3 = chars[5]!;
  const d1 = Number(chars[1]);
  const d2 = Number(chars[2]);
  const d3 = Number(chars[3]);
  const lettersAllSame = L1 === L2 && L2 === L3;
  const doubleLetters = L2 === L3;
  const threeDigits = d1 === d2 && d2 === d3;

  if (lettersAllSame && threeDigits) {
    const SECRET_LOOKALIKE: Record<string, string> = { O: '0', B: '8' };
    if (SECRET_LOOKALIKE[L1] === String(d1)) {
      return 'Буквы совпадают с цифрами — невероятная комбинация.';
    }
    return 'Три одинаковые буквы и три одинаковые цифры.';
  }
  if (threeDigits && doubleLetters) return 'Три одинаковые цифры и две одинаковые буквы.';
  if (lettersAllSame) return 'Три одинаковые буквы.';
  return 'Три одинаковые цифры.';
}

function formatRarePlateAnnouncement(username: string | null, tgId: number, plate: RarePlateInfo, modeLabel: string): string {
  const rarity = plate.rarity as Rarity;
  const adjective = RARITY_ADJECTIVE[rarity] ?? RARITIES[rarity]?.name.toLowerCase() ?? rarity;
  return [
    `<b>BurNomer · редкая находка</b>`,
    ``,
    `${playerDisplayName(username, tgId)} выбил ${adjective} номер!`,
    ``,
    `Россия · ${toCyrillic(plate.chars)} ${plate.region}`,
    ``,
    platePatternText(plate.chars),
    ``,
    `Режим: ${modeLabel}`,
  ].join('\n');
}

/** Send the rare-plate announcement to every known player (DM). Fire-and-forget,
 *  failures (e.g. user never started the bot) are silently ignored.
 *  modeLabel — which game mode produced the plate (обычный / розыгрыш) */
export function broadcastRarePlate(username: string | null, tgId: number, plate: RarePlateInfo, modeLabel = 'обычный'): void {
  if (!bot) return;
  if (!RARE_ANNOUNCE_RARITIES.has(plate.rarity as Rarity)) return;
  const text = formatRarePlateAnnouncement(username, tgId, plate, modeLabel);
  const keyboard = config.webappUrl.startsWith('https://')
    ? { reply_markup: new InlineKeyboard().webApp('Открыть BurNomer', config.webappUrl) }
    : undefined;
  const chatIds = (db.prepare('SELECT tg_id FROM users').all() as Array<{ tg_id: number }>).map((r) => r.tg_id);
  void (async () => {
    for (const chatId of chatIds) {
      try {
        await bot!.api.sendMessage(chatId, text, { parse_mode: 'HTML', ...keyboard });
      } catch {
        // chat not found / blocked bot — skip
      }
    }
  })();
}

/** Admin broadcast: send a plain-text message to every known player (DM).
 *  attachButton adds the «Открыть BurNomer» mini-app button under the post.
 *  parseHtml enables HTML formatting (season announcements).
 *  Returns how many chats actually received it. */
export async function broadcastText(text: string, attachButton = false, parseHtml = false): Promise<{ sent: number; total: number }> {
  if (!bot) throw new Error('Бот недоступен');
  const keyboard =
    attachButton && config.webappUrl.startsWith('https://')
      ? {
          reply_markup: {
            inline_keyboard: [[{ text: '🎰 Открыть BurNomer', web_app: { url: config.webappUrl } }]],
          },
        }
      : undefined;
  const chatIds = (db.prepare('SELECT tg_id FROM users').all() as Array<{ tg_id: number }>).map((r) => r.tg_id);
  let sent = 0;
  for (const chatId of chatIds) {
    try {
      await bot.api.sendMessage(chatId, text, { ...(parseHtml ? { parse_mode: 'HTML' } : {}), ...keyboard });
      sent++;
    } catch {
      // chat not found / blocked bot — skip
    }
    // stay far below Telegram's ~30 msg/sec broadcast limit
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { sent, total: chatIds.length };
}

/** Broadcast a saved media (by Telegram file_id) with a caption to every known
 *  player. No re-uploads: Telegram accepts the stored file_id directly */
export async function broadcastMedia(
  kind: BroadcastMediaKind,
  fileId: string,
  caption: string,
  attachButton = false,
): Promise<{ sent: number; total: number }> {
  if (!bot) throw new Error('Бот недоступен');
  const keyboard =
    attachButton && config.webappUrl.startsWith('https://')
      ? {
          reply_markup: {
            inline_keyboard: [[{ text: '🎰 Открыть BurNomer', web_app: { url: config.webappUrl } }]],
          },
        }
      : undefined;
  const chatIds = (db.prepare('SELECT tg_id FROM users').all() as Array<{ tg_id: number }>).map((r) => r.tg_id);
  let sent = 0;
  for (const chatId of chatIds) {
    try {
      if (kind === 'photo') await bot.api.sendPhoto(chatId, fileId, { caption, ...keyboard });
      else await bot.api.sendVideo(chatId, fileId, { caption, ...keyboard });
      sent++;
    } catch {
      // chat not found / blocked bot — skip
    }
    // stay far below Telegram's ~30 msg/sec broadcast limit
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { sent, total: chatIds.length };
}
