/** Daily login rewards: a 7-day cycle of money rewards.
 *  Claim is available once per calendar day (UTC); skipping a day resets
 *  the cycle; after day 7 the calendar starts over from day 1. */

export const DAILY_REWARDS = [10_000, 20_000, 30_000, 50_000, 75_000, 100_000, 200_000];

export const DAILY_CYCLE = 7;

export interface DailyRewardState {
  /** Days already claimed in the current cycle (0–7) */
  streak: number;
  /** Already claimed today */
  claimedToday: boolean;
  /** Day of the cycle claimable right now (1–7), null when claimed today */
  day: number | null;
  /** Money reward for the claimable day, null when claimed today */
  reward: number | null;
}

/** YYYY-MM-DD key in UTC */
export function dailyDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function shiftDateKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, (m! - 1), d!) + days * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

/** Pure streak logic: given the last claim date key, today's key and the
 *  claimed-days count, returns the day of the cycle to claim now (1–7)
 *  or null when today's reward is already claimed. */
export function dailyDayToClaim(
  lastClaimKey: string | null,
  todayKey: string,
  claimedDays: number,
): number | null {
  if (lastClaimKey === todayKey) return null;
  const continues = lastClaimKey !== null && shiftDateKey(lastClaimKey, 1) === todayKey;
  if (!continues) return 1;
  return claimedDays >= DAILY_CYCLE ? 1 : claimedDays + 1;
}

/** Build the client-facing daily reward state */
export function dailyStateFor(lastClaimMs: number | null, nowMs: number, claimedDays: number): DailyRewardState {
  const lastKey = lastClaimMs === null ? null : dailyDateKey(lastClaimMs);
  const today = dailyDateKey(nowMs);
  if (lastKey === today) {
    return { streak: claimedDays, claimedToday: true, day: null, reward: null };
  }
  const continues = lastKey !== null && shiftDateKey(lastKey, 1) === today;
  const day = continues ? (claimedDays >= DAILY_CYCLE ? 1 : claimedDays + 1) : 1;
  const streak = continues ? claimedDays : 0;
  return { streak, claimedToday: false, day, reward: DAILY_REWARDS[day - 1] ?? null };
}
