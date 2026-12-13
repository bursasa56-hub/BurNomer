import { useEffect, useMemo, useState } from 'react';

interface ConfettiPiece {
  id: number;
  left: number;
  delay: number;
  duration: number;
  color: string;
  size: number;
  drift: number;
  rotate: number;
  shape: 'rect' | 'circle';
}

const COLORS = ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80', '#c084fc', '#fb923c', '#ffffff'];

interface ConfettiProps {
  /** Trigger key: changing this number fires a burst */
  burst: number;
  /** Rare-tier bursts look bigger; secret gets an ultra storm */
  intensity?: 'normal' | 'mega' | 'ultra';
}

/** Lightweight DOM confetti burst (solut / firecracker effect) */
export function Confetti({ burst, intensity = 'normal' }: ConfettiProps) {
  const [pieces, setPieces] = useState<ConfettiPiece[]>([]);

  useEffect(() => {
    if (!burst) return;
    const count = intensity === 'ultra' ? 160 : intensity === 'mega' ? 90 : 40;
    const next: ConfettiPiece[] = Array.from({ length: count }, (_, i) => ({
      id: burst * 1000 + i,
      left: intensity === 'ultra' ? Math.random() * 96 : 20 + Math.random() * 60,
      delay: Math.random() * (intensity === 'ultra' ? 0.6 : 0.25),
      duration: 1.1 + Math.random() * (intensity === 'ultra' ? 1.6 : 0.9),
      color: COLORS[Math.floor(Math.random() * COLORS.length)]!,
      size: 5 + Math.random() * (intensity === 'ultra' ? 12 : intensity === 'mega' ? 9 : 6),
      drift: -80 + Math.random() * (intensity === 'ultra' ? 260 : 160),
      rotate: Math.random() * 720 - 360,
      shape: Math.random() > 0.5 ? 'rect' : 'circle',
    }));
    setPieces(next);
    const t = setTimeout(() => setPieces([]), intensity === 'ultra' ? 3600 : 2400);
    return () => clearTimeout(t);
  }, [burst, intensity]);

  const nodes = useMemo(
    () =>
      pieces.map((p) => (
        <span
          key={p.id}
          className={`confetti-piece confetti-${p.shape}`}
          style={
            {
              left: `${p.left}%`,
              width: p.shape === 'rect' ? p.size : p.size,
              height: p.shape === 'rect' ? p.size * 0.45 : p.size,
              background: p.color,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              '--confetti-drift': `${p.drift}px`,
              '--confetti-rotate': `${p.rotate}deg`,
            } as React.CSSProperties
          }
        />
      )),
    [pieces],
  );

  if (pieces.length === 0) return null;
  return <div className={`confetti ${intensity !== 'normal' ? `confetti-${intensity}` : ''}`}>{nodes}</div>;
}

interface FlashProps {
  trigger: number;
  kind: 'epic' | 'mythic' | 'legendary' | 'secret';
}

/** Full-screen colored flash for rare reveals */
export function Flash({ trigger, kind }: FlashProps) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!trigger) return;
    setActive(true);
    const t = setTimeout(() => setActive(false), 900);
    return () => clearTimeout(t);
  }, [trigger]);
  if (!active) return null;
  return <div className={`flash flash-${kind}`} />;
}
