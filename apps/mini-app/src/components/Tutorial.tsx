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
    text: 'Номер появился в инвентаре. Из него можно получить деньги: продать или поставить в слот на пассивный доход.',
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
    text: 'Жми «ПРОКАЧАТЬ» на первом узле — каждая крутка станет чуть быстрее, и это навсегда.',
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

const HIGHLIGHT_CLASS = 'tutorial-highlight';
const TICK_MS = 300;

export function Tutorial({ open, onClose, navigate, progress, screen }: TutorialProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [phase, setPhase] = useState(0);
  const [tipPos, setTipPos] = useState<{ top: number; left: number } | null>(null);
  const highlightedRef = useRef<Element | null>(null);
  const baseline = useRef({ spins: 0, upgrades: 0, equipped: 0 });

  const step = STEPS[stepIndex]!;
  const last = stepIndex === STEPS.length - 1;

  const clearHighlight = () => {
    highlightedRef.current?.classList.remove(HIGHLIGHT_CLASS);
    highlightedRef.current = null;
  };

  // Reset to the intro whenever the tutorial opens
  useEffect(() => {
    if (open) {
      setStepIndex(0);
      setPhase(0);
      baseline.current = { ...progress };
    } else {
      clearHighlight();
    }
  }, [open]);

  // Capture the baseline counters when a step starts
  useEffect(() => {
    setPhase(0);
    baseline.current = { spins: progress.spins, upgrades: progress.upgrades, equipped: progress.equipped };
  }, [stepIndex]);

  // Lock the player on the step's screen + spotlight the current target
  useEffect(() => {
    if (!open) {
      clearHighlight();
      return;
    }
    const tick = () => {
      clearHighlight();
      if (step.kind === 'action') {
        // screen lock: bounce the player back if they wandered off
        if (screen !== step.screen) {
          if (step.screen === 'generator') navigate.toGenerator();
          else if (step.screen === 'plates') navigate.toPlates();
          else if (step.screen === 'upgrades') navigate.toUpgrades();
        }
        const target = step.targets[Math.min(phase, step.targets.length - 1)]!;
        const el = document.querySelector(target);
        if (!el) {
          setTipPos(null);
          return;
        }
        el.classList.add(HIGHLIGHT_CLASS);
        highlightedRef.current = el;
        const rect = el.getBoundingClientRect();
        const fitsBelow = rect.bottom + 220 < window.innerHeight;
        const top = fitsBelow ? rect.bottom + 14 : Math.max(12, rect.top - 210);
        const left = Math.min(Math.max(12, rect.left + rect.width / 2 - 160), window.innerWidth - 332);
        setTipPos({ top, left });
      } else {
        setTipPos(null);
      }
    };
    tick();
    const t = setInterval(tick, TICK_MS);
    window.addEventListener('resize', tick);
    return () => {
      clearInterval(t);
      window.removeEventListener('resize', tick);
      clearHighlight();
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

  // Advance when the awaited action lands in the refreshed state
  useEffect(() => {
    if (!open || step.kind !== 'action') return;
    const done =
      (step.waitFor === 'spin' && progress.spins > baseline.current.spins) ||
      (step.waitFor === 'equip' && progress.equipped > baseline.current.equipped) ||
      (step.waitFor === 'upgrade' && progress.upgrades > baseline.current.upgrades);
    if (!done) return;
    const t = setTimeout(() => setStepIndex((i) => Math.min(i + 1, STEPS.length - 1)), 800);
    return () => clearTimeout(t);
  }, [progress, stepIndex, open]);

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
