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

interface TutorialProps {
  open: boolean;
  onClose(): void;
  navigate: TutorialNavigate;
  progress: TutorialProgress;
}

type Step =
  | { kind: 'center'; emoji: string; title: string; text: string; cta: string }
  | {
      kind: 'action';
      target: string;
      nav: 'generator' | 'plates' | 'upgrades';
      title: string;
      text: string;
      waitFor: 'spin' | 'upgrade' | 'equip';
    };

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
    target: '.spin-row .btn-spin',
    nav: 'generator',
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
    target: '.inventory-card .btn-keep',
    nav: 'plates',
    title: 'Поставь номер в слот',
    text: 'Номер в слоте приносит 0,5% своей цены каждый час — даже пока ты не в игре. Жми «В слот» на любом номере.',
    waitFor: 'equip',
  },
  {
    kind: 'action',
    target: '.btn-upgrade',
    nav: 'upgrades',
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

export function Tutorial({ open, onClose, navigate, progress }: TutorialProps) {
  const [stepIndex, setStepIndex] = useState(0);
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
      baseline.current = { ...progress };
    }
    if (!open) clearHighlight();
  }, [open]);

  // Navigate to the screen the current step points at
  useEffect(() => {
    if (!open) return;
    if (step.kind !== 'action' || !step.nav) return;
    if (step.nav === 'generator') navigate.toGenerator();
    else if (step.nav === 'plates') navigate.toPlates();
    else if (step.nav === 'upgrades') navigate.toUpgrades();
  }, [stepIndex, open]);

  // Capture the baseline counters when a step starts
  useEffect(() => {
    baseline.current = { spins: progress.spins, upgrades: progress.upgrades, equipped: progress.equipped };
  }, [stepIndex]);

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

  // Spotlight on the target element + tooltip positioning (re-checked while open)
  useEffect(() => {
    if (!open) {
      clearHighlight();
      return;
    }
    const tick = () => {
      clearHighlight();
      if (step.kind !== 'action') {
        setTipPos(null);
        return;
      }
      const el = document.querySelector(step.target);
      if (!el) {
        setTipPos(null);
        return;
      }
      el.classList.add(HIGHLIGHT_CLASS);
      highlightedRef.current = el;
      const rect = el.getBoundingClientRect();
      const fitsBelow = rect.bottom + 210 < window.innerHeight;
      const top = fitsBelow ? rect.bottom + 14 : Math.max(12, rect.top - 205);
      const left = Math.min(Math.max(12, rect.left + rect.width / 2 - 160), window.innerWidth - 332);
      setTipPos({ top, left });
    };
    tick();
    const t = setInterval(tick, 400);
    window.addEventListener('resize', tick);
    return () => {
      clearInterval(t);
      window.removeEventListener('resize', tick);
      clearHighlight();
    };
  }, [stepIndex, open]);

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
          <button className="btn btn-primary" onClick={next}>
            {step.cta}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tutorial-tip" style={tipPos ? { top: tipPos.top, left: tipPos.left } : { top: '40%', left: '50%', transform: 'translate(-50%, -50%)' }}>
      <div className="tutorial-tip-title">{step.title}</div>
      <p className="tutorial-tip-text">{step.text}</p>
      <div className="tutorial-tip-foot">
        {dots}
        <button className="tutorial-skip-step" onClick={next}>
          Пропустить шаг
        </button>
      </div>
    </div>
  );
}
