import { memo } from 'react';
import { RARITIES, formatMoney, blatDecodeText, showBlatDecode, type PlateModifiersDetail, type Rarity } from '@burnomer/shared';
import { PlateView } from './Plate';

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
  reelDuration?: number;
  reelDelay?: number;
  /** Rarity/price/modifiers are hidden until the reel finishes */
  revealed?: boolean;
  onReelDone?(): void;
  onSell?(): void;
  selling?: boolean;
  /** Player sold it manually */
  sold?: boolean;
  /** Actual payout with an active ×2 money buff — shows «×2» on the sell button */
  sellPrice?: number;
}

export const PlateCard = memo(
  function PlateCard({
    plate,
    reel,
    reelDuration,
    reelDelay,
    revealed = true,
    onReelDone,
    onSell,
    selling,
    sold,
    sellPrice,
  }: PlateCardProps) {
  const rarity = plate.rarity as Rarity;
  const meta = RARITIES[rarity] ?? RARITIES.common;
  const showMeta = revealed || !reel;
  // «Блатные» номера: цифры 777 или известная спецсерия — показываем расшифровку букв
  const decodeText = showMeta && showBlatDecode(plate.chars, rarity) ? blatDecodeText(plate.chars, plate.region) : null;

  return (
    <div
      className={`card result-card ${showMeta ? 'revealed' : ''}`}
      style={
        {
          '--rarity': showMeta ? meta.color : '#3a4157',
          '--rarity-glow': showMeta ? meta.glowColor : 'transparent',
        } as React.CSSProperties
      }
    >
      <div className="result-head">
        {showMeta ? (
            <span className={`rarity-label rarity-${rarity}`}>
              <span className="rarity-icon">
                {rarity === 'secret' ? '🌈' : rarity === 'legendary' ? '✷' : rarity === 'epic' ? '✦' : '✧'}
              </span>
              {meta.name}
            </span>
        ) : (
          <span className="rarity-label mystery">✦ ???</span>
        )}
      </div>

      <div className="result-plate">
        <PlateView
          chars={plate.chars}
          region={plate.region}
          rarity={showMeta ? rarity : undefined}
          quality={showMeta ? plate.quality : undefined}
          reel={reel}
          reelDuration={reelDuration}
          reelDelay={reelDelay}
          onReelDone={onReelDone}
        />
      </div>

      {decodeText && <div className="series-decode">{decodeText}</div>}

      {showMeta && (
        <div className="result-info">
          <div className="info-chip">
            <span className="info-chip-label">Шанс</span>
            <span className="info-chip-value">1 : {meta.oneIn}</span>
          </div>
          <div className="info-chip">
            <span className="info-chip-label">Цена</span>
            <span className="info-chip-value">{formatMoney(plate.price)}</span>
          </div>
          <div className="info-chip">
            <span className="info-chip-label">Качество</span>
            <span className="info-chip-value">×{plate.quality.toFixed(2)}</span>
          </div>
        </div>
      )}

      {sold ? (
        <div className="autosold-note">
          Продано · +{formatMoney(sellPrice ?? plate.price)}
          {sellPrice !== undefined && sellPrice !== plate.price && <span className="mult-badge">×2</span>}
        </div>
      ) : showMeta ? (
        <div className="card-actions">
          <button
            className={`btn btn-primary ${selling ? 'is-loading' : ''}`}
            onClick={onSell}
            disabled={selling || !onSell}
          >
            ПРОДАТЬ{sellPrice !== undefined && sellPrice !== plate.price ? ` · ${formatMoney(sellPrice)}` : ''}
            {sellPrice !== undefined && sellPrice !== plate.price && <span className="mult-badge">×2</span>}
          </button>
        </div>
      ) : (
        <div className="reveal-hint">Раскрутка…</div>
      )}
    </div>
  );
  },
  // The generator screen re-renders on a 100 ms cooldown ticker — skip card
  // re-renders unless something visible changed (function props are stable
  // behaviorally: closures only read values captured at call time)
  (prev, next) =>
    prev.revealed === next.revealed &&
    prev.sold === next.sold &&
    prev.selling === next.selling &&
    prev.reel === next.reel &&
    prev.sellPrice === next.sellPrice &&
    prev.reelDuration === next.reelDuration &&
    prev.reelDelay === next.reelDelay &&
    prev.plate.chars === next.plate.chars &&
    prev.plate.region === next.plate.region &&
    prev.plate.price === next.plate.price &&
    prev.plate.quality === next.plate.quality &&
    prev.plate.rarity === next.plate.rarity,
);
