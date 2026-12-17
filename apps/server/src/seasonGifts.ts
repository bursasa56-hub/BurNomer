/** Owner notifications. NFT prizes are handed out manually by the admin, so
 *  there is no bot-side gift transfer anymore — the file keeps the small
 *  messaging helper used by the anti-cheat detector */
import type { Bot } from 'grammy';
import { config } from './config.js';
import { getBot } from './notify.js';

export async function notifyOwner(text: string): Promise<void> {
  const bot: Bot | null = getBot();
  if (!bot) return;
  await bot.api.sendMessage(config.adminTgId, text).catch(() => {});
}
