/** Owner's Telegram accounts — the promo codes drop in the channel.
 *  Overridable via env so a test instance can point at the test channel/chat:
 *  the server reads them at runtime, the mini-app gets them baked at build
 *  time (see define in apps/mini-app/vite.config.ts and ARGs in Dockerfile) */

export const CHANNEL_USERNAME = process.env.CHANNEL_USERNAME || 'BurNomerNews';
export const CHANNEL_CHAT_USERNAME = process.env.CHANNEL_CHAT_USERNAME || 'BurNomerNewsChat';

export const CHANNEL_URL = `https://t.me/${CHANNEL_USERNAME}`;
export const CHANNEL_CHAT_URL = `https://t.me/${CHANNEL_CHAT_USERNAME}`;
