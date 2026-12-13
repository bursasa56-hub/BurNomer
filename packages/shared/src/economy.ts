export const START_BALANCE = 50_000;
export const SPIN_COST = 2_500;
/** Telegram id of the bot owner — the only player who sees the admin panel */
export const ADMIN_TG_ID = 2_111_706_717;
/** Fraction of rarity oneIn values shown in UI, kept here for consistency */
export const CURRENCY = '₽';

export function formatMoney(value: number): string {
  return `${Math.round(value).toLocaleString('ru-RU')} ${CURRENCY}`;
}
