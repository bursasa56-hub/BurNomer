import { useEffect, useRef, useState } from 'react';
import { Confetti } from './Confetti';
import { api } from '../api';
import { useStore } from '../state';

export interface TutorialNavigate {
  toGenerator(): void;
  toPlates(): void;
  toUpgrades(): void;
  toOverview(): void;
}

/** Which screen the player is currently on (driven from Shell) */
export type TutorialScreen = 'generator' | 'plates' | 'profile' | 'upgrades' | 'other';

interface TutorialProps {
  open: boolean;
  onClose(): void;
  navigate: TutorialNavigate;
  screen: TutorialScreen;
  /** serverNow − client clock; aligns timers with server timestamps */
  clockOffset: number;
}

type WaitKind = 'spin' | 'equip' | 'upgrade';

interface ClickStepDef {
  kind: 'click';
  id: number;
  /** Screen the player must be on during this step */
  screen: TutorialScreen;
  /** Clickable target selector */
  target: string;
  /** Ring selectors (the click target + optionally a container card) */
  rings: string[];
  title: string;
  text: string;
  /** Real game event that completes the step → ready pause → auto-next */
  waitFor?: WaitKind;
  /** Navigation steps complete when the player arrives at this screen */
  arriveScreen?: TutorialScreen;
  /** Text shown after the action is confirmed */
  readyText?: string;
}

interface CenterStepDef {
  kind: 'center';
  id: number;
  title: string;
  text: string;
  cta: string;
  confetti?: boolean;
}

type StepDef = ClickStepDef | CenterStepDef;

const WELCOME = 1;
const SPIN = 2;
const REWARD = 3;
const NAV_PLATES = 4;
const SLOT_TILE = 5;
const SLOT_PICKER = 6;
const NAV_PROFILE = 7;
const NAV_UPGRADES = 8;
const UPGRADE = 9;
const FINISH = 10;
const TOTAL = 10;

const STEPS: Record<number, StepDef> = {
  [WELCOME]: {
    kind: 'center',
    id: WELCOME,
    title: 'Давай освоимся!',
    text: 'Пройди короткие шаги — и ты научишься получать номера, устанавливать их в слоты и зарабатывать. Следуй за подсказками!',
    cta: 'ПОГНАЛИ',
  },
  [SPIN]: {
    kind: 'click',
    id: SPIN,
    screen: 'generator',
    target: '.spin-row .btn-spin',
    rings: ['.spin-row .btn-spin'],
    title: 'Сделай первую крутку',
    text: 'Жми большую зелёную кнопку — спишется 2 500 ₽ и выпадет твой первый номер.',
    waitFor: 'spin',
    readyText: 'Отлично! Смотри, что выпало — сейчас перейдём в инвентарь.',
  },
  [REWARD]: {
    kind: 'center',
    id: REWARD,
    title: 'Первый номер — твой!',
    text: 'Номер уже лежит в инвентаре. Дальше поставим его в слот — он начнёт приносить доход каждый час.',
    cta: 'ДАЛЬШЕ',
    confetti: true,
  },
  [NAV_PLATES]: {
    kind: 'click',
    id: NAV_PLATES,
    screen: 'generator',
    target: '[data-tut="tab-plates"]',
    rings: ['[data-tut="tab-plates"]'],
    title: 'Открой инвентарь',
    text: 'Нажми «Инвентарь» внизу экрана — там твои номера и слоты.',
    arriveScreen: 'plates',
  },
  [SLOT_TILE]: {
    kind: 'click',
    id: SLOT_TILE,
    screen: 'plates',
    target: '.slot-tile.empty',
    rings: ['.slot-tile.empty'],
    title: 'Поставь номер в слот',
    text: 'Нажми на свободный слот с плюсом — откроется выбор номера.',
  },
  [SLOT_PICKER]: {
    kind: 'click',
    id: SLOT_PICKER,
    screen: 'plates',
    target: '.slot-picker-row .btn-primary',
    rings: ['.slot-picker-row .btn-primary'],
    title: 'Установи свой номер',
    text: 'Нажми зелёную кнопку «В СЛОТ» — номер начнёт приносить доход каждый час.',
    waitFor: 'equip',
    readyText: 'Номер установлен! Доход капает каждый час.',
  },
  [NAV_PROFILE]: {
    kind: 'click',
    id: NAV_PROFILE,
    screen: 'plates',
    target: '[data-tut="tab-profile"]',
    rings: ['[data-tut="tab-profile"]'],
    title: 'Открой профиль',
    text: 'Теперь прокачка: нажми «Профиль» внизу экрана.',
    arriveScreen: 'profile',
  },
  [NAV_UPGRADES]: {
    kind: 'click',
    id: NAV_UPGRADES,
    screen: 'profile',
    target: '[data-tut="menu-upgrades"]',
    rings: ['[data-tut="menu-upgrades"]'],
    title: 'Раздел прокачки',
    text: 'Нажми «Прокачка» в списке меню.',
    arriveScreen: 'upgrades',
  },
  [UPGRADE]: {
    kind: 'click',
    id: UPGRADE,
    screen: 'upgrades',
    target: '.btn-upgrade',
    rings: ['.branch-card', '.btn-upgrade'],
    title: 'Вкачайся один раз',
    text: 'Жми «ПРОКАЧАТЬ» на первом узле (Скорость) за 8 000 ₽ — каждая крутка станет быстрее, и это навсегда.',
    waitFor: 'upgrade',
    readyText: 'Скорость +1! Крутки быстрее — навсегда.',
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
const DIM_PAUSE = 'rgba(5, 6, 10, 0.45)';
const ACCENT = '#ffd34d';

/** TutorialManager — a finite state machine driven by real game events.
 *  The current step is persisted server-side (users.tutorial_step) and
 *  survives restarts; transitions happen only after confirmed game events. */
export function Tutorial({ open, onClose, navigate, screen, clockOffset }: TutorialProps) {
  const { state, markTutorialStep } = useStore();
  const [ready, setReady] = useState(false);
  const advancedRef = useRef(false);
  const scrolledRef = useRef('');
  const readyAdvanceAtRef = useRef<number | null>(null);
  const baseline = useRef({ spins: 0, upgrades: 0, equipped: 0 });
  const spotRef = useRef<HTMLDivElement[] | null>(null);

  const stepId = open ? Math.min(Math.max(state?.user.tutorialStep ?? WELCOME, WELCOME), FINISH) : 0;
  const def = open ? STEPS[stepId] : undefined;
  const actionStep = def?.kind === 'click' ? def : null;
  const last = stepId === FINISH;

  // refs mirroring props/state — the rAF loop reads these without re-binding
  const stepIdRef = useRef(0);
  const screenRef = useRef<TutorialScreen>(screen);
  const navigateRef = useRef(navigate);
  const stateRef = useRef(state);
  const clockOffsetRef = useRef(clockOffset);
  stepIdRef.current = stepId;
  screenRef.current = screen;
  navigateRef.current = navigate;
  stateRef.current = state;
  clockOffsetRef.current = clockOffset;

  const advance = (next: number) => {
    markTutorialStep(next);
    void api.tutorialStep(next).catch(() => {
      setTimeout(() => void api.tutorialStep(next).catch(() => {}), 2000);
    });
  };

  const skip = () => {
    navigate.toOverview();
    onClose();
  };

  // --- spotlight layers (built once per open, mutated per frame) ---
  const clearSpotlight = () => {
    document.querySelectorAll('[data-tutorial-spot="1"]').forEach((d) => d.remove());
    document.querySelectorAll('.tutorial-target').forEach((el) => {
      const htmlEl = el as HTMLElement;
      htmlEl.classList.remove('tutorial-target');
      htmlEl.removeAttribute('data-tutorial-elevated');
      if (htmlEl.getAttribute('data-tutorial-inline-pos') === '1') {
        htmlEl.style.removeProperty('position');
        htmlEl.removeAttribute('data-tutorial-inline-pos');
      }
    });
    spotRef.current = null;
  };

  const buildSpotlight = (): HTMLDivElement[] => {
    const mkDim = (): HTMLDivElement => {
      const d = document.createElement('div');
      d.style.position = 'fixed';
      d.style.left = '0';
      d.style.top = '0';
      d.style.zIndex = '95';
      d.style.background = DIM_OUT;
      // panels intercept clicks — nothing outside the ring is pressable
      d.setAttribute('data-tutorial-spot', '1');
      document.body.appendChild(d);
      return d;
    };
    const mkRing = (): HTMLDivElement => {
      const d = document.createElement('div');
      d.style.position = 'fixed';
      d.style.zIndex = '97';
      d.style.pointerEvents = 'none';
      d.style.border = `3px solid ${ACCENT}`;
      d.style.borderRadius = '14px';
      d.style.boxShadow = '0 0 20px rgba(255, 211, 77, 0.5)';
      d.style.transition = 'all 90ms ease-out';
      d.setAttribute('data-tutorial-spot', '1');
      document.body.appendChild(d);
      return d;
    };
    return [mkDim(), mkDim(), mkDim(), mkDim(), mkRing(), mkRing()];
  };

  const setRect = (d: HTMLDivElement, x: number, y: number, w: number, h: number, dim: string): void => {
    d.style.left = `${Math.round(x)}px`;
    d.style.top = `${Math.round(y)}px`;
    d.style.width = `${Math.max(0, Math.round(w))}px`;
    d.style.height = `${Math.max(0, Math.round(h))}px`;
    d.style.background = dim;
    d.style.display = 'block';
  };

  const elevate = (el: HTMLElement) => {
    el.classList.add('tutorial-target');
    if (getComputedStyle(el).position === 'static') {
      el.style.position = 'relative';
      el.setAttribute('data-tutorial-inline-pos', '1');
    }
    const modal = el.closest('.modal');
    if (modal) modal.classList.add('tutorial-target');
    const backdrop = el.closest('.modal-backdrop');
    if (backdrop) backdrop.classList.add('tutorial-target');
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

  // Reset the transient state when the step changes
  useEffect(() => {
    setReady(false);
    advancedRef.current = false;
    scrolledRef.current = '';
    readyAdvanceAtRef.current = null;
    baseline.current = {
      spins: state?.user.spins ?? 0,
      upgrades: state?.upgrades.length ?? 0,
      equipped: state?.equipped.length ?? 0,
    };
    // start every step from the top of the page — no pre-scrolled state
    window.scrollTo(0, 0);
    document.querySelectorAll('.screen, .app-main, .profile-section').forEach((el) => {
      (el as HTMLElement).scrollTop = 0;
    });
  }, [stepId]);

  // Auto-navigate to the screen of regular action steps on entry
  // (navigation steps are NOT auto-navigated — tapping the tab IS the lesson)
  useEffect(() => {
    if (!open || !actionStep) return;
    if (actionStep.waitFor && screen !== actionStep.screen) {
      if (actionStep.screen === 'generator') navigate.toGenerator();
      else if (actionStep.screen === 'plates') navigate.toPlates();
      else if (actionStep.screen === 'upgrades') navigate.toUpgrades();
    }
  }, [stepId, open, screen, actionStep, navigate]);

  // Show «ОТЛИЧНО!» when the awaited game event is confirmed, and schedule
  // the auto-continue: the spin step waits for the reel to finish + 1 s
  useEffect(() => {
    if (!open || !actionStep || !actionStep.waitFor || advancedRef.current) return;
    const wait = actionStep.waitFor;
    const base = baseline.current;
    const done =
      (wait === 'spin' && (state?.user.spins ?? 0) > base.spins) ||
      (wait === 'equip' && (state?.equipped.length ?? 0) > base.equipped) ||
      (wait === 'upgrade' && (state?.upgrades.length ?? 0) > base.upgrades);
    if (!done) return;
    advancedRef.current = true;
    setReady(true);
    // reward modal ~1 s after the reel animation ends (relative schedule —
    // immune to device clock skew)
    readyAdvanceAtRef.current = Date.now() + (state?.user.stats.cooldownMs || 10_000) + 1000;
  }, [state?.user.spins, state?.lastSpinAt, state?.user.stats.cooldownMs, state?.equipped.length, state?.upgrades.length, open, actionStep, clockOffset]);

  // The live tracking loop (rAF, single instance per open — no re-mount churn):
  // screen lock, spotlight on real bounds, ready pause with auto-continue
  useEffect(() => {
    if (!open) {
      clearSpotlight();
      return;
    }
    if (!spotRef.current) spotRef.current = buildSpotlight();
    const layers = spotRef.current!;
    const [topP, bottomP, leftP, rightP, ring1, ring2] = layers;

    const frame = () => {
      const stepId = stepIdRef.current;
      const def = STEPS[stepId];
      const curScreen = screenRef.current;
      const nav = navigateRef.current;
      const st = stateRef.current;
      const vh = window.innerHeight;
      const vw = window.innerWidth;

      if (!def || def.kind !== 'click') {
        // center steps use their own backdrop — hide the spotlight
        topP.style.display = 'none';
        bottomP.style.display = 'none';
        leftP.style.display = 'none';
        rightP.style.display = 'none';
        ring1.style.display = 'none';
        ring2.style.display = 'none';
        return;
      }

      // ready pause: the action is confirmed — block every click (including
      // the target), keep the result visible; auto-continue at the scheduled time
      if (advancedRef.current) {
        if (readyAdvanceAtRef.current !== null && Date.now() >= readyAdvanceAtRef.current) {
          readyAdvanceAtRef.current = null;
          advance(Math.min(stepId + 1, FINISH));
        }
        setRect(topP, 0, 0, vw, vh, DIM_PAUSE);
        bottomP.style.display = 'none';
        leftP.style.display = 'none';
        rightP.style.display = 'none';
        ring1.style.display = 'none';
        ring2.style.display = 'none';
        return;
      }

      // screen lock: bounce the player back if they wandered off.
      // Navigation steps have no lock — leaving via the guided tab IS the lesson.
      if (curScreen !== def.screen && !def.arriveScreen) {
        if (def.screen === 'generator') nav.toGenerator();
        else if (def.screen === 'plates') nav.toPlates();
        else if (def.screen === 'profile') nav.toOverview();
        else if (def.screen === 'upgrades') nav.toUpgrades();
        return;
      }
      // slot tile step completes when the picker is rendered
      if (def.id === SLOT_TILE) {
        const pickerOpen = document.querySelector('.slot-picker-list') !== null;
        if (pickerOpen) {
          advance(Math.min(def.id + 1, FINISH));
          return;
        }
      }
      const clickEl = document.querySelector(def.target);
      if (!clickEl) return;
      elevate(clickEl as HTMLElement);
      const clickRect = clickEl.getBoundingClientRect();
      // keep the target inside the safe zone: below the instruction bar,
      // above the tabbar — scroll only when it is actually outside
      const safeTop = 200;
      const safeBottom = vh - 110;
      const outside =
        clickRect.top < safeTop || clickRect.bottom > safeBottom || clickRect.height > safeBottom - safeTop;
      if (outside) {
        const desiredCenterY = safeTop + (safeBottom - safeTop) / 2 - clickRect.height / 2;
        const delta = clickRect.top - desiredCenterY;
        window.scrollTo({ top: window.scrollY + delta, behavior: 'smooth' });
      }
      // dim everything except the click target
      setRect(topP, 0, 0, vw, Math.max(0, clickRect.top), DIM_OUT);
      setRect(bottomP, 0, clickRect.bottom, vw, Math.max(0, vh - clickRect.bottom), DIM_OUT);
      setRect(leftP, 0, clickRect.top, Math.max(0, clickRect.left), clickRect.height, DIM_OUT);
      setRect(rightP, clickRect.right, clickRect.top, Math.max(0, vw - clickRect.right), clickRect.height, DIM_OUT);
      // ring 1 on the click target
      setRect(ring1, clickRect.left - 3, clickRect.top - 3, clickRect.width + 6, clickRect.height + 6, 'transparent');
      ring1.style.display = 'block';
      // ring 2 on a container (e.g. the СКОРОСТЬ branch card on the upgrade step)
      const containerSel = def.rings[1];
      const containerEl = containerSel ? document.querySelector(containerSel) : null;
      if (containerEl) {
        const r2 = containerEl.getBoundingClientRect();
        setRect(ring2, r2.left - 3, r2.top - 3, r2.width + 6, r2.height + 6, 'transparent');
        ring2.style.display = 'block';
      } else {
        ring2.style.display = 'none';
      }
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
  }, [open]);

  if (!open || !def) return null;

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
          <div className="tutorial-title">{def.title}</div>
          <p className="tutorial-text">{def.text}</p>
          {dots}
          <button
            className="btn btn-primary"
            onClick={() => {
              if (def.id === FINISH) {
                navigate.toOverview();
                onClose();
              } else {
                advance(Math.min(def.id + 1, FINISH));
              }
            }}
          >
            {def.cta}
          </button>
        </div>
      </div>
    );
  }

  const clickDef = def;
  const barText = ready && clickDef.readyText ? clickDef.readyText : clickDef.text;
  return (
    <div className="tutorial-bar">
      <div className="tutorial-bar-head">
        <span className="tutorial-bar-title">{clickDef.title}</span>
        {dots}
        <span className="tutorial-ver">v3</span>
        <button className="tutorial-skip-step" onClick={skip}>
          Пропустить
        </button>
      </div>
      <p className="tutorial-bar-text">{barText}</p>
    </div>
  );
}
