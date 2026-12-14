import { useEffect, useRef, useState } from 'react';
import { Confetti } from './Confetti';
import { api } from '../api';
import { useStore } from '../state';

export interface TutorialNavigate {
  toGenerator(): void;
  toPlates(): void;
  toUpgrades(): void;
  /** Close the coach and return the player to the main game screen */
  toOverview(): void;
}

/** Which screen the player is currently on (driven from Shell) */
export type TutorialScreen = 'generator' | 'plates' | 'upgrades' | 'other';

interface TutorialProps {
  open: boolean;
  onClose(): void;
  navigate: TutorialNavigate;
  screen: TutorialScreen;
}

/** Step ids — persisted server-side (users.tutorial_step) */
const WELCOME = 1;
const SPIN = 2;
const REWARD = 3;
const SLOT = 4;
const UPGRADE = 5;
const FINISH = 6;
const DONE = 7;

const TOTAL = 6;

interface CenterStepDef {
  kind: 'center';
  id: number;
  emoji?: string;
  title: string;
  text: string;
  cta: string;
  confetti?: boolean;
}

interface ActionStepDef {
  kind: 'action';
  id: number;
  title: string;
  /** Screen the step lives on — the player is locked here until done */
  screen: Exclude<TutorialScreen, 'other'>;
  /** Whole-screen element kept fully visible during the step */
  spot: string;
  /** Clickable target per phase (phase 0 first) */
  clickTargets: string[];
  /** Ring targets per phase (may include a container around the click target) */
  ringTargets: string[][];
  /** Instruction text per phase */
  texts: string[];
  /** Real game event that completes the step */
  wait: 'spin' | 'equip' | 'upgrade';
}

type StepDef = CenterStepDef | ActionStepDef;

const STEPS: Record<number, StepDef> = {
  [WELCOME]: {
    kind: 'center',
    id: WELCOME,
    emoji: '🎰',
    title: 'Давай освоимся!',
    text: 'Всего 4 действия — и ты научишься получать номера, устанавливать их и зарабатывать. Следуй за подсказками!',
    cta: 'ПОГНАЛИ',
  },
  [SPIN]: {
    kind: 'action',
    id: SPIN,
    title: 'Сделай первую крутку',
    screen: 'generator',
    spot: '.generator-screen',
    clickTargets: ['.spin-row .btn-spin'],
    ringTargets: [['.spin-row .btn-spin']],
    texts: ['Жми большую зелёную кнопку — спишется 2 500 ₽ и выпадет твой первый номер.'],
    wait: 'spin',
  },
  [REWARD]: {
    kind: 'center',
    id: REWARD,
    title: 'Первый номер — твой!',
    text: 'Барабаны докрутились — номер уже лежит в инвентаре. Дальше: слот и прокачка.',
    cta: 'ДАЛЬШЕ',
    confetti: true,
  },
  [SLOT]: {
    kind: 'action',
    id: SLOT,
    title: 'Поставь номер в слот',
    screen: 'plates',
    spot: '.screen',
    clickTargets: ['.slot-tile.empty', '.slot-picker-row .btn-primary'],
    ringTargets: [['.slot-tile.empty'], ['.slot-picker-row .btn-primary']],
    texts: [
      'Нажми на свободный слот с плюсом, чтобы установить свой первый номер.',
      'Установи свой номер — нажми зелёную кнопку «В СЛОТ» напротив любого номера.',
    ],
    wait: 'equip',
  },
  [UPGRADE]: {
    kind: 'action',
    id: UPGRADE,
    title: 'Вкачайся один раз',
    screen: 'upgrades',
    spot: '.screen',
    clickTargets: ['.btn-upgrade'],
    ringTargets: [['.branch-card', '.btn-upgrade']],
    texts: [
      'Жми «ПРОКАЧАТЬ» на первом узле (Скорость) за 8 000 ₽ — каждая крутка станет быстрее, и это навсегда.',
    ],
    wait: 'upgrade',
  },
  [FINISH]: {
    kind: 'center',
    id: FINISH,
    title: 'Ты готов!',
    text: 'Ты научился крутить номера, устанавливать их в слоты и улучшать генератор. Теперь можешь развивать свою коллекцию и зарабатывать больше!',
    cta: 'ИГРАТЬ',
    confetti: true,
  },
};

const DIM_OUT = 'rgba(5, 6, 10, 0.55)';
const DIM_IN = 'rgba(5, 6, 10, 0.4)';
const ACCENT = '#ffd34d';

/** TutorialManager — a finite state machine driven by real game events.
 *  Current step is persisted server-side (users.tutorial_step) and survives
 *  restarts; transitions happen only after confirmed game events. */
export function Tutorial({ open, onClose, navigate, screen }: TutorialProps) {
  const { state, markTutorialStep } = useStore();
  const [phase, setPhase] = useState(0);
  const advancedRef = useRef(false);
  const scrolledRef = useRef('');
  const baseline = useRef({ spins: 0, upgrades: 0, equipped: 0 });

  const stepId = open ? Math.min(Math.max(state?.user.tutorialStep ?? WELCOME, WELCOME), FINISH) : 0;
  const def = STEPS[stepId];
  const actionStep = def?.kind === 'action' ? def : null;
  const last = stepId === FINISH;

  // --- spotlight layers (built once per open, mutated per frame) ---
  const layersRef = useRef<HTMLDivElement[] | null>(null);

  const clearSpotlight = () => {
    document.querySelectorAll('[data-tutorial-dim="1"]').forEach((d) => d.remove());
    document.querySelectorAll('[data-tutorial-elevated="1"]').forEach((el) => {
      el.classList.remove('tutorial-target');
      el.removeAttribute('data-tutorial-elevated');
    });
    layersRef.current = null;
  };

  const buildSpotlight = (): HTMLDivElement[] => {
    const dim = (): HTMLDivElement => {
      const d = document.createElement('div');
      d.style.position = 'fixed';
      d.style.left = '0';
      d.style.top = '0';
      d.style.background = DIM_IN;
      d.style.pointerEvents = 'auto';
      d.style.zIndex = '95';
      d.setAttribute('data-tutorial-dim', '1');
      document.body.appendChild(d);
      return d;
    };
    const ring = document.createElement('div');
    ring.style.position = 'fixed';
    ring.style.zIndex = '97';
    ring.style.pointerEvents = 'none';
    ring.style.border = `3px solid ${ACCENT}`;
    ring.style.borderRadius = '14px';
    ring.style.boxShadow = '0 0 20px rgba(255, 211, 77, 0.5)';
    ring.style.transition = 'all 120ms ease-out';
    ring.setAttribute('data-tutorial-dim', '1');
    document.body.appendChild(ring);
    return [dim(), dim(), dim(), dim(), ring];
  };

  const setRect = (d: HTMLDivElement, x: number, y: number, w: number, h: number, dim: string): void => {
    d.style.left = `${Math.round(x)}px`;
    d.style.top = `${Math.round(y)}px`;
    d.style.width = `${Math.max(0, Math.round(w))}px`;
    d.style.height = `${Math.max(0, Math.round(h))}px`;
    d.style.background = dim;
    d.style.display = 'block';
  };

  /** Dim everything outside spotRect; inside it — light dim around the rings */
  const applySpotlight = (spotRect: DOMRect | null, ringRects: DOMRect[]): void => {
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const layers = layersRef.current!;
    const [topP, bottomP, leftP, rightP, ring] = layers;
    // hide everything, then reveal per-panel
    topP.style.display = 'none';
    bottomP.style.display = 'none';
    leftP.style.display = 'none';
    rightP.style.display = 'none';
    ring.style.display = 'none';
    if (!spotRect) return;
    // outside the spot area
    setRect(topP, 0, 0, vw, Math.max(0, spotRect.top), DIM_OUT);
    setRect(bottomP, 0, spotRect.bottom, vw, Math.max(0, vh - spotRect.bottom), DIM_OUT);
    setRect(leftP, 0, spotRect.top, Math.max(0, spotRect.left), spotRect.height, DIM_OUT);
    setRect(rightP, spotRect.right, spotRect.top, Math.max(0, vw - spotRect.right), spotRect.height, DIM_OUT);
    // inside the spot area — light dim around the first ring rect
    const t = ringRects[0];
    if (!t) return;
    const sx = spotRect.left;
    const sr = spotRect.right;
    const sy = spotRect.top;
    const sb = spotRect.bottom;
    setRect(topP, sx, sy, sr - sx, Math.max(0, t.top - sy), DIM_IN);
    setRect(bottomP, sx, t.bottom, sr - sx, Math.max(0, sb - t.bottom), DIM_IN);
    setRect(leftP, sx, t.top, Math.max(0, t.left - sx), t.height, DIM_IN);
    setRect(rightP, t.right, t.top, Math.max(0, sr - t.right), t.height, DIM_IN);
    // ring around the click target
    setRect(ring, t.left - 3, t.top - 3, t.width + 6, t.height + 6, 'transparent');
    ring.style.display = 'block';
  };

  // Lock page scroll while the coach is on screen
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

  // Reset the transient phase when the step changes
  useEffect(() => {
    setPhase(0);
    advancedRef.current = false;
    scrolledRef.current = '';
    baseline.current = {
      spins: state?.user.spins ?? 0,
      upgrades: state?.upgrades.length ?? 0,
      equipped: state?.equipped.length ?? 0,
    };
  }, [stepId]);

  // Navigate to the screen of the current step
  useEffect(() => {
    if (!open || !def || def.kind !== 'action') return;
    if (screen === def.screen) return;
    if (def.screen === 'generator') navigate.toGenerator();
    else if (def.screen === 'plates') navigate.toPlates();
    else if (def.screen === 'upgrades') navigate.toUpgrades();
  }, [stepId, open, screen, def, navigate]);

  // Advance on confirmed game events
  useEffect(() => {
    if (!open || !actionStep || advancedRef.current) return;
    const wait = actionStep.wait;
    const base = baseline.current;
    const done =
      (wait === 'spin' && (state?.user.spins ?? 0) > base.spins) ||
      (wait === 'equip' && (state?.equipped.length ?? 0) > base.equipped) ||
      (wait === 'upgrade' && (state?.upgrades.length ?? 0) > base.upgrades);
    if (!done) return;
    advancedRef.current = true;
    const next = Math.min(stepId + 1, FINISH);
    markTutorialStep(next);
    void api.tutorialStep(next).catch(() => {
      // retry once — the server flag is monotonic, a failed POST would leave
      // the player stuck on this step after a restart
      setTimeout(() => void api.tutorialStep(next).catch(() => {}), 2000);
    });
  }, [state?.user.spins, state?.equipped.length, state?.upgrades.length, open, actionStep, stepId, markTutorialStep]);

  // The live tracking loop: screen lock, spotlight, real element bounds
  useEffect(() => {
    if (!open) {
      clearSpotlight();
      return;
    }
    if (!layersRef.current) layersRef.current = buildSpotlight();
    const layers = layersRef.current!;
    const [topP, bottomP, leftP, rightP, ring] = layers;

    const frame = () => {
      const def = STEPS[stepId];
      if (!def || def.kind !== 'action') {
        // center steps: full-screen dim only
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        setRect(topP, 0, 0, vw, vh, DIM_OUT);
        bottomP.style.display = 'none';
        leftP.style.display = 'none';
        rightP.style.display = 'none';
        ring.style.display = 'none';
        return;
      }
      // screen lock: bounce the player back if they wandered off
      if (screen !== def.screen) {
        if (def.screen === 'generator') navigate.toGenerator();
        else if (def.screen === 'plates') navigate.toPlates();
        else if (def.screen === 'upgrades') navigate.toUpgrades();
        return;
      }
      const phaseIdx = def.id === SLOT ? Math.min(phase, 1) : 0;
      const clickSel = def.clickTargets[Math.min(phaseIdx, def.clickTargets.length - 1)]!;
      const el = document.querySelector(clickSel);
      if (!el) return;
      const spotEl = document.querySelector(def.spot);
      const spotRect = spotEl?.getBoundingClientRect() ?? null;
      const clickRect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const pickerOpen = document.querySelector('.slot-picker-list') !== null;
      // picker phase: the modal must float above the dim panels
      const withPanels = !(def.id === SLOT && pickerOpen);
      const t = clickRect;
      const sx = spotRect?.left ?? 0;
      const sr = spotRect?.right ?? vw;
      const sy = spotRect?.top ?? 0;
      const sb = spotRect?.bottom ?? vh;
      if (withPanels) {
        setRect(topP, 0, 0, vw, Math.max(0, sy), DIM_OUT);
        setRect(bottomP, 0, sb, vw, Math.max(0, vh - sb), DIM_OUT);
        setRect(leftP, 0, sy, Math.max(0, sx), sb - sy, DIM_OUT);
        setRect(rightP, sr, sy, Math.max(0, vw - sr), sb - sy, DIM_OUT);
      } else {
        topP.style.display = 'none';
        bottomP.style.display = 'none';
        leftP.style.display = 'none';
        rightP.style.display = 'none';
      }
      // light dim inside the spot area around the click target
      setRect(leftP, sx, t.top, Math.max(0, t.left - sx), t.height, DIM_IN);
      setRect(rightP, t.right, t.top, Math.max(0, sr - t.right), t.height, DIM_IN);
      setRect(topP, sx, sy, sr - sx, Math.max(0, t.top - sy), DIM_IN);
      setRect(bottomP, sx, t.bottom, sr - sx, Math.max(0, sb - t.bottom), DIM_IN);
      // ring exactly on the click target
      setRect(ring, t.left - 3, t.top - 3, t.width + 6, t.height + 6, 'transparent');
      ring.style.display = 'block';
      // elevate the clickable target above the dim panels
      el.classList.add('tutorial-target');
      el.closest('.modal')?.classList.add('tutorial-target');
      el.closest('.modal-backdrop')?.classList.add('tutorial-target');
    };
    let raf = 0;
    const loop = () => {
      frame();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      clearSpotlight();
    };
  }, [stepId, phase, open, screen, navigate]);

  if (!open || !def) return null;

  const skip = () => {
    navigate.toOverview();
    onClose();
  };
  const dots = (
    <div className="tutorial-dots">
      {Array.from({ length: TOTAL }, (_, i) => (
        <span key={i} className={i === stepId - 1 ? 'active' : ''} />
      ))}
    </div>
  );

  if (def.kind === 'center') {
    return (
      <div className="tutorial-backdrop">
        <div className="tutorial-card card">
          <button className="tutorial-skip" onClick={skip}>
            Пропустить
          </button>
          {def.confetti && <Confetti burst={stepId} />}
          {def.emoji && <div className="tutorial-emoji">{def.emoji}</div>}
          <div className="tutorial-title">{def.title}</div>
          <p className="tutorial-text">{def.text}</p>
          {dots}
          <button
            className="btn btn-primary"
            onClick={() => {
              markTutorialStep(Math.min(stepId + 1, FINISH));
              void api.tutorialStep(Math.min(stepId + 1, FINISH)).catch(() => {});
            }}
          >
            {def.cta}
          </button>
        </div>
      </div>
    );
  }

  const phaseText = actionStep!.texts[Math.min(phase, actionStep!.texts.length - 1)]!;

  // Action step: instruction bar in the reserved slot at the top of the page —
  // it can never overlap the highlighted button, cards or any content
  return (
    <div className="tutorial-bar">
      <div className="tutorial-bar-head">
        <span className="tutorial-bar-title">{actionStep!.title}</span>
        {dots}
        <button className="tutorial-skip-step" onClick={skip}>
          Пропустить обучение
        </button>
      </div>
      <p className="tutorial-bar-text">{phaseText}</p>
    </div>
  );
}
