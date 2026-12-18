export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'mythic' | 'legendary' | 'secret';

export interface RarityInfo {
  id: Rarity;
  name: string;
  /** Chance 1 in N (display only) */
  oneIn: number;
  /** Base weight for the roll (1 / oneIn). Secret is never rolled —
   *  it is assigned by the letter/digit lookalike pattern */
  weight: number;
  basePrice: number;
  color: string;
  glowColor: string;
}

export const RARITIES: Record<Rarity, RarityInfo> = {
  common: {
    id: 'common',
    name: 'Обычный',
    oneIn: 2,
    weight: 1 / 2,
    basePrice: 1500,
    color: '#9aa4b2',
    glowColor: 'rgba(154, 164, 178, 0.5)',
  },
  uncommon: {
    id: 'uncommon',
    name: 'Необычный',
    oneIn: 4,
    weight: 1 / 4,
    // частые номера дешёвые: раскрутка баланса должна быть медленной
    basePrice: 1800,
    color: '#4ade80',
    glowColor: 'rgba(74, 222, 128, 0.6)',
  },
  rare: {
    id: 'rare',
    name: 'Редкий',
    oneIn: 6,
    weight: 1 / 6,
    basePrice: 3200,
    color: '#38bdf8',
    glowColor: 'rgba(56, 189, 248, 0.6)',
  },
  epic: {
    id: 'epic',
    name: 'Эпический',
    oneIn: 71,
    weight: 1 / 71,
    basePrice: 27000,
    color: '#c084fc',
    glowColor: 'rgba(192, 132, 252, 0.7)',
  },
  mythic: {
    id: 'mythic',
    name: 'Мифический',
    oneIn: 496,
    weight: 1 / 496,
    basePrice: 100000,
    color: '#f87171',
    glowColor: 'rgba(248, 113, 113, 0.7)',
  },
  legendary: {
    id: 'legendary',
    name: 'Легендарный',
    // три буквы + три цифры одинаковые или три одинаковые цифры + серия
    // (АМР / ЕКХ / ВОР)
    oneIn: 11676,
    weight: 0,
    basePrice: 340000,
    color: '#fbbf24',
    glowColor: 'rgba(251, 191, 36, 0.8)',
  },
  secret: {
    id: 'secret',
    name: 'Секрет',
    oneIn: 864000,
    weight: 0,
    basePrice: 1700000,
    color: '#ffffff',
    glowColor: 'rgba(255, 85, 85, 0.75)',
  },
};

/** Sorted low → high; `secret` sits on top but is never rolled randomly */
export const RARITY_ORDER: Rarity[] = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'mythic',
  'legendary',
  'secret',
];
