/** Referral system: players invite friends with a t.me deep link, the binding
 *  happens server-side when the friend's account is created. A friend who
 *  plays for 5+ active minutes pays the inviter 50 000; every 3rd qualified
 *  friend also drops a random mid-tier buff item into the inviter's inventory */
import { db } from './db/index.js';
import { grantItem } from './game.js';
import { getBot } from './notify.js';
import { SHOP_ITEMS, type ShopItemId } from '@burnomer/shared';

export const REFERRAL_MONEY_REWARD = 50_000;
export const REFERRAL_PLAYTIME_SECONDS = 300;
/** A buff reward for every N qualified friends */
export const REFERRAL_MILESTONE = 2;
/** Mid-priced buffs with weights: the ×5 luck potion is strong, so it drops
 *  rarely (~10%); speed and money are the everyday rolls */
const REF_BUFF_POOL: Array<{ id: ShopItemId; weight: number }> = [
  { id: 'luck_x5', weight: 1 },
  { id: 'speed_10', weight: 5 },
  { id: 'money_10', weight: 4 },
];

/** Weighted random pick from the referral buff pool (~10% luck_x5 / 50% speed / 40% money) */
export function pickRefBuff(rng: () => number = Math.random): ShopItemId {
  const total = REF_BUFF_POOL.reduce((s, w) => s + w.weight, 0);
  let roll = rng() * total;
  for (const w of REF_BUFF_POOL) {
    roll -= w.weight;
    if (roll < 0) return w.id;
  }
  return REF_BUFF_POOL[REF_BUFF_POOL.length - 1]!.id;
}
/** Activity gaps longer than this count as this much — a player returning
 *  after hours must not be credited the whole absence */
const PLAY_GAP_CAP_MS = 90_000;

function dm(tgId: number, text: string): void {
  const bot = getBot();
  if (!bot) return;
  void bot.api.sendMessage(tgId, text, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } }).catch(
    () => {},
  );
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function qualifiedCountOf(referrerId: number): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS c FROM referrals WHERE referrer_id = ? AND qualified_at IS NOT NULL')
      .get(referrerId) as { c: number }
  ).c;
}

/** Bind a freshly created account to its inviter. Refuses self-invites,
 *  unknown inviters and already-bound accounts */
export function bindReferral(userId: number, referrerId: number): boolean {
  if (userId === referrerId) return false;
  const referrer = db.prepare('SELECT id FROM users WHERE id = ?').get(referrerId) as { id: number } | undefined;
  if (!referrer) return false;
  const already =
    (db.prepare('SELECT 1 FROM referrals WHERE user_id = ?').get(userId) as unknown | undefined) !== undefined;
  if (already) return false;
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO referrals (user_id, referrer_id, bound_at) VALUES (?, ?, ?)').run(
      userId,
      referrerId,
      Date.now(),
    );
    db.prepare('UPDATE users SET referrer_id = ? WHERE id = ? AND referrer_id IS NULL').run(referrerId, userId);
  });
  tx();

  // tell the inviter right away — unless the /start press in the bot already did
  const friend = db.prepare('SELECT tg_id, username FROM users WHERE id = ?').get(userId) as {
    tg_id: number;
    username: string | null;
  };
  const inviter = db.prepare('SELECT tg_id FROM users WHERE id = ?').get(referrerId) as { tg_id: number };
  const startRow = db.prepare('SELECT notified FROM referral_starts WHERE tg_id = ?').get(friend.tg_id) as
    | { notified: number }
    | undefined;
  if (!startRow?.notified) {
    const name = friend.username ? `@${esc(friend.username)}` : 'Новый игрок';
    dm(
      inviter.tg_id,
      [
        `🔗 По твоей ссылке перешёл <b>${name}</b>!`,
        '',
        `Он должен поиграть <b>5 минут</b> — как только выполнит, тебе начислят <b>${REFERRAL_MONEY_REWARD.toLocaleString('ru-RU')} ₽</b>.`,
        'Прогресс смотри в разделе «Реферальная система».',
      ].join('\n'),
    );
    db
      .prepare(
        `INSERT INTO referral_starts (tg_id, referrer_tg_id, notified, created_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(tg_id) DO UPDATE SET notified = 1`,
      )
      .run(friend.tg_id, inviter.tg_id, Date.now());
  }
  return true;
}

export interface ReferralStartResult {
  ok: boolean;
  /** true when this press is the first one and the inviter has been notified */
  notified: boolean;
  reason?: 'self' | 'no_inviter' | 'already_bound';
}

/** A friend pressed /start ref_<tgId> in the bot — the trusted signal: notify
 *  the inviter immediately (once) and remember the binding for account creation */
export function recordReferralStart(friendTgId: number, referrerTgId: number): ReferralStartResult {
  if (friendTgId === referrerTgId) return { ok: false, notified: false, reason: 'self' };
  const referrer = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(referrerTgId) as
    | { id: number }
    | undefined;
  if (!referrer) return { ok: false, notified: false, reason: 'no_inviter' };
  const friend = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(friendTgId) as { id: number } | undefined;
  if (friend) {
    const bound =
      (db.prepare('SELECT 1 FROM referrals WHERE user_id = ?').get(friend.id) as unknown | undefined) !== undefined ||
      (db.prepare('SELECT referrer_id FROM users WHERE id = ?').get(friend.id) as { referrer_id: number | null })
        .referrer_id !== null;
    if (bound) return { ok: false, notified: false, reason: 'already_bound' };
  }
  const existing = db.prepare('SELECT notified FROM referral_starts WHERE tg_id = ?').get(friendTgId) as
    | { notified: number }
    | undefined;
  if (existing?.notified) return { ok: true, notified: false };
  db
    .prepare(
      `INSERT INTO referral_starts (tg_id, referrer_tg_id, notified, created_at) VALUES (?, ?, 1, ?)
       ON CONFLICT(tg_id) DO UPDATE SET notified = 1`,
    )
    .run(friendTgId, referrerTgId, Date.now());
  const inviter = db.prepare('SELECT tg_id FROM users WHERE id = ?').get(referrer.id) as { tg_id: number };
  dm(
    inviter.tg_id,
    [
      `🔗 По твоей ссылке перешёл друг и нажал «Старт»!`,
      '',
      `Теперь ему нужно поиграть <b>5 минут</b> — как только выполнит, тебе начислят <b>${REFERRAL_MONEY_REWARD.toLocaleString('ru-RU')} ₽</b>.`,
      'Прогресс смотри в разделе «Реферальная система».',
    ].join('\n'),
  );
  return { ok: true, notified: true };
}

/** Bind a freshly created account from its trusted /start ref_ record (the
 *  friend may open the mini app without the startapp deep link) */
export function bindFromStartRecord(userId: number, tgId: number): boolean {
  const record = db.prepare('SELECT referrer_tg_id FROM referral_starts WHERE tg_id = ?').get(tgId) as
    | { referrer_tg_id: number }
    | undefined;
  if (!record) return false;
  const referrer = db.prepare('SELECT id FROM users WHERE tg_id = ?').get(record.referrer_tg_id) as
    | { id: number }
    | undefined;
  if (!referrer) return false;
  return bindReferral(userId, referrer.id);
}

const lastPlay = new Map<number, number>();

/** Activity gaps shorter than this are not written yet — an actively playing
 *  client makes frequent requests, crediting happens in ~30 s buckets */
const PLAY_WRITE_GAP_MS = 30_000;

/** Called from the auth flow (authenticated API activity): accumulate active
 *  playtime and fire referral rewards when thresholds are crossed */
export function accumulatePlaytime(userId: number, now: number = Date.now()): void {
  const prev = lastPlay.get(userId);
  if (prev === undefined) {
    // first request is just the baseline
    lastPlay.set(userId, now);
    return;
  }
  const deltaMs = now - prev;
  // sub-bucket gap: do NOT move the baseline — partial buckets keep piling up,
  // so an actively playing client accrues real time despite frequent requests
  if (deltaMs < PLAY_WRITE_GAP_MS) return;
  const creditedMs = Math.min(PLAY_GAP_CAP_MS, deltaMs);
  lastPlay.set(userId, now);
  db.prepare('UPDATE users SET play_seconds = play_seconds + ? WHERE id = ?').run(
    Math.round(creditedMs / 1000),
    userId,
  );
  checkReferral(userId);
}

/** Pay the inviter when this player's playtime first crosses the goal line */
function checkReferral(userId: number): void {
  const row = db
    .prepare('SELECT referrer_id, qualified_at FROM referrals WHERE user_id = ?')
    .get(userId) as { referrer_id: number; qualified_at: number | null } | undefined;
  if (!row || row.qualified_at !== null) return;
  const play = (db.prepare('SELECT play_seconds FROM users WHERE id = ?').get(userId) as { play_seconds: number })
    .play_seconds;
  if (play < REFERRAL_PLAYTIME_SECONDS) return;

  const friend = db.prepare('SELECT tg_id, username FROM users WHERE id = ?').get(userId) as {
    tg_id: number;
    username: string | null;
  };
  const inviter = db.prepare('SELECT tg_id FROM users WHERE id = ?').get(row.referrer_id) as
    | { tg_id: number }
    | undefined;
  if (!inviter) return;

  const tx = db.transaction(() => {
    db.prepare('UPDATE referrals SET qualified_at = ? WHERE user_id = ? AND qualified_at IS NULL').run(
      Date.now(),
      userId,
    );
    db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(REFERRAL_MONEY_REWARD, row.referrer_id);
  });
  tx();
  const name = friend.username ? `@${esc(friend.username)}` : 'Твой друг';
  const qualified = qualifiedCountOf(row.referrer_id);
  const toNext =
    REFERRAL_MILESTONE - (qualified % REFERRAL_MILESTONE) === REFERRAL_MILESTONE
      ? REFERRAL_MILESTONE
      : REFERRAL_MILESTONE - (qualified % REFERRAL_MILESTONE);
  dm(
    inviter.tg_id,
    [
      `🤝 <b>${name}</b> поиграл 5 минут по твоей ссылке!`,
      `На баланс начислено <b>${REFERRAL_MONEY_REWARD.toLocaleString('ru-RU')} ₽</b>.`,
      `Друзей с зачётом: <b>${qualified}</b>. Ещё <b>${toNext}</b> — и случайный бафф твой.`,
    ].join('\n'),
  );

  // buff milestone: every REFERRAL_MILESTONE qualified friends → one random buff
  const milestones = Math.floor(qualified / REFERRAL_MILESTONE);
  const me = db.prepare('SELECT ref_buff_paid FROM users WHERE id = ?').get(row.referrer_id) as {
    ref_buff_paid: number;
  };
  let paid = me.ref_buff_paid;
  while (paid < milestones) {
    const pick = pickRefBuff();
    grantItem(row.referrer_id, pick);
    paid++;
    if (inviter.tg_id) {
      dm(
        inviter.tg_id,
        [
          `🎉 <b>${REFERRAL_MILESTONE}</b> друзей выполнили 5 минут — награда за них твоя!`,
          `Случайный бафф: <b>${SHOP_ITEMS[pick].name}</b> — уже ждёт в инвентаре.`,
        ].join('\n'),
      );
    }
  }
  if (paid !== me.ref_buff_paid) {
    db.prepare('UPDATE users SET ref_buff_paid = ? WHERE id = ?').run(paid, row.referrer_id);
  }
}

export interface ReferralInfo {
  invited: number;
  qualified: number;
  buffMilestonesPaid: number;
  /** Progress toward the next buff milestone (done = target → it just closed) */
  nextMilestone: { done: number; target: number };
}

export function referralInfo(userId: number): ReferralInfo {
  const invited = (
    db.prepare('SELECT COUNT(*) AS c FROM referrals WHERE referrer_id = ?').get(userId) as { c: number }
  ).c;
  const qualified = (
    db
      .prepare('SELECT COUNT(*) AS c FROM referrals WHERE referrer_id = ? AND qualified_at IS NOT NULL')
      .get(userId) as { c: number }
  ).c;
  const { ref_buff_paid: paid } = db.prepare('SELECT ref_buff_paid FROM users WHERE id = ?').get(userId) as {
    ref_buff_paid: number;
  };
  const done = qualified === 0 ? 0 : qualified % REFERRAL_MILESTONE === 0 ? REFERRAL_MILESTONE : qualified % REFERRAL_MILESTONE;
  return {
    invited,
    qualified,
    buffMilestonesPaid: paid,
    nextMilestone: { done, target: REFERRAL_MILESTONE },
  };
}
