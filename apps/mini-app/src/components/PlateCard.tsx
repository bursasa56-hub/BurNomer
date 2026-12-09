import { RARITIES, formatMoney, type PlateModifiersDetail, type Rarity } from '@burnomer/shared';
import { PlateView } from './Plate';
import { MODIFIER_ICONS } from '../icons';

interface PlateCardProps {
  plate: {
    chars: string;
    region: string;
    rarity: string;
    price: number;
    quality: number;
    modifiersDetail: PlateModifiersDetail[];
  };
  reel?: { chars: string; region: string } | null;
  reelDelay?: number;
  onReelDone?(): void;
  onSell?(): void;
  selling?: boolean;
  autoSold?: boolean;
}

const CHANCE_BADGE: Record<string, string> = {
  common: 'ШАНС 1 К 1.3',
  uncommon: 'ШАНС 1 К 5',
  rare: 'ШАНС 1 К 25',
  epic: 'ШАНС 1 К 150',
  legendary: 'ШАНС 1 К 1000',
};

export function PlateCard({ plate, reel, reelDelay, onReelDone, onSell, selling, autoSold }: PlateCardProps) {
  const rarity = plate.rarity as Rarity;
  const meta = RARITIES[rarity] ?? RARITIES.common;

  return (
    <div className="card plate-card" style={{ '--rarity': meta.color, '--rarity-glow': meta.glowColor } as React.CSSProperties}>
      <div className="plate-card-head">
        <span className={`rarity-label rarity-${rarity}`}>
          <span className="rarity-icon">{rarity === 'legendary' ? '✷' : rarity === 'epic' ? '✦' : '✧'}</span>
          {meta.name}
        </span>
        <span className="chance-badge">{CHANCE_BADGE[rarity] ?? ''}</span>
        <span className="plate-price">{formatMoney(plate.price)}</span>
      </div>

      <div className="plate-card-plate">
        <PlateView
          chars={plate.chars}
          region={plate.region}
          rarity={rarity}
          reel={reel}
          reelDelay={reelDelay}
          onReelDone={onReelDone}
        />
      </div>

      <div className="plate-mods">
        {plate.modifiersDetail.map((m) => {
          const positive = m.mult >= 1;
          return (
            <div className="mod-row" key={m.id}>
              <span className="mod-icon">{MODIFIER_ICONS[m.id] ?? '✦'}</span>
              <span className="mod-label">{m.label}</span>
              <span className={`mod-mult ${positive ? 'mod-up' : 'mod-down'}`}>
                ×{m.mult.toFixed(2).replace(/0$/, '')}
              </span>
            </div>
          );
        })}
      </div>

      {autoSold ? (
        <div className="autosold-note">💰 Продано автоматически · +{formatMoney(plate.price)}</div>
      ) : (
        <button className="btn btn-sell" onClick={onSell} disabled={selling || !onSell}>
          ПРОДАТЬ · {formatMoney(plate.price)}
        </button>
      )}
    </div>
  );
}
