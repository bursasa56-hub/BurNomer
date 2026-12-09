import { RARITIES, Rarity, rollRarity } from './rarity';

/** Letters allowed on Russian plates (A B E K M H O P C T Y X) */
export const PLATE_LETTERS = ['A', 'B', 'E', 'K', 'M', 'H', 'O', 'P', 'C', 'T', 'Y', 'X'] as const;

export interface RegionInfo {
  code: string;
  mult: number;
}

/** Region codes used for generation, with price multipliers */
export const REGIONS: RegionInfo[] = [
  // Moscow
  { code: '77', mult: 1.2 },
  { code: '97', mult: 1.2 },
  { code: '99', mult: 1.2 },
  { code: '177', mult: 1.2 },
  { code: '197', mult: 1.2 },
  { code: '199', mult: 1.2 },
  { code: '777', mult: 2.0 },
  { code: '797', mult: 1.2 },
  { code: '79', mult: 1.0 },
  { code: '799', mult: 1.5 },
  // Saint Petersburg
  { code: '78', mult: 1.2 },
  { code: '98', mult: 1.2 },
  { code: '178', mult: 1.2 },
  { code: '198', mult: 1.2 },
  // Others (regular)
  { code: '01', mult: 2.0 },
  { code: '02', mult: 2.0 },
  { code: '03', mult: 2.0 },
  { code: '750', mult: 2.0 },
  { code: '16', mult: 1.0 },
  { code: '116', mult: 1.0 },
  { code: '1166', mult: 1.0 },
  { code: '716', mult: 1.0 },
  { code: '61', mult: 1.0 },
  { code: '161', mult: 1.0 },
  { code: '1611', mult: 1.0 },
  { code: '761', mult: 1.0 },
  { code: '23', mult: 1.0 },
  { code: '93', mult: 1.0 },
  { code: '123', mult: 1.0 },
  { code: '66', mult: 1.0 },
  { code: '96', mult: 1.0 },
  { code: '696', mult: 1.0 },
  { code: '196', mult: 1.0 },
  { code: '54', mult: 1.0 },
  { code: '154', mult: 1.0 },
  { code: '554', mult: 1.0 },
  { code: '36', mult: 1.0 },
  { code: '136', mult: 1.0 },
  { code: '536', mult: 1.0 },
  { code: '52', mult: 1.0 },
  { code: '152', mult: 1.0 },
  { code: '552', mult: 1.0 },
  { code: '50', mult: 1.0 },
  { code: '90', mult: 1.0 },
  { code: '150', mult: 1.0 },
  { code: '190', mult: 1.0 },
  { code: '905', mult: 1.0 },
  { code: '125', mult: 1.0 },
  { code: '46', mult: 1.0 },
  { code: '146', mult: 1.0 },
  { code: '39', mult: 1.0 },
  { code: '139', mult: 1.0 },
  { code: '409', mult: 1.0 },
];

export interface PlateModifiers {
  doubleLetters: boolean;
  twoDigits: boolean;
  threeDigits: boolean;
  palindrome: boolean;
  old: boolean;
}

export interface PlateModifiersDetail {
  id: keyof PlateModifiers | 'quality';
  label: string;
  mult: number;
}

export interface GeneratedPlate {
  /** e.g. "Y023MC" */
  chars: string;
  region: string;
  rarity: Rarity;
  /** quality roll 0.5–1.0 */
  quality: number;
  modifiers: PlateModifiers;
  modifiersDetail: PlateModifiersDetail[];
  price: number;
}

export const MODIFIER_LABELS: Record<keyof PlateModifiers, { label: string; mult: number }> = {
  doubleLetters: { label: 'Две буквы', mult: 1.5 },
  twoDigits: { label: 'Две цифры', mult: 1.3 },
  threeDigits: { label: 'Три цифры', mult: 3.0 },
  palindrome: { label: 'Симметрия', mult: 1.8 },
  old: { label: 'Старое', mult: 0.75 },
};

export function detectModifiers(chars: string, quality: number): PlateModifiers {
  const letters = [chars[0]!, chars[4]!, chars[5]!];
  const d1 = Number(chars[1]);
  const d2 = Number(chars[2]);
  const d3 = Number(chars[3]);
  const suffix = [letters[1]!, letters[2]!];

  const doubleLetters = suffix[0] === suffix[1];
  const threeDigits = d1 === d2 && d2 === d3;
  const twoDigits = !threeDigits && (d1 === d2 || d2 === d3 || d1 === d3);
  const palindrome = !threeDigits && d1 === d3;
  const old = quality < 0.5;

  return { doubleLetters, twoDigits, threeDigits, palindrome, old };
}

export function computePrice(rarity: Rarity, mods: PlateModifiers, quality: number, regionMult: number): number {
  const base = RARITIES[rarity].basePrice;
  let mult = 1;
  for (const key of Object.keys(MODIFIER_LABELS) as (keyof PlateModifiers)[]) {
    if (mods[key]) mult *= MODIFIER_LABELS[key].mult;
  }
  mult *= quality;
  mult *= regionMult;
  return Math.round(base * mult);
}

export function describeModifiers(mods: PlateModifiers, quality: number): PlateModifiersDetail[] {
  const detail: PlateModifiersDetail[] = [];
  for (const key of Object.keys(MODIFIER_LABELS) as (keyof PlateModifiers)[]) {
    if (mods[key]) {
      detail.push({ id: key, label: MODIFIER_LABELS[key].label, mult: MODIFIER_LABELS[key].mult });
    }
  }
  detail.push({ id: 'quality', label: 'Качество', mult: Number(quality.toFixed(2)) });
  return detail;
}

export interface RollSource {
  /** uniform float in [0, 1) */
  next(): number;
}

export interface GenerateRolls {
  rarityRoll: number;
  letter1: number;
  digit1: number;
  digit2: number;
  digit3: number;
  letter2: number;
  letter3: number;
  region: number;
  quality: number;
}

/**
 * Generate a plate from explicit rolls (server sends rolls to the client so the
 * animation can replay deterministically).
 */
export function generatePlate(luck: number, rolls: GenerateRolls): GeneratedPlate {
  const rarity = rollRarity(luck, rolls.rarityRoll);
  const letter = (i: number) => PLATE_LETTERS[Math.floor(i * PLATE_LETTERS.length) % PLATE_LETTERS.length];
  const digit = (i: number) => Math.floor(i * 10) % 10;
  const chars =
    letter(rolls.letter1) +
    digit(rolls.digit1) +
    digit(rolls.digit2) +
    digit(rolls.digit3) +
    letter(rolls.letter2) +
    letter(rolls.letter3);
  const region = REGIONS[Math.floor(rolls.region * REGIONS.length) % REGIONS.length]!;
  const quality = 0.5 + rolls.quality * 0.5;
  const mods = detectModifiers(chars, quality);
  const price = computePrice(rarity, mods, quality, region.mult);
  return {
    chars,
    region: region.code,
    rarity,
    quality: Number(quality.toFixed(2)),
    modifiers: mods,
    modifiersDetail: describeModifiers(mods, quality),
    price,
  };
}

export function randomRolls(rng: RollSource): GenerateRolls {
  return {
    rarityRoll: rng.next(),
    letter1: rng.next(),
    digit1: rng.next(),
    digit2: rng.next(),
    digit3: rng.next(),
    letter2: rng.next(),
    letter3: rng.next(),
    region: rng.next(),
    quality: rng.next(),
  };
}
