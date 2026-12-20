import type { Bot } from 'grammy';
import { InputFile, InlineKeyboard } from 'grammy';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RARITIES, toCyrillic, blatDecodeText, blatSeries, CHANNEL_USERNAME, type BroadcastMediaKind, type Rarity } from '@burnomer/shared';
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
  // «Блатные» номера (серия + три одинаковые цифры) публикуются с расшифровкой букв
  const decode = blatSeries(plate.chars) ? blatDecodeText(plate.chars, plate.region) : null;
  return [
    `<b>BurNomer · редкая находка</b>`,
    ``,
    `${playerDisplayName(username, tgId)} выбил ${adjective} номер!`,
    ``,
    `Россия · ${toCyrillic(plate.chars)} ${plate.region}`,
    ``,
    platePatternText(plate.chars),
    ...(decode ? ['', decode] : []),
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
 *  Messages with t.me/nft links never show a link preview — no NFT picture
 *  frames are attached to announcements. Returns how many chats got it. */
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
  const noNftPreview = text.includes('t.me/nft/') ? { link_preview_options: { is_disabled: true } } : {};
  const chatIds = (db.prepare('SELECT tg_id FROM users').all() as Array<{ tg_id: number }>).map((r) => r.tg_id);
  let sent = 0;
  for (const chatId of chatIds) {
    try {
      await bot.api.sendMessage(chatId, text, {
        ...(parseHtml ? { parse_mode: 'HTML' } : {}),
        ...noNftPreview,
        ...keyboard,
      });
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

/* ---------- Season start broadcast (text + promo animation) ---------- */

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');

/** Animation shown in the season-start broadcast; lives with the mini app
 *  static assets (built into dist, same file the intro modal plays) */
function seasonStartAnimationPath(): string | null {
  const candidates = [
    path.join(config.staticDir, 'burnomer-giveaway.mp4'),
    path.join(repoRoot, 'apps', 'mini-app', 'public', 'burnomer-giveaway.mp4'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

/** Telegram file_id of the uploaded season-start animation — one upload per
 *  server lifetime, every later broadcast reuses it */
let seasonStartAnimFileId: string | null = null;

/** Send the season-start animation (the promo MP4 = «gif» in the bot DMs)
 *  with the announcement as caption. One upload caches the Telegram file_id;
 *  when the file is missing or rejected, a plain text message goes out
 *  instead (link previews disabled — no random NFT cards attached) */
async function sendSeasonAnimation(
  chat: number | string,
  text: string,
  keyboard: Record<string, unknown> | undefined,
): Promise<{ kind: 'animation' | 'text'; messageId: number | null }> {
  if (!bot) throw new Error('Бот недоступен');
  const fallbackParams = {
    text,
    parse_mode: 'HTML' as const,
    link_preview_options: { is_disabled: true },
    ...keyboard,
  };
  let fileId = seasonStartAnimFileId;
  let localPath = fileId ? null : seasonStartAnimationPath();
  if (!fileId && !localPath) {
    const msg = await bot.api.sendMessage(chat, fallbackParams as never);
    return { kind: 'text', messageId: msg.message_id };
  }
  try {
    let msg;
    if (fileId) {
      msg = await bot.api.sendAnimation(chat, fileId, { caption: text, parse_mode: 'HTML', ...keyboard } as never);
    } else {
      msg = await bot.api.sendAnimation(chat, new InputFile(localPath!), {
        caption: text,
        parse_mode: 'HTML',
        ...keyboard,
      } as never);
      fileId = msg.animation?.file_id ?? null;
      if (fileId) seasonStartAnimFileId = fileId;
      else localPath = null; // Telegram stored it as something unreferenceable — stop re-uploading
    }
    return { kind: 'animation', messageId: msg.message_id };
  } catch {
    // chat not found / upload failed / caption rejected — text fallback
    const msg = await bot.api.sendMessage(chat, fallbackParams as never);
    return { kind: 'text', messageId: msg.message_id };
  }
}

/** Season start to every player DM: the promo animation (looping MP4) with
 *  the announcement as caption. onSent — optional collector of (chatId,
 *  messageId) so the messages can be silently edited later */
export async function broadcastSeasonStart(
  text: string,
  attachButton = true,
  onSent?: (chatId: number, messageId: number) => void,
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
      const { messageId } = await sendSeasonAnimation(chatId, text, keyboard);
      if (onSent && messageId) onSent(chatId, messageId);
      sent++;
    } catch {
      // chat not found / blocked bot — skip
    }
    // stay far below Telegram's ~30 msg/sec broadcast limit
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { sent, total: chatIds.length };
}

/** Post the raffle-start announcement to the owner's channel — the SAME promo
 *  animation as in the bot DMs, with the announcement as caption (no link
 *  previews / no NFT cards attached) and a button. The finish is not posted
 *  to the channel. Best-effort: failure is logged, not thrown */
export async function postToChannel(
  text: string,
  attachButton = true,
  onSent?: (messageId: number) => void,
): Promise<boolean> {
  if (!bot) return false;
  // web_app buttons are NOT allowed in channels (BUTTON_TYPE_INVALID) —
  // a plain url: button with the mini app link is used instead
  const keyboard = attachButton
    ? {
        reply_markup: {
          inline_keyboard: [
            [{ text: '🎰 Открыть BurNomer', url: config.webappUrl.startsWith('https://') ? config.webappUrl : `https://t.me/${CHANNEL_USERNAME}` }],
          ],
        },
      }
    : undefined;
  try {
    const chat: string = `@${CHANNEL_USERNAME}`;
    const { kind, messageId } = await sendSeasonAnimation(chat, text, keyboard);
    if (onSent && messageId) onSent(messageId);
    console.log(`[notify] channel post sent to @${CHANNEL_USERNAME} (${kind})`);
    return true;
  } catch (e) {
    console.error('[notify] channel post failed:', e instanceof Error ? e.message : e);
    return false;
  }
}

/** Silently EDIT the caption of previously sent season-start posts (channel
 *  + player DMs) — used when the admin rearranges the prizes mid-season.
 *  No new messages, no notifications. Undeliverable entries are dropped */
export async function editSeasonPosts(seasonId: number, caption: string): Promise<void> {
  if (!bot) return;
  const rows = db
    .prepare('SELECT chat_ref, message_id FROM season_messages WHERE season_id = ?')
    .all(seasonId) as Array<{ chat_ref: string; message_id: number }>;
  for (const r of rows) {
    const chatId = /^\d+$/.test(r.chat_ref) ? Number(r.chat_ref) : r.chat_ref;
    try {
      await bot.api.editMessageCaption(chatId, r.message_id, { caption, parse_mode: 'HTML' });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('not found') || msg.includes('to edit') || msg.includes('remain unchanged')) {
        db.prepare('DELETE FROM season_messages WHERE season_id = ? AND chat_ref = ? AND message_id = ?').run(
          seasonId,
          r.chat_ref,
          r.message_id,
        );
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}

/* ---------- Pass-start photo broadcast (pass-banner.png) ---------- */

/** Telegram file_id of the uploaded pass banner — one upload per server
 *  lifetime, every later broadcast reuses it */
let passBannerFileId: string | null = null;

/** Where the pass banner lives: the built static dir first, then the repo's
 *  mini-app public folder (dev) */
export function passBannerPath(): string | null {
  const candidates = [
    path.join(config.staticDir, 'pass-banner.png'),
    path.join(repoRoot, 'apps', 'mini-app', 'src', 'assets', 'pass-banner.png'),
    path.join(repoRoot, 'apps', 'mini-app', 'public', 'pass-banner.png'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

/** Pass-start photo broadcast: uploads pass-banner.png once, then reuses the
 *  cached Telegram file_id. Caption is HTML. Returns how many chats got it */
export async function broadcastPassPhoto(path: string, caption: string): Promise<{ sent: number; total: number }> {
  if (!bot) throw new Error('Бот недоступен');
  const keyboard =
    config.webappUrl.startsWith('https://')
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
      if (passBannerFileId) {
        await bot.api.sendPhoto(chatId, passBannerFileId, { caption, parse_mode: 'HTML', ...keyboard });
      } else {
        const msg = await bot.api.sendPhoto(chatId, new InputFile(path), { caption, parse_mode: 'HTML', ...keyboard });
        const sizes = msg.photo;
        if (sizes && sizes.length > 0) passBannerFileId = sizes[sizes.length - 1]!.file_id;
      }
      sent++;
    } catch {
      // chat not found / blocked bot — skip
    }
    // stay far below Telegram's ~30 msg/sec broadcast limit
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { sent, total: chatIds.length };
}

/** Post the pass-start announcement (banner photo) to the owner's channel —
 *  web_app buttons are not allowed in channels, a plain url button is used.
 *  Uploading here also caches the file_id for the DM fan-out */
export async function postPassToChannel(path: string, caption: string): Promise<boolean> {
  if (!bot) return false;
  const keyboard = {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🎰 Открыть BurNomer', url: config.webappUrl.startsWith('https://') ? config.webappUrl : `https://t.me/${CHANNEL_USERNAME}` }],
      ],
    },
  };
  try {
    const chat: string = `@${CHANNEL_USERNAME}`;
    if (passBannerFileId) {
      await bot.api.sendPhoto(chat, passBannerFileId, { caption, parse_mode: 'HTML', ...keyboard });
    } else {
      const msg = await bot.api.sendPhoto(chat, new InputFile(path), { caption, parse_mode: 'HTML', ...keyboard });
      const sizes = msg.photo;
      if (sizes && sizes.length > 0) passBannerFileId = sizes[sizes.length - 1]!.file_id;
    }
    console.log('[notify] pass channel post sent to @' + CHANNEL_USERNAME);
    return true;
  } catch (e) {
    console.error('[notify] pass channel post failed:', e instanceof Error ? e.message : e);
    return false;
  }
}
