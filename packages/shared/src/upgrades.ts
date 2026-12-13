export type UpgradeEffectType = 'cooldown' | 'luck' | 'multiSpin' | 'slot';

export interface UpgradeEffect {
  type: UpgradeEffectType;
  value: number;
}

export interface UpgradeNode {
  id: string;
  branch: BranchId;
  title: string;
  subtitle: string;
  icon: string;
  cost: number;
  requires: string | null;
  effect: UpgradeEffect;
}

export type BranchId = 'speed' | 'luck' | 'multi' | 'slots';

export interface BranchInfo {
  id: BranchId;
  name: string;
  icon: string;
  color: string;
}

export const BRANCHES: BranchInfo[] = [
  { id: 'speed', name: 'Скорость', icon: '⚡', color: '#fbbf24' },
  { id: 'luck', name: 'Удача', icon: '🍀', color: '#4ade80' },
  { id: 'multi', name: 'Мультипрокрутка', icon: '🎲', color: '#38bdf8' },
  { id: 'slots', name: 'Слоты', icon: '🔢', color: '#c084fc' },
];

export const BASE_COOLDOWN_MS = 10_000;
/** Each speed node shortens the whole spin cycle by this much (level 10 → 2.5 s) */
export const SPEED_STEP_MS = 750;
/** Cooldown floor at the final speed level */
export const MIN_COOLDOWN_MS = 2_500;
export const START_SLOTS = 2;
export const MAX_SLOTS = 6;
export const MAX_MULTI_SPIN = 4;

function buildNodes(): UpgradeNode[] {
  const nodes: UpgradeNode[] = [];

  // Speed branch: 10 × −0.75 с — even progression from 10 s down to 2.5 s
  let prev: string | null = null;
  for (let i = 1; i <= 10; i++) {
    const id = `speed_${i}`;
    nodes.push({
      id,
      branch: 'speed',
      title: 'Быстрее 0.75 с',
      subtitle: 'Крутка быстрее',
      icon: '⚡',
      cost: Math.round(8000 * Math.pow(1.55, i - 1)),
      requires: prev,
      effect: { type: 'cooldown', value: SPEED_STEP_MS },
    });
    prev = id;
  }

  // Multi-spin branch: more plates per spin
  prev = null;
  const multiCosts: Array<[number, number]> = [
    [2, 300_000],
    [3, 1_200_000],
    [4, 5_000_000],
  ];
  for (const [count, cost] of multiCosts) {
    const id = `multi_x${count}`;
    nodes.push({
      id,
      branch: 'multi',
      title: '+1 крутка за раз',
      subtitle: `${count} номера за раз`,
      icon: '🎲',
      cost,
      requires: prev,
      effect: { type: 'multiSpin', value: count },
    });
    prev = id;
  }

  // Luck branch: 8 × "+0.3" — luck boosts plate quality (and through it the price)
  prev = null;
  for (let i = 1; i <= 8; i++) {
    const id = `luck_${i}`;
    nodes.push({
      id,
      branch: 'luck',
      title: 'Удача +0.3',
      subtitle: 'Качество номеров ↑',
      icon: '🍀',
      cost: Math.round(15000 * Math.pow(1.9, i - 1)),
      requires: prev,
      effect: { type: 'luck', value: 0.3 },
    });
    prev = id;
  }

  // Slots branch: +1 slot ×4 (2 → 6)
  prev = null;
  const slotCosts = [50_000, 250_000, 1_000_000, 4_000_000];
  for (let i = 1; i <= 4; i++) {
    const id = `slot_${i}`;
    nodes.push({
      id,
      branch: 'slots',
      title: '+1 слот',
      subtitle: `Слотов: ${START_SLOTS + i}`,
      icon: '🔢',
      cost: slotCosts[i - 1]!,
      requires: prev,
      effect: { type: 'slot', value: 1 },
    });
    prev = id;
  }

  return nodes;
}

export const UPGRADE_NODES: UpgradeNode[] = buildNodes();

export const UPGRADE_NODES_BY_ID: Record<string, UpgradeNode> = Object.fromEntries(
  UPGRADE_NODES.map((n) => [n.id, n]),
);

export const UPGRADE_NODES_BY_BRANCH: Record<BranchId, UpgradeNode[]> = {
  speed: UPGRADE_NODES.filter((n) => n.branch === 'speed'),
  luck: UPGRADE_NODES.filter((n) => n.branch === 'luck'),
  multi: UPGRADE_NODES.filter((n) => n.branch === 'multi'),
  slots: UPGRADE_NODES.filter((n) => n.branch === 'slots'),
};

export interface PlayerStats {
  cooldownMs: number;
  luck: number;
  maxSpins: number;
  slots: number;
}

/** Derived player stats from the set of purchased node ids */
export function computeStats(purchased: string[]): PlayerStats {
  let cooldownReduce = 0;
  let luck = 0;
  let maxSpins = 1;
  let slots = START_SLOTS;
  for (const id of purchased) {
    const node = UPGRADE_NODES_BY_ID[id];
    if (!node) continue;
    const { type, value } = node.effect;
    if (type === 'cooldown') cooldownReduce += value;
    else if (type === 'luck') luck += value;
    else if (type === 'multiSpin') maxSpins = Math.max(maxSpins, value);
    else if (type === 'slot') slots += value;
  }
  return {
    cooldownMs: Math.max(MIN_COOLDOWN_MS, BASE_COOLDOWN_MS - cooldownReduce),
    luck: Number(luck.toFixed(2)),
    maxSpins,
    slots: Math.min(slots, MAX_SLOTS),
  };
}

export function canBuyNode(purchased: string[], nodeId: string): boolean {
  const node = UPGRADE_NODES_BY_ID[nodeId];
  if (!node) return false;
  if (purchased.includes(nodeId)) return false;
  return node.requires === null || purchased.includes(node.requires);
}

/** Rate of passive income per hour as a fraction of plate price */
export const PASSIVE_RATE_PER_HOUR = 0.2;

/** Passive income per hour for one plate */
export function plateIncomePerHour(price: number): number {
  return Math.round(price * PASSIVE_RATE_PER_HOUR);
}
