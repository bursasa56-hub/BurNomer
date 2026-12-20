/** «Блатные» номера: расшифровки ТОЛЬКО трёх известных спецсерий
 *  (ЕКХ / АМР / ВОР — BLAT_SERIES в plate.ts). Всё остальное — обычные
 *  номера без расшифровок */
import { BLAT_SERIES, toCyrillic, type BlatSeriesInfo } from './plate';

export type { BlatSeriesInfo };

/** Известная спецсерия по трём буквам номера (L1 + суффикс), иначе null */
export function blatSeries(chars: string): { series: string; info: BlatSeriesInfo } | null {
  const series = chars[0]! + chars[4]! + chars[5]!;
  const info = BLAT_SERIES[series];
  return info ? { series, info } : null;
}

/** Готовый текст расшифровки блатного номера для показа игроку, null —
 *  номер не из спецсерий (ЕКХ / АМР / ВОР) */
export function blatDecodeText(chars: string, region: string): string | null {
  const series = blatSeries(chars);
  if (!series) return null;
  const moscow = series.info.regions && !series.info.regions.includes(region);
  return (
    `${toCyrillic(series.series)} — народная расшифровка «${series.info.decode}». ` +
    `Историческая связь: ${series.info.org}.` +
    (moscow ? ' Эта связь описана для московских кодов, а не для этого региона.' : '')
  );
}

/** Показывать ли расшифровку: только спецсерии ЕКХ / АМР / ВОР на мифик и
 *  выше. Все прочие номера — без расшифровок */
export function showBlatDecode(chars: string, rarity: string): boolean {
  return blatSeries(chars) !== null && ['mythic', 'legendary', 'secret'].includes(rarity);
}
