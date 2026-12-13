/** Daily login rewards: a 7-day cycle of money rewards.
 *  Claim unlocks 24 hours after the previous claim (rolling timer, not a
 *  calendar day); claiming later than 48 hours after the previous claim
 *  resets the cycle; after day 7 the cycle starts over from day 1. */

export const DAILY_REWARDS = [10_000, 20_000, 30_000, 50_000, 75_000, 100_000, 200_000];

export const DAILY_CYCLE = 7;

/** Claim unlocks this long after the previous claim */
export const DAILY_COOLDOWN_MS = 24 * 3_600_000;

/** Claiming later than this after the previous claim resets the streak */
export const DAILY_STREAK_BREAK_MS = 48 * 3_600_000;

export interface DailyRewardState {
  /** Days already claimed in the current cycle (0–7) */
  streak: number;
  /** Claimed within the current 24h window */
  claimedToday: boolean;
  /** Timestamp when the next claim unlocks (null when claimable now) */
  nextClaimAt: number | null;
  /** Day of the cycle claimable right now (1–7), null while on cooldown */
  day: number | null;
  /** Money reward for the claimable day, null while on cooldown */
  reward: number | null;
}

/** Pure claim logic: returns the day of the cycle to claim now (1–7)
 *  or null when the reward is still on the 24h cooldown. */
export function dailyDayToClaim(
  lastClaimMs: number | null,
  nowMs: number,
  claimedDays: number,
): number | null {
  if (lastClaimMs !== null && nowMs < lastClaimMs + DAILY_COOLDOWN_MS) return null;
  const continues = lastClaimMs !== null && nowMs <= lastClaimMs + DAILY_STREAK_BREAK_MS;
  if (!continues) return 1;
  return claimedDays >= DAILY_CYCLE ? 1 : claimedDays + 1;
}

/** Build the client-facing daily reward state */
export function dailyStateFor(lastClaimMs: number | null, nowMs: number, claimedDays: number): DailyRewardState {
  const cooldownEnd = lastClaimMs === null ? null : lastClaimMs + DAILY_COOLDOWN_MS;
  if (cooldownEnd !== null && nowMs < cooldownEnd) {
    return { streak: claimedDays, claimedToday: true, nextClaimAt: cooldownEnd, day: null, reward: null };
  }
  const day = dailyDayToClaim(lastClaimMs, nowMs, claimedDays)!;
  const continues = lastClaimMs !== null && nowMs <= lastClaimMs + DAILY_STREAK_BREAK_MS;
  const streak = continues ? claimedDays : 0;
  return { streak, claimedToday: false, nextClaimAt: null, day, reward: DAILY_REWARDS[day - 1] ?? null };
}
