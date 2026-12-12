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
    oneIn: 1.3,
    weight: 1 / 1.3,
    basePrice: 1500,
    color: '#9aa4b2',
    glowColor: 'rgba(154, 164, 178, 0.5)',
  },
  uncommon: {
    id: 'uncommon',
    name: 'Необычный',
    oneIn: 5,
    weight: 1 / 5,
    basePrice: 4000,
    color: '#4ade80',
    glowColor: 'rgba(74, 222, 128, 0.6)',
  },
  rare: {
    id: 'rare',
    name: 'Редкий',
    oneIn: 25,
    weight: 1 / 25,
    basePrice: 20000,
    color: '#38bdf8',
    glowColor: 'rgba(56, 189, 248, 0.6)',
  },
  epic: {
    id: 'epic',
    name: 'Эпический',
    oneIn: 100,
    weight: 1 / 100,
    basePrice: 80000,
    color: '#c084fc',
    glowColor: 'rgba(192, 132, 252, 0.7)',
  },
  mythic: {
    id: 'mythic',
    name: 'Мифический',
    oneIn: 500,
    weight: 1 / 500,
    basePrice: 300000,
    color: '#f87171',
    glowColor: 'rgba(248, 113, 113, 0.7)',
  },
  legendary: {
    id: 'legendary',
    name: 'Легендарный',
    oneIn: 172800,
    weight: 0,
    basePrice: 1000000,
    color: '#fbbf24',
    glowColor: 'rgba(251, 191, 36, 0.8)',
  },
  secret: {
    id: 'secret',
    name: 'Секрет',
    oneIn: 864000,
    weight: 0,
    basePrice: 5000000,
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

/** Luck boosts weights of every tier above common: weight *= 1 + luck * LUCK_FACTOR */
export const LUCK_FACTOR = 0.2;

/**
 * Roll a rarity. `roll` is a uniform random number in [0, 1).
 * Luck shifts probability towards rare tiers. `secret` is excluded —
 * it can only come from the letter/digit lookalike pattern.
 */
export function rollRarity(luck: number, roll: number): Rarity {
  const rollable = RARITY_ORDER.filter((id) => id !== 'secret');
  const weights = rollable.map((id) => {
    const info = RARITIES[id];
    if (id === 'common') return info.weight;
    return info.weight * (1 + luck * LUCK_FACTOR);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let x = roll * total;
  for (let i = 0; i < rollable.length; i++) {
    x -= weights[i]!;
    if (x < 0) return rollable[i]!;
  }
  return 'common';
}

/** Bump rarity up by `tiers`, capped at legendary (secret is pattern-only) */
export function bumpRarity(r: Rarity, tiers = 1): Rarity {
  const idx = RARITY_ORDER.indexOf(r);
  const cap = RARITY_ORDER.indexOf('legendary');
  return RARITY_ORDER[Math.min(idx + tiers, cap)]!;
}
