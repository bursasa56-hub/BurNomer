/** Shared helpers of the admin sections */

const MSK: Intl.DateTimeFormatOptions = { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' };

/** Full Moscow date + time: «20 декабря, 14:00» */
export function formatMsk(ms: number): string {
  return new Date(ms).toLocaleString('ru-RU', MSK);
}

/** Short Moscow date only: «20 дек.» (season times are shown in MSK everywhere) */
export function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Europe/Moscow' });
}

/** Error → toast text */
export function errorText(e: unknown, fallback = 'Ошибка'): string {
  return e instanceof Error ? e.message : fallback;
}
