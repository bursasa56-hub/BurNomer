/** Battle pass: monthly 100-level pass with free/premium reward tracks.
 *  XP comes from quests only (1000 XP = 1 level). Launching a new pass
 *  wipes every player's XP and premium — a clean slate by design */
import {
  MAX_PASS_LEVEL,
  passLevelFromXp,
  discountedPrice,
  type AdminPassFull,
  type AdminPassInfo,
  type AdminPassState,
  type PassInfo,
  type PassLevelRewards,
  type PassRewardKind,
  type PassScreenData,
  type PassTrack,
} from '@burnomer/shared';
import { db, type PassRow, type UserRow } from './db/index.js';
import { discountPercentFor } from './discounts.js';
import { broadcastPassPhoto, broadcastText, passBannerPath, postPassToChannel, postToChannel } from './notify.js';
import { pushToastToAll, questStates } from './quests.js';

export function getActivePass(): PassRow | null {
  return (
    (db.prepare("SELECT * FROM passes WHERE status = 'active' ORDER BY id DESC LIMIT 1").get() as PassRow | undefined) ??
    null
  );
}

export function passInfoOf(row: PassRow): PassInfo {
  return { id: row.id, name: row.name, startsAt: row.starts_at, endsAt: row.ends_at, premiumPriceStars: row.premium_price_stars };
}

export function passLevelsOf(passId: number): PassLevelRewards[] {
  const rows = db.prepare('SELECT level, track, kind, value FROM pass_rewards WHERE pass_id = ?').all(passId) as Array<{
    level: number;
    track: PassTrack;
    kind: PassRewardKind;
    value: string;
  }>;
  const byLevel = new Map<number, PassLevelRewards>();
  for (let l = 1; l <= MAX_PASS_LEVEL; l++) byLevel.set(l, { level: l, free: null, premium: null });
  for (const r of rows) {
    const entry = byLevel.get(r.level);
    if (!entry) continue;
    if (r.track === 'free') entry.free = { kind: r.kind, value: r.value };
    else entry.premium = { kind: r.kind, value: r.value };
  }
  return [...byLevel.values()];
}

/** Fresh user row: XP/premium/streak can change between the auth fetch and a
 *  pass call, so these functions never trust the caller's possibly stale snapshot */
function freshUser(userId: number): UserRow {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
}

export function getPassState(user: UserRow): PassScreenData {
  const u = freshUser(user.id);
  const pass = getActivePass();
  if (!pass) {
    return {
      pass: null,
      premium: false,
      premiumPrice: 0,
      premiumOriginal: 0,
      xp: user.pass_xp,
      level: passLevelFromXp(user.pass_xp),
      levels: [],
      claimed: [],
      quests: { daily: [], weekly: [] },
      streak: user.streak_days,
      questsResetIn: questsResetIn(),
    };
  }
  const claimedRows = db
    .prepare('SELECT level, track FROM pass_claims WHERE user_id = ? AND pass_id = ?')
    .all(u.id, pass.id) as Array<{ level: number; track: PassTrack }>;
  const premiumOriginal = pass.premium_price_stars;
  return {
    pass: passInfoOf(pass),
    premium: u.pass_premium_pass_id === pass.id,
    premiumPrice: discountedPrice(premiumOriginal, discountPercentFor('pass')),
    premiumOriginal,
    xp: u.pass_xp,
    level: passLevelFromXp(u.pass_xp),
    levels: passLevelsOf(pass.id),
    claimed: claimedRows.map((c) => `${c.level}:${c.track}`),
    quests: questStates(user.id),
    streak: u.streak_days,
    questsResetIn: questsResetIn(),
  };
}

/** ms until the next daily (midnight) and weekly (Monday 00:00) rotation */
function questsResetIn(): { daily: number; weekly: number } {
  const now = new Date();
  const mid = new Date(now);
  mid.setHours(24, 0, 0, 0);
  const mon = new Date(now);
  mon.setDate(mon.getDate() + ((8 - mon.getDay()) % 7 || 7));
  mon.setHours(0, 0, 0, 0);
  return { daily: mid.getTime() - now.getTime(), weekly: mon.getTime() - now.getTime() };
}

/** One transaction: wipe XP/premium/streak, promote the chosen draft.
 *  Blocked while another pass is active — finish it first */
export function launchPass(draftId: number): { ok: true; pass: PassRow } | { ok: false; error: string } {
  const draft = db
    .prepare("SELECT * FROM passes WHERE id = ? AND status = 'draft'")
    .get(draftId) as PassRow | undefined;
  if (!draft) return { ok: false, error: 'Черновик не найден (возможно, уже запущен)' };
  if (getActivePass()) return { ok: false, error: 'Уже идёт другой пасс — сначала заверши его' };
  const now = Date.now();
  const endsAt = Math.max(draft.ends_at, now + 3_600_000);
  const tx = db.transaction((): PassRow => {
    db.prepare('UPDATE users SET pass_xp = 0, pass_premium_pass_id = NULL, streak_days = 0, last_active_date = NULL').run();
    db.prepare("UPDATE passes SET status = 'active', starts_at = ?, ends_at = ? WHERE id = ?").run(now, endsAt, draft.id);
    return db.prepare('SELECT * FROM passes WHERE id = ?').get(draft.id) as PassRow;
  });
  const pass = tx();
  // in-app toast for every player — shows on their next state fetch
  pushToastToAll(`🎫 ${pass.name} начался! Выполняй задания и забирай награды`);
  return { ok: true, pass };
}

/** Admin: copy any pass (draft or current) into a NEW draft with the same
 *  rewards, name + «(копия)», same duration */
export function duplicatePass(sourceId: number): { ok: true; draft: PassRow } | { ok: false; error: string } {
  const src = db.prepare('SELECT * FROM passes WHERE id = ?').get(sourceId) as PassRow | undefined;
  if (!src) return { ok: false, error: 'Пасс не найден' };
  const now = Date.now();
  const dur = Math.max(86_400_000, src.ends_at - src.starts_at);
  const name = (src.name + ' (копия)').slice(0, 40);
  const info = db
    .prepare(
      "INSERT INTO passes (name, starts_at, ends_at, premium_price_stars, status, created_at) VALUES (?, ?, ?, ?, 'draft', ?)",
    )
    .run(name, now, now + dur, src.premium_price_stars, now);
  const id = Number(info.lastInsertRowid);
  db.prepare(
    'INSERT INTO pass_rewards (pass_id, level, track, kind, value) SELECT ?, level, track, kind, value FROM pass_rewards WHERE pass_id = ?',
  ).run(id, sourceId);
  return { ok: true, draft: db.prepare('SELECT * FROM passes WHERE id = ?').get(id) as PassRow };
}

/** Admin: create a NEW draft, or update an existing one's meta via draftId.
 *  Drafts never reach players until launched */
export function savePassDraft(input: {
  draftId?: number;
  name?: string;
  startsAt?: number;
  endsAt?: number;
  endsInDays?: number;
  premiumPriceStars?: number;
}): { ok: true; draft: PassRow } | { ok: false; error: string } {
  const name = (input.name ?? 'BurPass').trim().slice(0, 40) || 'BurPass';
  const premium = Math.round(input.premiumPriceStars ?? 1000);
  if (!Number.isFinite(premium) || premium < 1) return { ok: false, error: 'Некорректная цена премиума' };
  const now = Date.now();
  if (input.draftId) {
    const draft = db
      .prepare("SELECT * FROM passes WHERE id = ? AND status = 'draft'")
      .get(input.draftId) as PassRow | undefined;
    if (!draft) return { ok: false, error: 'Черновик не найден' };
    const startsAt = Math.round(input.startsAt ?? draft.starts_at);
    const endsAt = Math.round(input.endsAt ?? (input.endsInDays ? now + input.endsInDays * 86_400_000 : draft.ends_at));
    if (endsAt <= startsAt) return { ok: false, error: 'Конец пасса должен быть позже старта' };
    db.prepare('UPDATE passes SET name = ?, starts_at = ?, ends_at = ?, premium_price_stars = ? WHERE id = ?').run(
      name,
      startsAt,
      endsAt,
      premium,
      draft.id,
    );
    return { ok: true, draft: db.prepare('SELECT * FROM passes WHERE id = ?').get(draft.id) as PassRow };
  }
  const startsAt = Math.round(input.startsAt ?? now);
  const endsAt = Math.round(input.endsAt ?? (input.endsInDays ? now + input.endsInDays * 86_400_000 : now + 30 * 86_400_000));
  if (endsAt <= startsAt) return { ok: false, error: 'Конец пасса должен быть позже старта' };
  const info = db
    .prepare(
      "INSERT INTO passes (name, starts_at, ends_at, premium_price_stars, status, created_at) VALUES (?, ?, ?, ?, 'draft', ?)",
    )
    .run(name, startsAt, endsAt, premium, now);
  return { ok: true, draft: db.prepare('SELECT * FROM passes WHERE id = ?').get(info.lastInsertRowid) as PassRow };
}

export function setPassReward(
  passId: number,
  level: number,
  track: PassTrack,
  kind: PassRewardKind | null,
  value: string | null,
): { ok: true } | { ok: false; error: string } {
  const pass = db.prepare('SELECT * FROM passes WHERE id = ?').get(passId) as PassRow | undefined;
  if (!pass) return { ok: false, error: 'Пасс не найден' };
  if (pass.status === 'finished') return { ok: false, error: 'Пасс уже завершён' };
  if (!Number.isInteger(level) || level < 1 || level > MAX_PASS_LEVEL) return { ok: false, error: 'Уровень 1..50' };
  if (kind === null) {
    db.prepare('DELETE FROM pass_rewards WHERE pass_id = ? AND level = ? AND track = ?').run(passId, level, track);
    return { ok: true };
  }
  if (!value || value.length === 0) return { ok: false, error: 'Пустая награда' };
  if (kind === 'money' && (!Number.isFinite(Number(value)) || Number(value) < 1)) return { ok: false, error: 'Некорректная сумма' };
  db.prepare(
    `INSERT INTO pass_rewards (pass_id, level, track, kind, value) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(pass_id, level, track) DO UPDATE SET kind = excluded.kind, value = excluded.value`,
  ).run(passId, level, track, kind, value);
  return { ok: true };
}

/** Admin: delete a draft (rewards cascade away). Active/finished passes
 *  are never deletable — finish the active one first */
export function deleteDraft(draftId: number): { ok: true } | { ok: false; error: string } {
  const res = db.prepare("DELETE FROM passes WHERE id = ? AND status = 'draft'").run(draftId);
  if (res.changes === 0) return { ok: false, error: 'Черновик не найден (активный пасс удалять нельзя)' };
  return { ok: true };
}

/** Admin: finish the active pass early (like the scheduler auto-finish).
 *  XP freezes at the current value; unclaimed rewards burn */
export function finishActivePass(): { ok: true } | { ok: false; error: string } {
  const res = db.prepare("UPDATE passes SET status = 'finished' WHERE status = 'active'").run();
  if (res.changes === 0) return { ok: false, error: 'Нет активного пасса' };
  return { ok: true };
}

/** Mark the buyer as premium (payment webhook / dev buy). Retroactive: every
 *  already-reached premium level becomes claimable */
export function grantPremium(userId: number, passId: number): void {
  db.prepare('UPDATE users SET pass_premium_pass_id = ? WHERE id = ?').run(passId, userId);
}

export function claimPassReward(
  user: UserRow,
  level: number,
  track: PassTrack,
): { ok: true; claimed: string } | { ok: false; error: string } {
  const u = freshUser(user.id);
  const pass = getActivePass();
  if (!pass) return { ok: false, error: 'Пасс не активен' };
  if (track === 'premium' && u.pass_premium_pass_id !== pass.id) return { ok: false, error: 'Нужен платный пропуск' };
  if (!Number.isInteger(level) || level < 1 || level > MAX_PASS_LEVEL) return { ok: false, error: 'Неверный уровень' };
  if (level > passLevelFromXp(u.pass_xp)) return { ok: false, error: 'Уровень ещё не открыт' };
  const reward = db
    .prepare('SELECT kind, value FROM pass_rewards WHERE pass_id = ? AND level = ? AND track = ?')
    .get(pass.id, level, track) as { kind: PassRewardKind; value: string } | undefined;
  if (!reward) return { ok: false, error: 'На этом уровне нет награды' };
  const tx = db.transaction((): { ok: true } | { ok: false; error: string } => {
    const ins = db
      .prepare('INSERT OR IGNORE INTO pass_claims (user_id, pass_id, level, track, claimed_at) VALUES (?, ?, ?, ?, ?)')
      .run(user.id, pass.id, level, track, Date.now());
    if (ins.changes === 0) return { ok: false, error: 'Награда уже собрана' };
    if (reward.kind === 'money') {
      db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(Math.round(Number(reward.value)), user.id);
    } else {
      db.prepare(
        'INSERT INTO items (user_id, item_id, qty) VALUES (?, ?, 1) ON CONFLICT(user_id, item_id) DO UPDATE SET qty = qty + 1',
      ).run(user.id, reward.value);
    }
    return { ok: true };
  });
  const res = tx();
  if (!res.ok) return res;
  return { ok: true, claimed: `${level}:${track}` };
}

/** How many rewards the player can collect right now (hero badge) */
export function countClaimable(user: UserRow): number {
  const u = freshUser(user.id);
  const pass = getActivePass();
  if (!pass) return 0;
  const level = passLevelFromXp(u.pass_xp);
  const claimed = db
    .prepare("SELECT level || ':' || track AS k FROM pass_claims WHERE user_id = ? AND pass_id = ?")
    .all(u.id, pass.id) as Array<{ k: string }>;
  const claimedSet = new Set(claimed.map((c) => c.k));
  const rewards = db
    .prepare('SELECT level, track FROM pass_rewards WHERE pass_id = ?')
    .all(pass.id) as Array<{ level: number; track: PassTrack }>;
  let count = 0;
  for (const r of rewards) {
    if (r.level > level) continue;
    if (r.track === 'premium' && u.pass_premium_pass_id !== pass.id) continue;
    if (!claimedSet.has(`${r.level}:${r.track}`)) count++;
  }
  return count;
}

/** Admin overview: the active pass + the draft, both with full level rewards */
export function adminPassState(): AdminPassState {
  const build = (row: PassRow): AdminPassFull => {
    const info: AdminPassInfo = {
      ...passInfoOf(row),
      status: row.status,
      premiumBuyers: (db.prepare('SELECT COUNT(*) AS c FROM users WHERE pass_premium_pass_id = ?').get(row.id) as { c: number }).c,
    };
    return { ...info, levels: passLevelsOf(row.id) };
  };
  const current = db.prepare("SELECT * FROM passes WHERE status = 'active' ORDER BY id DESC LIMIT 1").get() as PassRow | undefined;
  const drafts = db
    .prepare("SELECT * FROM passes WHERE status = 'draft' ORDER BY id ASC")
    .all() as PassRow[];
  return { current: current ? build(current) : null, drafts: drafts.map(build) };
}

// ---------- scheduler: auto-start drafts, auto-finish expired ----------

let passSchedulerStarted = false;

export function startPassScheduler(): void {
  if (passSchedulerStarted) return;
  passSchedulerStarted = true;
  setInterval(passTick, 30_000).unref();
  console.log('[pass] scheduler started');
}

let lastPassCheckMinute = -1;

function passTick(): void {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  if (minute === lastPassCheckMinute) return;
  lastPassCheckMinute = minute;
  const active = getActivePass();
  if (active && active.ends_at <= now) {
    db.prepare("UPDATE passes SET status = 'finished' WHERE id = ?").run(active.id);
    console.log('[pass] active pass finished by scheduler');
    return;
  }
  if (!active) {
    const draft = db
      .prepare("SELECT * FROM passes WHERE status = 'draft' ORDER BY starts_at ASC, id ASC LIMIT 1")
      .get() as PassRow | undefined;
    if (draft && draft.starts_at <= now) {
      const res = launchPass(draft.id);
      if (res.ok) notifyPassStart(res.pass);
    }
  }
}

/** DM broadcast about the new pass: the BurPass banner photo with the
 *  announcement as caption; falls back to a plain text broadcast */
export function notifyPassStart(pass: PassRow): void {
  const name = escapeHtml(pass.name);
  const caption = [
    `🎫 <b>${name} — старт!</b>`,
    '',
    'Новый пасс уже в игре:',
    '• 50 уровней наград — бесплатные и платные',
    '• Ежедневные задания: +300 XP за каждое',
    '• Недельные задания: +1000 XP за каждое',
    '',
    '1000 XP = 1 уровень. Успей забрать всё!',
  ].join('\n');
  void (async () => {
    const banner = passBannerPath();
    if (banner) {
      // channel first: a single fast post that also caches the photo file_id
      await postPassToChannel(banner, caption);
      const res = await broadcastPassPhoto(banner, caption);
      if (res.sent === 0) {
        await broadcastText(
          `🎫 <b>${name} — старт!</b>\n\nВыполняй задания, качай пасс и забирай награды!`,
          true,
          true,
        );
      }
    } else {
      await postToChannel(`🎫 <b>${name} — старт!</b>\n\nВыполняй задания, качай пасс и забирай награды!`, true);
      await broadcastText(`🎫 <b>${name} — старт!</b>\n\nВыполняй задания, качай пасс и забирай награды!`, true, true);
    }
  })().catch((e) => console.error('[pass] start broadcast failed:', e instanceof Error ? e.message : e));
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
