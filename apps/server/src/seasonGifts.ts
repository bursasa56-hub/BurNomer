/** Telegram Gifts delivery: the bot owns unique gifts (owner transferred them),
 *  the bot transfers them to winners via the Gifts API. Exact API support for
 *  bot-owned gift transfers depends on the current Bot API version — errors are
 *  classified and surfaced to the owner, who can also mark gifts as sent
 *  manually after transferring them by hand (fallback per the spec) */
import type { Bot } from 'grammy';
import { db, type SeasonGiftRow } from './db/index.js';
import { config } from './config.js';
import { getBot } from './notify.js';

export async function notifyOwner(text: string): Promise<void> {
  const bot: Bot | null = getBot();
  if (!bot) return;
  await bot.api.sendMessage(config.adminTgId, text).catch(() => {});
}

/** Attempt to transfer a unique gift owned by the bot to a user */
export async function transferSeasonGift(
  gift: SeasonGiftRow,
  toTgId: number,
  _toUserId: number,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const bot = getBot();
  if (!bot) return { ok: false, reason: 'бот недоступен' };
  // Bot-owned gift transfer: grammy/Bot API signature is
  // transferGift(businessConnectionId, ownedGiftId, newOwnerId, starCount?)
  // — empty businessConnectionId works where the API supports bot-owned gifts.
  try {
    await (bot.api as unknown as {
      transferGift: (a: string, b: string, c: number, d?: number) => Promise<unknown>;
    }).transferGift('', gift.gift_id, toTgId);
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    let reason = 'ошибка Telegram API';
    if (/business/i.test(msg)) reason = 'API требует business-connection — передай подарок вручную и нажми «Выдан»';
    else if (/star|balance|fund/i.test(msg)) reason = 'не хватает звёзд на балансе бота для комиссии перевода';
    else if (/not found|gift/i.test(msg)) reason = 'подарок не найден у бота — проверь gift_id';
    return { ok: false, reason };
  }
}
