import { useEffect, useRef, useState } from 'react';

export interface TutorialNavigate {
  toGenerator(): void;
  toPlates(): void;
  toUpgrades(): void;
}

export interface TutorialProgress {
  spins: number;
  upgrades: number;
  equipped: number;
  /** Current spin cooldown — the reel animation lasts this long */
  cooldownMs: number;
}

/** Which screen the player is currently on (driven from Shell) */
export type TutorialScreen = 'generator' | 'plates' | 'upgrades' | 'other';

interface TutorialProps {
  open: boolean;
  onClose(): void;
  navigate: TutorialNavigate;
  progress: TutorialProgress;
  screen: TutorialScreen;
}

interface ActionStep {
  kind: 'action';
  /** Screen the step lives on — the player is locked here until done */
  screen: Exclude<TutorialScreen, 'other'>;
  /** DOM targets, phase by phase (phase N+1 may appear after phase N is done) */
  targets: string[];
  title: string;
  text: string;
  waitFor: 'spin' | 'equip' | 'upgrade';
}

interface CenterStep {
  kind: 'center';
  emoji: string;
  title: string;
  text: string;
  cta: string;
}

type Step = CenterStep | ActionStep;

const STEPS: Step[] = [
  {
    kind: 'center',
    emoji: '🎰',
    title: 'Давай освоимся!',
    text: '4 живых шага: сделаешь первую крутку, поставишь номер в слот и вкачаешься. Я показываю, куда жать.',
    cta: 'ПОГНАЛИ',
  },
  {
    kind: 'action',
    screen: 'generator',
    targets: ['.spin-row .btn-spin'],
    title: 'Сделай первую крутку',
    text: 'Жми большую зелёную кнопку — спишется 2 500 ₽ и выпадет твой первый номер.',
    waitFor: 'spin',
  },
  {
    kind: 'center',
    emoji: '🎉',
    title: 'Первый номер — твой!',
    text: 'Барабаны докрутились — номер уже лежит в инвентаре. Дальше: слот и прокачка.',
    cta: 'ДАЛЬШЕ',
  },
  {
    kind: 'action',
    screen: 'plates',
    targets: ['.slot-tile.empty', '.slot-picker-row .btn-primary'],
    title: 'Поставь номер в слот',
    text: 'Тапни по пустому слоту с плюсом, выбери любой номер и нажми «В СЛОТ». Номер в слоте приносит 0,5% своей цены каждый час.',
    waitFor: 'equip',
  },
  {
    kind: 'action',
    screen: 'upgrades',
    targets: ['.btn-upgrade'],
    title: 'Вкачайся один раз',
    text: 'Жми «ПРОКАЧАТЬ» на первом узле (Скорость) — каждая крутка станет чуть быстрее, и это навсегда.',
    waitFor: 'upgrade',
  },
  {
    kind: 'center',
    emoji: '🏆',
    title: 'Ты готов!',
    text: 'Дальше сам: топ игроков, розыгрыш NFT и баффы в магазине. Кончились деньги — бесплатная крутка каждые 10 минут.',
    cta: 'ИГРАТЬ',
  },
];

const TICK_MS = 300;
const DIM = 'rgba(5, 6, 10, 0.85)';
const ACCENT = '#ffd34d';

export function Tutorial({ open, onClose, navigate, progress, screen }: TutorialProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [phase, setPhase] = useState(0);
  const [tipPos, setTipPos] = useState<{ top: number; left: number } | null>(null);
  const advancedRef = useRef(false);
  const scrolledRef = useRef('');
  const baseline = useRef({ spins: 0, upgrades: 0, equipped: 0 });

  const step = STEPS[stepIndex]!;
  const last = stepIndex === STEPS.length - 1;

  // --- spotlight overlays (fixed to the viewport — immune to overflow/stacking) ---
  const spotRef = useRef<HTMLDivElement[] | null>(null);

  const clearSpotlight = () => {
    spotRef.current?.forEach((d) => d.remove());
    spotRef.current = null;
  };

  const applySpotlight = (rect: DOMRect) => {
    clearSpotlight();
    const mk = (css: Record<string, string>): HTMLDivElement => {
      const d = document.createElement('div');
      for (const [k, v] of Object.entries(css)) (d.style as unknown as Record<string, string>)[k] = v;
      document.body.appendChild(d);
      return d;
    };
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const common = { position: 'fixed', zIndex: '95', pointerEvents: 'none', background: DIM };
    const top = mk({ ...common, left: '0', top: '0', width: `${vw}px`, height: `${Math.max(0, rect.top)}px` });
    const bottom = mk({
      ...common,
      left: '0',
      top: `${rect.bottom}px`,
      width: `${vw}px`,
      height: `${Math.max(0, vh - rect.bottom)}px`,
    });
    const leftDim = mk({
      ...common,
      left: '0',
      top: `${rect.top}px`,
      width: `${Math.max(0, rect.left)}px`,
      height: `${rect.height}px`,
    });
    const rightDim = mk({
      ...common,
      left: `${rect.right}px`,
      top: `${rect.top}px`,
      width: `${Math.max(0, vw - rect.right)}px`,
      height: `${rect.height}px`,
    });
    const ring = mk({
      position: 'fixed',
      left: `${rect.left - 3}px`,
      top: `${rect.top - 3}px`,
      width: `${rect.width + 6}px`,
      height: `${rect.height + 6}px`,
      border: `3px solid ${ACCENT}`,
      borderRadius: '14px',
      zIndex: '95',
      pointerEvents: 'none',
      boxShadow: '0 0 24px rgba(255, 211, 77, 0.55)',
      animation: 'tutorial-pulse 1.6s ease-in-out infinite',
    });
    spotRef.current = [top, bottom, leftDim, rightDim, ring];
  };

  // Lock page scroll while the coach is on screen:
  // block wheel/touchmove so the player can't scroll away manually
  // (programmatic scrollIntoView still works — it fires no events)
  useEffect(() => {
    if (!open) return;
    const block = (e: Event) => e.preventDefault();
    document.addEventListener('wheel', block, { passive: false, capture: true });
    document.addEventListener('touchmove', block, { passive: false, capture: true });
    return () => {
      document.removeEventListener('wheel', block, { capture: true } as EventListenerOptions);
      document.removeEventListener('touchmove', block, { capture: true } as EventListenerOptions);
    };
  }, [open]);

  // Lock page scroll indicator class (body overflow)
  useEffect(() => {
    document.body.classList.toggle('tutorial-lock', open);
    return () => document.body.classList.remove('tutorial-lock');
  }, [open]);

  // Reset to the intro whenever the tutorial opens
  useEffect(() => {
    if (open) {
      setStepIndex(0);
      setPhase(0);
      advancedRef.current = false;
      baseline.current = { ...progress };
    } else {
      clearSpotlight();
    }
  }, [open]);

  // Capture the baseline counters when a step starts
  useEffect(() => {
    setPhase(0);
    advancedRef.current = false;
    baseline.current = { spins: progress.spins, upgrades: progress.upgrades, equipped: progress.equipped };
  }, [stepIndex]);

  // Lock the player on the step's screen + spotlight the current target
  useEffect(() => {
    if (!open) {
      clearSpotlight();
      return;
    }
    const tick = () => {
      clearSpotlight();
      if (step.kind !== 'action') {
        setTipPos(null);
        return;
      }
      // screen lock: bounce the player back if they wandered off
      if (screen !== step.screen) {
        if (step.screen === 'generator') navigate.toGenerator();
        else if (step.screen === 'plates') navigate.toPlates();
        else if (step.screen === 'upgrades') navigate.toUpgrades();
        return;
      }
      const target = step.targets[Math.min(phase, step.targets.length - 1)]!;
      const el = document.querySelector(target);
      if (!el) {
        setTipPos(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      // center the target once per step/phase
      const key = `${stepIndex}:${phase}`;
      if (scrolledRef.current !== key) {
        scrolledRef.current = key;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return; // reposition on the next tick after the scroll settles
      }
      applySpotlight(rect);
      const fitsBelow = rect.bottom + 220 < window.innerHeight;
      const top = fitsBelow ? rect.bottom + 14 : Math.max(12, rect.top - 210);
      const left = Math.min(Math.max(12, rect.left + rect.width / 2 - 160), window.innerWidth - 332);
      setTipPos({ top, left });
    };
    tick();
    const t = setInterval(tick, TICK_MS);
    window.addEventListener('resize', tick);
    return () => {
      clearInterval(t);
      window.removeEventListener('resize', tick);
      clearSpotlight();
    };
  }, [stepIndex, phase, open, screen]);

  // Slots step: the picker opens after the empty tile is tapped
  useEffect(() => {
    if (!open || step.kind !== 'action') return;
    if (step.waitFor !== 'equip') return;
    const pickerOpen = document.querySelector('.slot-picker-list') !== null;
    if (pickerOpen && phase === 0) setPhase(1);
    if (!pickerOpen && phase === 1) setPhase(0);
  }, [open, step, phase, progress]);

  // Advance when the awaited action lands in the refreshed state.
  // The spin step waits for the reel animation to finish before moving on.
  useEffect(() => {
    if (!open || step.kind !== 'action' || advancedRef.current) return;
    const done =
      (step.waitFor === 'spin' && progress.spins > baseline.current.spins) ||
      (step.waitFor === 'equip' && progress.equipped > baseline.current.equipped) ||
      (step.waitFor === 'upgrade' && progress.upgrades > baseline.current.upgrades);
    if (!done) return;
    advancedRef.current = true;
    const delay = step.waitFor === 'spin' ? (progress.cooldownMs || 10_000) + 600 : 800;
    const t = setTimeout(() => setStepIndex((i) => Math.min(i + 1, STEPS.length - 1)), delay);
    return () => clearTimeout(t);
  }, [progress.spins, progress.upgrades, progress.equipped, progress.cooldownMs, stepIndex, open]);

  if (!open) return null;

  const next = () => setStepIndex((i) => Math.min(i + 1, STEPS.length - 1));
  const dots = (
    <div className="tutorial-dots">
      {STEPS.map((_, i) => (
        <span key={i} className={i === stepIndex ? 'active' : ''} />
      ))}
    </div>
  );

  if (step.kind === 'center') {
    return (
      <div className="tutorial-backdrop">
        <div className="tutorial-card card">
          <button className="tutorial-skip" onClick={onClose}>
            Пропустить
          </button>
          <div className="tutorial-emoji">{step.emoji}</div>
          <div className="tutorial-title">{step.title}</div>
          <p className="tutorial-text">{step.text}</p>
          {dots}
          <button className="btn btn-primary" onClick={() => (last ? onClose() : next())}>
            {step.cta}
          </button>
        </div>
      </div>
    );
  }

  const actionStep = step;
  return (
    <div
      className="tutorial-tip"
      style={
        tipPos
          ? { top: tipPos.top, left: tipPos.left }
          : { top: '38%', left: '50%', transform: 'translate(-50%, -50%)' }
      }
    >
      <div className="tutorial-tip-title">{actionStep.title}</div>
      <p className="tutorial-tip-text">{actionStep.text}</p>
      <div className="tutorial-tip-foot">
        {dots}
        <button className="tutorial-skip-step" onClick={next}>
          Пропустить шаг
        </button>
      </div>
    </div>
  );
}
