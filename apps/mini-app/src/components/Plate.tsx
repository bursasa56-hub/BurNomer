import { useEffect, useMemo, useRef, useState } from 'react';
import { PLATE_LETTERS, RARITIES, type Rarity } from '@burnomer/shared';
import { haptic } from '../telegram';

const DIGITS = '0123456789';
export const RARITY_META = RARITIES;

export interface ReelTarget {
  chars: string;
  region: string;
}

interface PlateViewProps {
  chars: string;
  region: string;
  rarity?: Rarity;
  /** When set, plays the reel animation and lands on the target */
  reel?: ReelTarget | null;
  reelDelay?: number;
  onReelDone?(): void;
  small?: boolean;
}

function randomChar(kind: 'letter' | 'digit'): string {
  const pool = kind === 'letter' ? PLATE_LETTERS : DIGITS;
  return pool[Math.floor(Math.random() * pool.length)]!;
}

const CELL_KINDS: Array<'letter' | 'digit'> = ['letter', 'digit', 'digit', 'digit', 'letter', 'letter'];

/**
 * Russian-style license plate: letter + 3 digits + 2 letters + region box.
 * With `reel` set, every symbol spins like a slot machine and stops
 * sequentially; identical pairs trigger the zoom-in effect.
 */
export function PlateView({ chars, region, rarity, reel, reelDelay = 0, onReelDone, small }: PlateViewProps) {
  const hasReel = reel != null;
  const reelChars = reel?.chars;
  const reelRegion = reel?.region;

  const [display, setDisplay] = useState<string[]>(() => (reelChars ?? chars).split(''));
  const [displayRegion, setDisplayRegion] = useState<string>(reelRegion ?? region);
  const [cellSpinning, setCellSpinning] = useState<boolean[]>(() =>
    reelChars ? CELL_KINDS.map(() => true) : CELL_KINDS.map(() => false),
  );
  const [regionSpinning, setRegionSpinning] = useState(hasReel);
  const [zoom, setZoom] = useState(false);
  const doneRef = useRef(onReelDone);
  doneRef.current = onReelDone;

  // Show the static plate whenever there is no active reel
  useEffect(() => {
    if (!hasReel) {
      setDisplay(chars.split(''));
      setDisplayRegion(region);
      setCellSpinning(CELL_KINDS.map(() => false));
      setRegionSpinning(false);
      setZoom(false);
    }
  }, [hasReel, chars, region]);

  // Reel animation — keyed on the target strings so parent re-renders
  // (e.g. the cooldown ticker) do NOT restart the animation.
  useEffect(() => {
    if (!reelChars || !reelRegion) return;
    let raf = 0;
    const start = performance.now() + reelDelay;
    const stopAt = CELL_KINDS.map((_, i) => start + 900 + i * 260);
    const regionStop = start + 900 + 6 * 260 + 200;
    let finished = false;

    const tick = () => {
      const now = performance.now();
      const spinningCells = stopAt.map((t) => now < t);
      const regionSpin = now < regionStop;

      for (let i = 0; i < spinningCells.length; i++) {
        if (now >= stopAt[i]! && now - (stopAt[i]! - 16) <= 16) haptic('light');
      }

      if (spinningCells.some(Boolean) || regionSpin) {
        setDisplay((prev) =>
          CELL_KINDS.map((_, i) => (spinningCells[i] ? randomChar(CELL_KINDS[i]!) : reelChars[i] ?? prev[i] ?? '')),
        );
        setCellSpinning(spinningCells);
        setRegionSpinning(regionSpin);
        if (regionSpin) {
          setDisplayRegion(String(100 + Math.floor(Math.random() * 900)));
        } else {
          setDisplayRegion(reelRegion);
        }
        // Zoom-in while the last symbols spin if a pair has already landed
        const landed = CELL_KINDS.map((_, i) => (spinningCells[i] ? null : reelChars[i]));
        let hasPair = false;
        for (let i = 0; i < landed.length && !hasPair; i++) {
          const ci = landed[i];
          if (ci === null) continue;
          for (let j = i + 1; j < landed.length; j++) {
            if (landed[j] === ci && CELL_KINDS[i] === CELL_KINDS[j]) {
              hasPair = true;
              break;
            }
          }
        }
        setZoom(hasPair);
        raf = requestAnimationFrame(tick);
      } else {
        if (!finished) {
          finished = true;
          setDisplay(reelChars.split(''));
          setDisplayRegion(reelRegion);
          setCellSpinning(CELL_KINDS.map(() => false));
          setRegionSpinning(false);
          setZoom(false);
          haptic('medium');
          doneRef.current?.();
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reelChars, reelRegion, reelDelay]);

  const style = useMemo(
    () => ({
      '--plate-glow': rarity ? RARITY_META[rarity].glowColor : 'transparent',
      '--plate-border': rarity ? RARITY_META[rarity].color : 'rgba(255,255,255,0.25)',
    }),
    [rarity],
  );

  return (
    <div
      className={`plate ${small ? 'plate-small' : ''} ${zoom ? 'plate-zoom' : ''}`}
      style={style as React.CSSProperties}
    >
      <div className="plate-main">
        {display.map((c, i) => (
          <span key={i} className={`plate-cell ${cellSpinning[i] ? 'is-spinning' : ''}`}>
            {c}
          </span>
        ))}
      </div>
      <div className="plate-region">
        <span className={`plate-region-num ${regionSpinning ? 'is-spinning' : ''}`}>
          {displayRegion}
        </span>
        <span className="plate-region-rus">RUS</span>
        <span className="plate-flag" aria-hidden>
          <i className="flag-w" />
          <i className="flag-b" />
          <i className="flag-r" />
        </span>
      </div>
    </div>
  );
}
