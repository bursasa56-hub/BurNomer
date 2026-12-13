/** Anti-autoclicker: an API request from a clicker is indistinguishable from a
 *  human/legit-autospin request, so decisions stay with the owner. The server
 *  only flags inhuman session patterns: very long uninterrupted spin runs
 *  (gap ≤ cooldown + tolerance) with no other actions. */
import { db, type SeasonRow, type UserRow } from './db/index.js';
import { notifyOwner } from './seasonGifts.js';

const MIN_RUN_MINUTES = 120;
// Window invariants: MIN_RUN_SPINS (150) ≤ window (2000), and
// window × maxGap (cooldown 1000 ms + tolerance 3000 ms ≈ 4 s) ≈ 2.2 h
// ≥ MIN_RUN_MINUTES (120), so a flaggable run is always observable.
const MIN_RUN_SPINS = 150;
const GAP_TOLERANCE_MS = 3_000;

export function checkSpinPattern(season: SeasonRow, user: UserRow, cooldownMs: number): void {
  const rows = db
    .prepare(
      `SELECT created_at FROM season_spins WHERE season_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 2000`,
    )
    .all(season.id, user.id) as Array<{ created_at: number }>;
  if (rows.length < MIN_RUN_SPINS) return;
  // Walk newest → oldest, tracking the longest run of near-cooldown gaps
  let runCount = 1;
  let runStart = rows[0]!.created_at;
  let bestCount = 1;
  let bestStart = runStart;
  let bestEnd = runStart;
  for (let i = 1; i < rows.length; i++) {
    const gap = rows[i - 1]!.created_at - rows[i]!.created_at;
    if (gap <= cooldownMs + GAP_TOLERANCE_MS) {
      runCount++;
      runStart = rows[i]!.created_at;
    } else {
      runCount = 1;
      runStart = rows[i]!.created_at;
    }
    if (runCount > bestCount) {
      bestCount = runCount;
      bestStart = runStart;
      bestEnd = rows[i - 1]!.created_at;
    }
  }
  const runMinutes = (bestEnd - bestStart) / 60_000;
  if (bestCount < MIN_RUN_SPINS || runMinutes < MIN_RUN_MINUTES) return;
  const unresolved = db
    .prepare('SELECT 1 FROM season_flags WHERE season_id = ? AND user_id = ? AND resolved = 0')
    .get(season.id, user.id);
  if (unresolved) return;
  const reason = `Непрерывные прокрутки ${Math.round(runMinutes)} мин (${bestCount} шт) без пауз`;
  db.prepare(
    `INSERT INTO season_flags (season_id, user_id, reason, spins, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).run(season.id, user.id, reason, bestCount, Date.now());
  const name = user.username ? `@${user.username}` : `Игрок ${user.tg_id}`;
  void notifyOwner(
    `⚠️ Подозрение на автокликер\n${name} — ${reason}.\nАдминка розыгрыша → «Подозрительные аккаунты».`,
  );
}
