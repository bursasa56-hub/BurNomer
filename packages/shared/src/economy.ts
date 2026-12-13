export const START_BALANCE = 50_000;
export const SPIN_COST = 2_500;
/** Telegram id of the bot owner — the only player who sees the admin panel */
export const ADMIN_TG_ID = 2_111_706_717;
/** Fraction of rarity oneIn values shown in UI, kept here for consistency */
export const CURRENCY = '₽';
/** Broke-player safety net: one free spin every 10 minutes while the
 *  balance cannot cover a single spin */
export const FREE_SPIN_INTERVAL_MS = 10 * 60_000;

/** ms left until the next free spin (0 = ready) */
export function freeSpinWaitMs(lastFreeSpinAt: number | null, now: number): number {
  if (lastFreeSpinAt === null) return 0;
  return Math.max(0, FREE_SPIN_INTERVAL_MS - (now - lastFreeSpinAt));
}

export function formatMoney(value: number): string {
  return `${Math.round(value).toLocaleString('ru-RU')} ${CURRENCY}`;
}
