/** «Блатные» номера: народные расшифровки известных серий и особый статус
 *  трёх одинаковых цифр. Серии (BLAT_SERIES в plate.ts) и любые три
 *  одинаковые цифры — легендарные; при выбивании показывается расшифровка */
import { BLAT_SERIES, toCyrillic, type BlatSeriesInfo } from './plate';

export type { BlatSeriesInfo };

/** Блатная расшифровка отдельной буквы — для «трёх одинаковых» без серии */
export const BLAT_LETTERS: Record<string, string> = {
  A: 'Авторитет',
  B: 'Блат',
  E: 'Еду',
  K: 'Кручу',
  M: 'Менты',
  H: 'Начальник',
  O: 'Особый',
  P: 'Прокурор',
  C: 'Секретно',
  T: 'Тормози',
  Y: 'Уполномочен',
  X: 'Хочу',
};

/** Цифры номера — три одинаковые (777, 555, 111…) */
export function blatDigits(chars: string): boolean {
  return chars[1] === chars[2] && chars[2] === chars[3];
}

/** Известная спецсерия по трём буквам номера (L1 + суффикс), иначе null */
export function blatSeries(chars: string): { series: string; info: BlatSeriesInfo } | null {
  const series = chars[0]! + chars[4]! + chars[5]!;
  const info = BLAT_SERIES[series];
  return info ? { series, info } : null;
}

/** Готовый текст расшифровки блатного номера для показа игроку, null —
 *  номер не блатный. Серии печатаются с народной расшифровкой и ведомством;
 *  для прочих «трёх одинаковых» буквы расшифровываются по одной */
export function blatDecodeText(chars: string, region: string): string | null {
  const series = blatSeries(chars);
  if (series) {
    const moscow = series.info.regions && !series.info.regions.includes(region);
    return (
      `${toCyrillic(series.series)} — народная расшифровка «${series.info.decode}». ` +
      `Историческая связь: ${series.info.org}.` +
      (moscow ? ' Эта связь описана для московских кодов, а не для этого региона.' : '')
    );
  }
  if (blatDigits(chars)) {
    const words = [chars[0]!, chars[4]!, chars[5]!].map((ch) => BLAT_LETTERS[ch] ?? ch);
    return (
      `${toCyrillic(chars[0]! + chars[4]! + chars[5]!)} — «${words.join(' · ')}». ` +
      `Цифры ${chars[1]}${chars[2]}${chars[3]} — три одинаковые, блатной номер.`
    );
  }
  return null;
}

/** Показывать ли расшифровку: спецсерия на мифик и выше (по факту
 *  легендарные), а также три одинаковые цифры без серии — блатная
 *  расшифровка по буквам (К777ВМ и т.п.). Для А111АА-подобных
 *  (буквы все одинаковые) построчная расшифровка не нужна */
export function showBlatDecode(chars: string, rarity: string): boolean {
  const lettersAllSame = chars[0] === chars[4] && chars[4] === chars[5];
  if (blatDigits(chars) && !lettersAllSame) return true;
  return blatSeries(chars) !== null && ['mythic', 'legendary', 'secret'].includes(rarity);
}
