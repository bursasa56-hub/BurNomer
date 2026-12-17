import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PLATE_LETTERS, RARITIES, toCyrillic, type Rarity } from '@burnomer/shared';
import { playSound } from '../sounds';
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
  /** Total reel animation duration in ms (usually = cooldown) */
  reelDuration?: number;
  reelDelay?: number;
  onReelDone?(): void;
  /** Plate quality 0.5–1: the lower it is, the more cracks are drawn */
  quality?: number;
  small?: boolean;
}

function randomChar(kind: 'letter' | 'digit'): string {
  const pool = kind === 'letter' ? PLATE_LETTERS : DIGITS;
  return pool[Math.floor(Math.random() * pool.length)]!;
}

/* ---------- Deterministic cracks ---------- */

function hashCode(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CRACK_W = 400;
const CRACK_H = 120;

function crackCount(quality: number): number {
  if (quality >= 0.9) return 0;
  if (quality >= 0.8) return 1;
  if (quality >= 0.7) return 2;
  if (quality >= 0.6) return 3;
  return 4;
}

/** Jagged polyline with occasional branches, clamped inside the plate area */
function crackPath(rng: () => number): string {
  let x = 24 + rng() * (CRACK_W - 48);
  let y = 14 + rng() * (CRACK_H - 28);
  let d = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
  const segs = 3 + Math.floor(rng() * 3);
  let angle = rng() * Math.PI * 2;
  for (let i = 0; i < segs; i++) {
    angle += (rng() - 0.5) * 1.7;
    const len = 13 + rng() * 26;
    x = Math.max(10, Math.min(CRACK_W - 10, x + Math.cos(angle) * len));
    y = Math.max(10, Math.min(CRACK_H - 10, y + Math.sin(angle) * len));
    d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    if (rng() > 0.55) {
      const bx = Math.max(10, Math.min(CRACK_W - 10, x + Math.cos(angle + (rng() > 0.5 ? 1 : -1)) * (9 + rng() * 15)));
      const by = Math.max(10, Math.min(CRACK_H - 10, y + Math.sin(angle + (rng() > 0.5 ? 1 : -1)) * (9 + rng() * 15)));
      d += ` M ${x.toFixed(1)} ${y.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`;
    }
  }
  return d;
}

const CELL_KINDS: Array<'letter' | 'digit'> = ['letter', 'digit', 'digit', 'digit', 'letter', 'letter'];

/**
 * Russian-style license plate: letter + 3 digits + 2 letters + region box.
 * With `reel` set, every symbol spins like a slot machine and stops
 * sequentially; identical pairs trigger the zoom-in effect.
 */
export function PlateView({ chars, region, rarity, reel, reelDuration = 2600, reelDelay = 0, onReelDone, quality, small }: PlateViewProps) {
  // A reel is only valid when it carries full plate data; an empty/partial
  // reel (interrupted animation, stale state) falls back to the static plate
  const hasReel = !!(reel && reel.chars && reel.chars.length === 6 && reel.region);
  const reelChars = hasReel ? reel!.chars : undefined;
  const reelRegion = hasReel ? reel!.region : undefined;

  // While the reel is active the target is never shown before it lands:
  // the drums start on random symbols and a random region, otherwise the
  // first frames would flash the real plate and «the spin shows one region
  // but the result is another»
  const [display, setDisplay] = useState<string[]>(() =>
    reelChars ? CELL_KINDS.map((k) => randomChar(k)) : (chars || '').split(''),
  );
  const [displayRegion, setDisplayRegion] = useState<string>(
    reelRegion ? String(100 + Math.floor(Math.random() * 900)) : region,
  );
  const [cellSpinning, setCellSpinning] = useState<boolean[]>(() =>
    reelChars ? CELL_KINDS.map(() => true) : CELL_KINDS.map(() => false),
  );
  const [regionSpinning, setRegionSpinning] = useState(hasReel);
  const [zoom, setZoom] = useState(false);
  const doneRef = useRef(onReelDone);
  doneRef.current = onReelDone;
  const wrapRef = useRef<HTMLDivElement>(null);
  const plateRef = useRef<HTMLDivElement>(null);
  // Auto-fit: scale the plate down (never up) when the container is narrower
  const [fit, setFit] = useState<{ scale: number; height: number | undefined }>({
    scale: 1,
    height: undefined,
  });

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const plate = plateRef.current;
    if (!wrap || !plate) return;
    let raf = 0;
    const update = () => {
      const avail = wrap.clientWidth;
      const natural = plate.offsetWidth;
      if (avail <= 0 || natural <= 0) return;
      const scale = Math.min(1, avail / natural);
      const height = Math.round(plate.offsetHeight * scale);
      setFit((prev) => (prev.scale === scale && prev.height === height ? prev : { scale, height }));
    };
    update();
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    });
    ro.observe(wrap);
    ro.observe(plate);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  // Show the static plate whenever there is no active reel
  useEffect(() => {
    if (!hasReel) {
      setDisplay((chars || '').split(''));
      setDisplayRegion(region);
      setCellSpinning(CELL_KINDS.map(() => false));
      setRegionSpinning(false);
      setZoom(false);
    }
  }, [hasReel, chars, region]);

  // Reel animation — keyed on the target strings so parent re-renders
  // (e.g. the cooldown ticker) do NOT restart the animation.
  // All symbols spin like slot-machine drums; they STOP ONE BY ONE spread
  // across the WHOLE cooldown (not bunched at the end), region lands last.
  useEffect(() => {
    if (!reelChars || !reelRegion) return;
    let raf = 0;
    const dur = Math.max(1200, reelDuration);
    const start = performance.now() + reelDelay;
    // Landing points spread evenly over the entire duration:
    // cells at 12% … 74.5%, region at 92% — the spin never looks frozen.
    const stopAt = CELL_KINDS.map((_, i) => start + dur * (0.12 + 0.125 * i));
    const regionStop = start + dur * 0.92;
    let finished = false;

    const tick = () => {
      const now = performance.now();
      const spinningCells = stopAt.map((t) => now < t);
      const regionSpin = now < regionStop;

      for (let i = 0; i < spinningCells.length; i++) {
        if (now >= stopAt[i]! && now - (stopAt[i]! - 16) <= 16) {
          haptic('light');
          // a tick per landed symbol — spread across the whole cooldown
          playSound('click', 0.5);
        }
      }
      if (!regionSpin && now - (regionStop - 16) <= 16) playSound('click', 0.5);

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
  }, [reelChars, reelRegion, reelDelay, reelDuration]);

  const style = useMemo(
    () => ({
      '--plate-glow': rarity ? RARITY_META[rarity].glowColor : 'transparent',
      '--plate-border': rarity ? RARITY_META[rarity].color : 'rgba(255,255,255,0.25)',
      // Spin visual speed scales with the reel duration: long = slow drum roll
      '--reel-roll-ms': `${Math.min(420, Math.max(110, Math.round(reelDuration / 22)))}ms`,
    }),
    [rarity, reelDuration],
  );

  // Cracks are deterministic per plate (same plate → same cracks) and appear
  // only once quality is known (hidden during the mystery reel)
  const cracks = useMemo(() => {
    if (quality === undefined || hasReel) return [];
    const rng = mulberry32(hashCode(chars));
    return Array.from({ length: crackCount(quality) }, () => crackPath(rng));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quality, chars]);

  return (
    <div className="plate-wrap" ref={wrapRef} style={{ height: fit.height }}>
      <div
        className={`plate ${small ? 'plate-small' : ''} ${zoom ? 'plate-zoom' : ''} ${rarity ? `rarity-${rarity}` : ''}`}
        ref={plateRef}
        style={{ ...style, '--fit-scale': fit.scale } as React.CSSProperties}
      >
        <div className="plate-main">
          {(display.length === CELL_KINDS.length ? display : (chars || '').split('')).map((c, i) => (
            <span key={i} className={`plate-cell ${cellSpinning[i] ? 'is-spinning' : ''}`}>
              {toCyrillic(c)}
            </span>
          ))}
        </div>
        <div className="plate-region">
          <span className={`plate-region-num ${regionSpinning ? 'is-spinning' : ''}`}>
            {displayRegion || region}
          </span>
          <span className="plate-region-rus">RUS</span>
          <span className="plate-flag" aria-hidden>
            <i className="flag-w" />
            <i className="flag-b" />
            <i className="flag-r" />
          </span>
        </div>
        {cracks.length > 0 && (
          <svg className="plate-cracks" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden>
            {cracks.map((d, i) => (
              <path key={i} d={d} className={i === 0 ? 'crack-main' : 'crack-hair'} />
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}
