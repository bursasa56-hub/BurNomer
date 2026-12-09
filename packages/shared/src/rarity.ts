export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export interface RarityInfo {
  id: Rarity;
  name: string;
  /** Chance 1 in N */
  oneIn: number;
  /** Base weight for the roll (1 / oneIn) */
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
    oneIn: 150,
    weight: 1 / 150,
    basePrice: 120000,
    color: '#c084fc',
    glowColor: 'rgba(192, 132, 252, 0.7)',
  },
  legendary: {
    id: 'legendary',
    name: 'Легендарный',
    oneIn: 1000,
    weight: 1 / 1000,
    basePrice: 800000,
    color: '#fbbf24',
    glowColor: 'rgba(251, 191, 36, 0.8)',
  },
};

export const RARITY_ORDER: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

/** Luck boosts weights of every tier above common: weight *= 1 + luck * LUCK_FACTOR */
export const LUCK_FACTOR = 0.2;

/**
 * Roll a rarity. `roll` is a uniform random number in [0, 1).
 * Luck shifts probability towards rare tiers.
 */
export function rollRarity(luck: number, roll: number): Rarity {
  const weights = RARITY_ORDER.map((id) => {
    const info = RARITIES[id];
    if (id === 'common') return info.weight;
    return info.weight * (1 + luck * LUCK_FACTOR);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let x = roll * total;
  for (let i = 0; i < RARITY_ORDER.length; i++) {
    x -= weights[i]!;
    if (x < 0) return RARITY_ORDER[i]!;
  }
  return 'common';
}
