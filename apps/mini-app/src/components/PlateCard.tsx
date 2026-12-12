import { RARITIES, formatMoney, type PlateModifiersDetail, type Rarity } from '@burnomer/shared';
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
  onKeep?(): void;
  selling?: boolean;
  /** Player sold it manually */
  sold?: boolean;
  /** Player chose to keep it — no more actions */
  kept?: boolean;
}

export function PlateCard({
  plate,
  reel,
  reelDuration,
  reelDelay,
  revealed = true,
  onReelDone,
  onSell,
  onKeep,
  selling,
  sold,
  kept,
}: PlateCardProps) {
  const rarity = plate.rarity as Rarity;
  const meta = RARITIES[rarity] ?? RARITIES.common;
  const showMeta = revealed || !reel;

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
            <span className="rarity-icon">{rarity === 'legendary' ? '✷' : rarity === 'epic' ? '✦' : '✧'}</span>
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

      {showMeta && plate.modifiersDetail.some((m) => m.id !== 'quality') && (
        <div className="mod-chips">
          {plate.modifiersDetail
            .filter((m) => m.id !== 'quality')
            .map((m) => {
              const positive = m.mult >= 1;
              return (
                <div className="info-chip" key={m.id}>
                  <span className="info-chip-label">{m.label}</span>
                  <span className={`info-chip-value ${positive ? 'mod-up' : 'mod-down'}`}>
                    ×{Number(m.mult.toFixed(2))}
                  </span>
                </div>
              );
            })}
        </div>
      )}

      {sold ? (
        <div className="autosold-note">Продано · +{formatMoney(plate.price)}</div>
      ) : kept ? (
        <div className="kept-note">Сохранено в коллекцию</div>
      ) : showMeta ? (
        <div className="card-actions">
          <button
            className={`btn btn-primary ${selling ? 'is-loading' : ''}`}
            onClick={onSell}
            disabled={selling || !onSell}
          >
            ПРОДАТЬ
          </button>
          <button className="btn btn-keep" onClick={onKeep} disabled={!onKeep}>
            ОСТАВИТЬ
          </button>
        </div>
      ) : (
        <div className="reveal-hint">Раскрутка…</div>
      )}
    </div>
  );
}
