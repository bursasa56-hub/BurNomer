export type UpgradeEffectType = 'cooldown' | 'luck' | 'multiSpin' | 'autoSpin' | 'autoSell' | 'slot';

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

export type BranchId = 'speed' | 'luck' | 'autoSpin' | 'autoSell' | 'slots';

export interface BranchInfo {
  id: BranchId;
  name: string;
  icon: string;
  color: string;
}

export const BRANCHES: BranchInfo[] = [
  { id: 'speed', name: 'Скорость', icon: '⚡', color: '#fbbf24' },
  { id: 'luck', name: 'Удача', icon: '🍀', color: '#4ade80' },
  { id: 'autoSpin', name: 'Автопрокрутка', icon: '🔄', color: '#38bdf8' },
  { id: 'autoSell', name: 'Автопродажа', icon: '💰', color: '#f472b6' },
  { id: 'slots', name: 'Слоты', icon: '🔢', color: '#c084fc' },
];

export const BASE_COOLDOWN_MS = 10_000;
export const START_SLOTS = 2;
export const MAX_SLOTS = 6;
export const MAX_MULTI_SPIN = 4;

function buildNodes(): UpgradeNode[] {
  const nodes: UpgradeNode[] = [];

  // Speed branch: 10 × "Быстрее 3%", then multi-spin ×2 ×3 ×4
  let prev: string | null = null;
  for (let i = 1; i <= 10; i++) {
    const id = `speed_${i}`;
    nodes.push({
      id,
      branch: 'speed',
      title: 'Быстрее 3%',
      subtitle: 'Кулдаун −3%',
      icon: '⚡',
      cost: Math.round(8000 * Math.pow(1.55, i - 1)),
      requires: prev,
      effect: { type: 'cooldown', value: 0.97 },
    });
    prev = id;
  }
  const multiSpins: Array<[number, number]> = [
    [2, 600_000],
    [3, 2_000_000],
    [4, 6_000_000],
  ];
  for (const [count, cost] of multiSpins) {
    const id = `multispin_x${count}`;
    nodes.push({
      id,
      branch: 'speed',
      title: `×${count} прокрутка`,
      subtitle: `${count} номера за раз`,
      icon: '⚡',
      cost,
      requires: prev,
      effect: { type: 'multiSpin', value: count },
    });
    prev = id;
  }

  // Luck branch: 8 × "+0.3"
  prev = null;
  for (let i = 1; i <= 8; i++) {
    const id = `luck_${i}`;
    nodes.push({
      id,
      branch: 'luck',
      title: 'Удача +0.3',
      subtitle: 'Шанс редких ↑',
      icon: '🍀',
      cost: Math.round(15000 * Math.pow(1.9, i - 1)),
      requires: prev,
      effect: { type: 'luck', value: 0.3 },
    });
    prev = id;
  }

  nodes.push({
    id: 'auto_spin',
    branch: 'autoSpin',
    title: 'Автопрокрутка',
    subtitle: 'Крутит сама',
    icon: '🔄',
    cost: 100_000,
    requires: null,
    effect: { type: 'autoSpin', value: 1 },
  });

  nodes.push({
    id: 'auto_sell',
    branch: 'autoSell',
    title: 'Автопродажа',
    subtitle: 'Продаёт обычные и редкие',
    icon: '💰',
    cost: 20_000,
    requires: null,
    effect: { type: 'autoSell', value: 1 },
  });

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
  autoSpin: UPGRADE_NODES.filter((n) => n.branch === 'autoSpin'),
  autoSell: UPGRADE_NODES.filter((n) => n.branch === 'autoSell'),
  slots: UPGRADE_NODES.filter((n) => n.branch === 'slots'),
};

export interface PlayerStats {
  cooldownMs: number;
  luck: number;
  maxSpins: number;
  slots: number;
  autoSpin: boolean;
  autoSell: boolean;
}

/** Derived player stats from the set of purchased node ids */
export function computeStats(purchased: string[]): PlayerStats {
  let cooldownMult = 1;
  let luck = 0;
  let maxSpins = 1;
  let slots = START_SLOTS;
  let autoSpin = false;
  let autoSell = false;
  for (const id of purchased) {
    const node = UPGRADE_NODES_BY_ID[id];
    if (!node) continue;
    const { type, value } = node.effect;
    if (type === 'cooldown') cooldownMult *= value;
    else if (type === 'luck') luck += value;
    else if (type === 'multiSpin') maxSpins = Math.max(maxSpins, value);
    else if (type === 'slot') slots += value;
    else if (type === 'autoSpin') autoSpin = true;
    else if (type === 'autoSell') autoSell = true;
  }
  return {
    cooldownMs: Math.round(BASE_COOLDOWN_MS * cooldownMult),
    luck: Number(luck.toFixed(2)),
    maxSpins,
    slots: Math.min(slots, MAX_SLOTS),
    autoSpin,
    autoSell,
  };
}

export function canBuyNode(purchased: string[], nodeId: string): boolean {
  const node = UPGRADE_NODES_BY_ID[nodeId];
  if (!node) return false;
  if (purchased.includes(nodeId)) return false;
  return node.requires === null || purchased.includes(node.requires);
}

/** Rate of passive income per hour as a fraction of plate price */
export const PASSIVE_RATE_PER_HOUR = 0.005;

/** Passive income per hour for one plate */
export function plateIncomePerHour(price: number): number {
  return Math.round(price * PASSIVE_RATE_PER_HOUR);
}
