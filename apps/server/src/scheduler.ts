/** Scheduled auto-broadcast: a single configurable daily push at a fixed
 *  MSK time (Russia has no DST, so the +3 offset is constant). */
import { db, type ScheduleRow } from './db/index.js';
import { broadcastText } from './notify.js';
import { telegramMarkupToHtml } from './markup.js';

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function getSchedule(): { text: string; timeHm: string; enabled: boolean } | null {
  const row = db.prepare('SELECT * FROM broadcast_schedule WHERE id = 1').get() as ScheduleRow | undefined;
  if (!row) return null;
  return { text: row.text, timeHm: row.time_hm, enabled: row.enabled === 1 };
}

export function setSchedule(
  text: string,
  timeHm: string,
  enabled: boolean,
): { ok: true } | { ok: false; error: string } {
  const t = timeHm.trim();
  if (!TIME_RE.test(t)) return { ok: false, error: 'Время в формате ЧЧ:ММ' };
  if (text.trim().length < 1 || text.length > 3500) return { ok: false, error: 'Текст от 1 до 3500 символов' };
  const norm = `${t.split(':')[0]!.padStart(2, '0')}:${t.split(':')[1]}`;
  db.prepare(
    `INSERT INTO broadcast_schedule (id, text, time_hm, enabled, last_sent_date)
     VALUES (1, ?, ?, ?, NULL)
     ON CONFLICT(id) DO UPDATE SET text = excluded.text, time_hm = excluded.time_hm,
       enabled = excluded.enabled, last_sent_date = NULL`,
  ).run(text.trim(), norm, enabled ? 1 : 0);
  return { ok: true };
}

let lastCheckMinute = -1;

function check(): void {
  const s = getSchedule();
  if (!s || !s.enabled) return;
  const now = new Date();
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (minute === lastCheckMinute) return; // one check per minute is enough
  lastCheckMinute = minute;
  // MSK = UTC+3 (no DST in Russia)
  const mskH = (now.getUTCHours() + 3) % 24;
  const mskM = now.getUTCMinutes();
  const [h, m] = s.timeHm.split(':').map(Number);
  if (mskH !== h || mskM !== m) return;
  const today = now.toISOString().slice(0, 10);
  const row = db.prepare('SELECT last_sent_date FROM broadcast_schedule WHERE id = 1').get() as ScheduleRow;
  if (row.last_sent_date === today) return; // already sent today
  void broadcastText(telegramMarkupToHtml(s.text), false, true)
    .then(() => {
      db.prepare('UPDATE broadcast_schedule SET last_sent_date = ? WHERE id = 1').run(today);
      console.log('[scheduler] auto-broadcast sent at MSK', s.timeHm);
    })
    .catch((e) => console.error('[scheduler] failed:', e instanceof Error ? e.message : e));
}

export function startScheduler(): void {
  setInterval(check, 30_000).unref();
  console.log('[scheduler] started');
}
