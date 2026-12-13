import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..', '..');

export const config = {
  port: Number(process.env.PORT ?? 3000),
  botToken: process.env.BOT_TOKEN ?? '',
  /** URL for Telegram to call, e.g. https://example.com */
  webhookUrl: process.env.BOT_WEBHOOK_URL ?? '',
  webhookSecret: process.env.BOT_WEBHOOK_SECRET ?? 'dev-webhook-secret',
  /** Secret for signing session tokens */
  sessionSecret: process.env.SESSION_SECRET ?? 'dev-session-secret-change-me',
  dbPath: process.env.DB_PATH ?? path.join(root, 'data', 'burnomer.db'),
  /** URL of the mini app, e.g. https://example.com/app */
  webappUrl: process.env.WEBAPP_URL ?? 'https://t.me/burnomer_bot/app',
  /** Allow login without Telegram initData (local development) */
  devMode: process.env.DEV_MODE === '1',
  /** Telegram id of the bot owner — admin panel access */
  adminTgId: Number(process.env.ADMIN_TG_ID ?? 2_111_706_717),
  /** Directory with built mini app to serve in production */
  staticDir: process.env.STATIC_DIR ?? path.join(root, 'apps', 'mini-app', 'dist'),
};
