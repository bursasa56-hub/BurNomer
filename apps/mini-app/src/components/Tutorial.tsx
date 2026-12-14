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
  /** Whole-screen element kept fully visible during the step */
  spot: string;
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
    spot: '.generator-screen',
    targets: ['.spin-row .btn-spin'],
    title: 'Сделай первую крутку',
    text: 'Жми большую зелёную кнопку — спишется 2 500 ₽ и выпадет твой первый номер.',
    waitFor: 'spin',
  },
  {
    kind: 'center',
    emoji: '🎉',
    title: 'Первый номер — твой!',
    text: 'Номер появился в инвентаре. Из него можно получить деньги: продать или поставить в слот на пассивный доход.',
    cta: 'ДАЛЬШЕ',
  },
  {
    kind: 'action',
    screen: 'plates',
    spot: '.screen',
    targets: ['.slot-tile.empty', '.slot-picker-row .btn-primary'],
    title: 'Поставь номер в слот',
    text: 'Тапни по пустому слоту с плюсом, выбери любой номер и нажми «В СЛОТ». Номер в слоте приносит 0,5% своей цены каждый час.',
    waitFor: 'equip',
  },
  {
    kind: 'action',
    screen: 'upgrades',
    spot: '.screen',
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
const DIM_OUT = 'rgba(5, 6, 10, 0.55)';
const DIM_IN = 'rgba(5, 6, 10, 0.35)';
const ACCENT = '#ffd34d';

export function Tutorial({ open, onClose, navigate, progress, screen }: TutorialProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [phase, setPhase] = useState(0);
  const [tipPos, setTipPos] = useState<{ top: number; left: number } | null>(null);
  const advancedRef = useRef(false);
  const scrolledRef = useRef('');
  const phaseTimerRef = useRef<number | null>(null);
  const baseline = useRef({ spins: 0, upgrades: 0, equipped: 0 });
  const elevatedRef = useRef<Element[]>([]);

  const step = STEPS[stepIndex]!;
  const last = stepIndex === STEPS.length - 1;

  // --- spotlight: fixed viewport panels — the spot area stays fully visible ---
  const clearSpotlight = () => {
    document.querySelectorAll('[data-tutorial-dim="1"]').forEach((d) => d.remove());
    elevatedRef.current.forEach((el) => el.classList.remove('tutorial-target'));
    elevatedRef.current = [];
  };

  const panel = (css: Record<string, string>, dim: string): HTMLDivElement => {
    const d = document.createElement('div');
    for (const [k, v] of Object.entries(css)) (d.style as unknown as Record<string, string>)[k] = v;
    d.style.background = dim;
    // panels intercept clicks — nothing outside the highlighted target is pressable
    d.setAttribute('data-tutorial-dim', '1');
    document.body.appendChild(d);
    return d;
  };

  /** Elevate the clickable target (and its modal, if any) above the dim panels */
  const elevate = (el: Element) => {
    el.classList.add('tutorial-target');
    elevatedRef.current.push(el);
    const modal = el.closest('.modal');
    if (modal) {
      modal.classList.add('tutorial-target');
      elevatedRef.current.push(modal);
    }
    const backdrop = el.closest('.modal-backdrop');
    if (backdrop) {
      backdrop.classList.add('tutorial-target');
      elevatedRef.current.push(backdrop);
    }
  };

  /** Dim everything outside spotRect; inside it — dim only around targetRect */
  const applySpotlight = (spotRect: DOMRect | null, targetRect: DOMRect, withPanels: boolean) => {
    clearSpotlight();
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    if (withPanels && spotRect) {
      // outside the spot area
      panel({ position: 'fixed', left: '0', top: '0', width: `${vw}px`, height: `${Math.max(0, spotRect.top)}px` }, DIM_OUT);
      panel(
        { position: 'fixed', left: '0', top: `${spotRect.bottom}px`, width: `${vw}px`, height: `${Math.max(0, vh - spotRect.bottom)}px` },
        DIM_OUT,
      );
      panel(
        { position: 'fixed', left: '0', top: `${spotRect.top}px`, width: `${Math.max(0, spotRect.left)}px`, height: `${spotRect.height}px` },
        DIM_OUT,
      );
      panel(
        { position: 'fixed', left: `${spotRect.right}px`, top: `${spotRect.top}px`, width: `${Math.max(0, vw - spotRect.right)}px`, height: `${spotRect.height}px` },
        DIM_OUT,
      );
    }
    // inside the spot area — light dim around the target
    const t = targetRect;
    const sx = spotRect?.left ?? 0;
    const sr = spotRect?.right ?? vw;
    const sy = spotRect?.top ?? 0;
    const sb = spotRect?.bottom ?? vh;
    panel(
      { position: 'fixed', left: `${sx}px`, top: `${sy}px`, width: `${sr - sx}px`, height: `${Math.max(0, t.top - sy)}px` },
      DIM_IN,
    );
    panel(
      { position: 'fixed', left: `${sx}px`, top: `${t.bottom}px`, width: `${sr - sx}px`, height: `${Math.max(0, sb - t.bottom)}px` },
      DIM_IN,
    );
    panel(
      { position: 'fixed', left: `${sx}px`, top: `${t.top}px`, width: `${Math.max(0, t.left - sx)}px`, height: `${t.height}px` },
      DIM_IN,
    );
    panel(
      { position: 'fixed', left: `${t.right}px`, top: `${t.top}px`, width: `${Math.max(0, sr - t.right)}px`, height: `${t.height}px` },
      DIM_IN,
    );
    const ring = document.createElement('div');
    for (const [k, v] of Object.entries({
      position: 'fixed',
      left: `${t.left - 3}px`,
      top: `${t.top - 3}px`,
      width: `${t.width + 6}px`,
      height: `${t.height + 6}px`,
      border: `3px solid ${ACCENT}`,
      borderRadius: '14px',
      zIndex: '97',
      pointerEvents: 'none',
      boxShadow: '0 0 20px rgba(255, 211, 77, 0.5)',
    })) {
      (ring.style as unknown as Record<string, string>)[k] = v;
    }
    ring.setAttribute('data-tutorial-dim', '1');
    document.body.appendChild(ring);
  };

  // Lock page scroll while the coach is on screen:
  // block wheel/touchmove so the player can't scroll away manually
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
        clearSpotlight();
        return;
      }
      // equip step: advance the phase when the picker opens/closes — with a
      // short pause so the highlight switch is visible
      if (step.waitFor === 'equip') {
        const pickerOpen = document.querySelector('.slot-picker-list') !== null;
        if (pickerOpen && phase === 0 && phaseTimerRef.current === null) {
          phaseTimerRef.current = window.setTimeout(() => {
            phaseTimerRef.current = null;
            setPhase(1);
          }, 500);
        }
      }
      const spotEl = document.querySelector(step.spot);
      const spotRect = spotEl?.getBoundingClientRect() ?? null;
      const rect = el.getBoundingClientRect();
      // picker phase: the modal must float above the dim panels
      const withPanels = !(step.waitFor === 'equip' && phase === 1);
      applySpotlight(spotRect, rect, withPanels);
      elevate(el);
      // center the target once per step/phase
      const key = `${stepIndex}:${phase}`;
      if (scrolledRef.current !== key) {
        scrolledRef.current = key;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      const fitsBelow = rect.bottom + 220 < window.innerHeight;
      const top = fitsBelow ? rect.bottom + 26 : Math.max(12, rect.top - 225);
      const left = Math.min(Math.max(12, rect.left + rect.width / 2 - 160), window.innerWidth - 332);
      setTipPos({ top, left });
    };
    tick();
    const t = setInterval(tick, TICK_MS);
    window.addEventListener('resize', tick);
    return () => {
      clearInterval(t);
      window.removeEventListener('resize', tick);
      if (phaseTimerRef.current !== null) {
        clearTimeout(phaseTimerRef.current);
        phaseTimerRef.current = null;
      }
      clearSpotlight();
    };
  }, [stepIndex, phase, open, screen]);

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
    const delay = step.waitFor === 'spin' ? (progress.cooldownMs || 10_000) + 300 : 300;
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
