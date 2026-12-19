import { MAX_PASS_LEVEL, rewardLabel, rewardSub, type PassLevelRewards, type PassTrack, type ShopItemId } from '@burnomer/shared';
import { SHOP_ITEMS } from '@burnomer/shared';
import { IconLock } from '../components/Icons';
import { itemBigIcon } from './ShopScreen';

interface PassStripProps {
  levels: PassLevelRewards[];
  claimed: ReadonlySet<string>;
  currentLevel: number;
  premium: boolean;
  premiumPrice: number;
  premiumOriginal: number;
  showBuyButton?: boolean;
  onBuyPremium?: () => void;
  onGiftPremium?: () => void;
  onClaim?: (level: number, track: PassTrack) => void;
  /** admin editor: tapping a tile calls this instead of claiming */
  onEditTile?: (level: number, track: PassTrack) => void;
  /** false = show all tiles unlocked (admin preview) */
  showLocks?: boolean;
}

function canClaim(level: number, track: PassTrack, p: PassStripProps): boolean {
  if (level > p.currentLevel) return false;
  if (track === 'premium' && !p.premium) return false;
  return !p.claimed.has(`${level}:${track}`);
}

/** Two-track battle pass rail: premium tiles on top, free below, aligned per
 *  level; scrolls right; the intro pair sits before level 1 */
export function PassStrip(props: PassStripProps) {
  const { levels } = props;
  const firstClaimableFree = levels.find((l) => l.free && canClaim(l.level, 'free', props));
  const lockedExample = levels.find((l) => props.showLocks !== false && l.level > props.currentLevel);

  const tile = (l: PassLevelRewards, track: PassTrack) => {
    const reward = track === 'free' ? l.free : l.premium;
    const locked = props.showLocks !== false && l.level > props.currentLevel;
    const premiumLocked = track === 'premium' && !props.premium;
    const isClaimed = props.claimed.has(`${l.level}:${track}`);
    const claimable = reward !== null && canClaim(l.level, track, props);
    const isCurrent = l.level === props.currentLevel;
    const cls = [
      'pass-tile',
      track === 'premium' ? 'pass-tile-premium' : 'pass-tile-free',
      isCurrent ? 'pass-tile-current' : '',
      locked || premiumLocked ? 'pass-tile-locked' : '',
      isClaimed ? 'pass-tile-claimed' : '',
      claimable ? 'pass-tile-claimable' : '',
      !reward ? 'pass-tile-empty' : '',
    ]
      .filter(Boolean)
      .join(' ');
    // data-tut: the intro premium tile already carries pass-premium-tile —
    // here only the free and locked examples are marked (must stay unique)
    const dataTut =
      track === 'free' && l === firstClaimableFree
        ? 'pass-free-tile'
        : locked && l === lockedExample
          ? 'pass-locked-tile'
          : undefined;
    return (
      <button
        key={`${track}-${l.level}`}
        className={cls}
        data-tut={dataTut}
        onClick={() => {
          if (props.onEditTile) props.onEditTile(l.level, track);
          else if (claimable) props.onClaim?.(l.level, track);
        }}
      >
        <span className="pass-tile-level">{l.level}</span>
        {reward ? (
          <>
            <span className="pass-tile-icon">
              {reward.kind === 'money' ? (
                <span className="pass-money-icon">₽</span>
              ) : reward.value === 'wheel_spin' ? (
                <span className="pass-wheel777">🎰</span>
              ) : (
                itemBigIcon(SHOP_ITEMS[reward.value as ShopItemId] ?? SHOP_ITEMS.luck_x2, 28)
              )}
            </span>
            <span className="pass-tile-label">{rewardLabel(reward)}</span>
            {rewardSub(reward) && <span className="pass-tile-sub">{rewardSub(reward)}</span>}
          </>
        ) : (
          <span className="pass-tile-icon pass-tile-noicon">·</span>
        )}
        {(locked || premiumLocked) && (
          <span className="pass-tile-lock">
            <IconLock size={14} />
          </span>
        )}
        {isClaimed && <span className="pass-tile-done">✓</span>}
        {claimable && (
          <span
            className="pass-tile-claim-btn"
            onClick={(e) => {
              e.stopPropagation();
              props.onClaim?.(l.level, track);
            }}
          >
            Собрать
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="pass-strip">
      <div className="pass-strip-intro">
        <button
          className={`pass-tile pass-tile-premium pass-tile-intro ${props.premium ? 'pass-tile-claimed' : ''}`}
          data-tut="pass-premium-tile"
          onClick={props.onBuyPremium}
        >
          <span className="pass-tile-intro-title">ПЛАТНЫЙ ПРОПУСК</span>
          {props.premium ? (
            <span className="pass-tile-intro-owned">КУПЛЕН ✓</span>
          ) : (
            <>
              <span className="pass-tile-intro-price">
                {props.premiumOriginal !== props.premiumPrice && <s>{props.premiumOriginal}⭐</s>} {props.premiumPrice}⭐
              </span>
              {props.showBuyButton && (
                <span className="pass-tile-intro-buy-row">
                  <span
                    className="pass-tile-claim-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onBuyPremium?.();
                    }}
                  >
                    Купить
                  </span>
                  <span
                    className="pass-tile-gift-btn"
                    title="Подарить пропуск другу"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onGiftPremium?.();
                    }}
                  >
                    🎁
                  </span>
                </span>
              )}
            </>
          )}
        </button>
        <div className="pass-tile pass-tile-free pass-tile-intro">
          <span className="pass-tile-intro-title">БЕСПЛАТНЫЙ ПРОПУСК</span>
          <span className="pass-tile-intro-sub">награды для всех</span>
        </div>
      </div>
      <div className="pass-strip-cols">
        {levels.map((l) => (
          <div className="pass-col" key={l.level}>
            {tile(l, 'premium')}
            {tile(l, 'free')}
          </div>
        ))}
      </div>
      <div className="pass-strip-end">MAX · {MAX_PASS_LEVEL}</div>
    </div>
  );
}
