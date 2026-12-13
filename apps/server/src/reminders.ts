import type { Bot } from 'grammy';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db/index.js';

/** Hour (UTC) of the daily "your next plate is waiting" push */
const REMINDER_HOUR_UTC = Number(process.env.REMINDER_HOUR_UTC ?? 12);
/** Anti-spam guard — never remind more often than once in 20 hours */
const MIN_INTERVAL_MS = 20 * 3_600_000;

const stateFile = path.join(path.dirname(config.dbPath), 'reminder-state.json');

function lastSentAt(): number | null {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { lastSentAt?: number };
    return typeof raw.lastSentAt === 'number' ? raw.lastSentAt : null;
  } catch {
    return null;
  }
}

function markSent(): void {
  fs.writeFileSync(stateFile, JSON.stringify({ lastSentAt: Date.now() }));
}

/** The chat-list "Открыть" pill renders when the bot's LAST message carries a
 *  single web-app button — so this push is exactly that: text + one button */
export async function sendPlayReminder(bot: Bot): Promise<void> {
  const text = [
    '<b>BurNomer</b> — твой следующий номер ждёт!',
    '',
    'Крути, выбивай редкие номера и зарабатывай 💰',
  ].join('\n');
  const chatIds = (db.prepare('SELECT tg_id FROM users').all() as Array<{ tg_id: number }>).map((r) => r.tg_id);
  for (const chatId of chatIds) {
    try {
      await bot.api.sendMessage(chatId, text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: '🎰 Открыть BurNomer', web_app: { url: config.webappUrl } }]],
        },
      });
    } catch {
      // user never started the bot / blocked it — skip
    }
  }
  markSent();
  console.log('[reminders] play reminder sent to', chatIds.length, 'users');
}

export function startReminders(bot: Bot): void {
  if (!config.webappUrl.startsWith('https://')) return;
  const maybeSend = async (): Promise<void> => {
    const last = lastSentAt();
    const due = last === null || Date.now() - last >= MIN_INTERVAL_MS;
    const hourOK = last === null || new Date().getUTCHours() === REMINDER_HOUR_UTC;
    if (due && hourOK) {
      await sendPlayReminder(bot);
    }
  };
  // First start after deploy pushes once (state file absent), then daily at the scheduled hour
  void maybeSend();
  setInterval(() => void maybeSend(), 60_000).unref();
}
