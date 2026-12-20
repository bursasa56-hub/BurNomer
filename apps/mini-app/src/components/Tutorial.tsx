import { useEffect, useRef, useState } from 'react';
import { Confetti } from './Confetti';
import { api } from '../api';
import { useStore } from '../state';

export interface TutorialNavigate {
  toGenerator(): void;
  toPlates(): void;
  toUpgrades(): void;
  toProfile(): void;
  toPass(): void;
  toOverview(): void;
}

/** Which screen the player is currently on (driven from Shell) */
export type TutorialScreen = 'generator' | 'plates' | 'profile' | 'upgrades' | 'pass' | 'other';

interface TutorialProps {
  open: boolean;
  onClose(): void;
  navigate: TutorialNavigate;
  screen: TutorialScreen;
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
  /** Real game event that completes the step */
  waitFor?: WaitKind;
  /** Navigation steps complete when the player arrives at this screen */
  arriveScreen?: TutorialScreen;
  /** Text shown after the action is confirmed */
  readyText?: string;
  /** Show-a-tile step: the coach bar gets a «ДАЛЬШЕ» button — no game action required */
  cta?: string;
  /** Free screen: no dim, no scroll lock — the player can scroll/tap freely */
  unlocked?: boolean;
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
const NAV_PROFILE_BACK = 10;
const PASS_OPEN = 11;
const PASS_PREMIUM = 12;
const PASS_FREE = 13;
const PASS_LOCK = 14;
const PASS_QUESTS_DAILY = 15;
const PASS_QUESTS_WEEKLY = 16;
const PASS_XP = 17;
const FINISH = 18;
const TOTAL = 18;

const STEPS: Record<number, StepDef> = {
  [WELCOME]: {
    kind: 'center',
    id: WELCOME,
    title: 'Давай освоимся!',
    text: 'Всего 4 действия — и ты научишься получать номера, устанавливать их и зарабатывать. Следуй за подсказками!',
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
    readyText: 'Отлично! Рассмотри, что выпало — потом жми «ДАЛЬШЕ».',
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
  [NAV_PROFILE_BACK]: {
    kind: 'click',
    id: NAV_PROFILE_BACK,
    screen: 'upgrades',
    target: '[data-tut="tab-profile"]',
    rings: ['[data-tut="tab-profile"]'],
    title: 'Теперь — боевой пропуск!',
    text: 'Нажми «Профиль» внизу экрана.',
    arriveScreen: 'profile',
  },
  [PASS_OPEN]: {
    kind: 'click',
    id: PASS_OPEN,
    screen: 'profile',
    target: '[data-tut="profile-hero"]',
    rings: ['[data-tut="profile-hero"]'],
    title: 'Пасс живёт здесь',
    text: 'Нажми на свою карточку с аватаркой, уровнем и балансом — откроется боевой пропуск.',
    arriveScreen: 'pass',
  },
  [PASS_PREMIUM]: {
    kind: 'click',
    id: PASS_PREMIUM,
    screen: 'pass',
    target: '[data-tut="pass-premium-tile"]',
    rings: ['[data-tut="pass-premium-tile"]'],
    title: 'Платный пропуск',
    text: '1000⭐ открывают премиум-награды на всех уровнях. Купить можно здесь или в магазине.',
    cta: 'ДАЛЬШЕ',
    unlocked: true,
  },
  [PASS_FREE]: {
    kind: 'click',
    id: PASS_FREE,
    screen: 'pass',
    target: '[data-tut="pass-free-tile"]',
    rings: ['[data-tut="pass-free-tile"]'],
    title: 'Бесплатные награды',
    text: 'Нижний ряд — награды для всех. Когда награда доступна, внизу плитки появится кнопка «Собрать».',
    cta: 'ДАЛЬШЕ',
    unlocked: true,
  },
  [PASS_LOCK]: {
    kind: 'click',
    id: PASS_LOCK,
    screen: 'pass',
    target: '[data-tut="pass-locked-tile"]',
    rings: ['[data-tut="pass-locked-tile"]'],
    title: 'Замок = уровень впереди',
    text: 'Уровни с замком ещё не открыты. Качай опыт — и они откроются. Листай ленту вправо!',
    cta: 'ДАЛЬШЕ',
    unlocked: true,
  },
  [PASS_QUESTS_DAILY]: {
    kind: 'click',
    id: PASS_QUESTS_DAILY,
    screen: 'pass',
    target: '[data-tut="pass-quests-daily"]',
    rings: ['[data-tut="pass-quests-daily"]'],
    title: 'Ежедневные задания',
    text: 'Каждый день — список заданий. Выполняй их и жми «Забрать», чтобы получить +300 XP.',
    cta: 'ДАЛЬШЕ',
    unlocked: true,
  },
  [PASS_QUESTS_WEEKLY]: {
    kind: 'click',
    id: PASS_QUESTS_WEEKLY,
    screen: 'pass',
    target: '[data-tut="pass-quests-weekly"]',
    rings: ['[data-tut="pass-quests-weekly"]'],
    title: 'Недельные задания',
    text: 'Нажми «Еженедельные» — крупные задания на неделю: +1000 XP за каждое. Сброс в понедельник.',
    cta: 'ДАЛЬШЕ',
    unlocked: true,
  },
  [PASS_XP]: {
    kind: 'click',
    id: PASS_XP,
    screen: 'pass',
    target: '[data-tut="pass-header"]',
    rings: ['[data-tut="pass-header"]'],
    title: '1000 XP = 1 уровень',
    text: 'Следи за прогрессом здесь. Выполняй задания, качай пасс и забирай награды!',
    cta: 'ДАЛЬШЕ',
    unlocked: true,
  },
  [FINISH]: {
    kind: 'center',
    id: FINISH,
    title: 'Ты готов!',
    text: 'Ты научился крутить номера, ставить их в слоты и прокачивать генератор. Выполняй задания, качай боевой пропуск и получай ещё больше наград!',
    cta: 'ИГРАТЬ',
    confetti: true,
  },
};

const DIM = 'rgba(5, 6, 10, 0.55)';
const ACCENT = '#ffd34d';

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/** Keeps the page scroll pinned: computes the minimal scroll offset that puts
 *  the target inside the visible zone (between the coach bar and the tabbar)
 *  and enforces it EVERY frame — nothing (keyboard, WebView scroll
 *  restoration, momentum) can move the page elsewhere. */
function useScrollLock() {
  const lockY = useRef<number | null>(null);
  const enforce = (el: HTMLElement) => {
    const vh = window.innerHeight;
    const bar = document.querySelector('.tutorial-bar');
    const tab = document.querySelector('.tabbar');
    const zoneTop = (bar ? bar.getBoundingClientRect().bottom : 120) + 20;
    const zoneBottom = (tab ? tab.getBoundingClientRect().top : vh - 90) - 8;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);
    const cur = window.scrollY;
    const r = el.getBoundingClientRect();
    const inside = r.top >= zoneTop && r.bottom <= zoneBottom;
    if (!inside) {
      let delta = 0;
      if (r.bottom > zoneBottom) delta = r.bottom - zoneBottom;
      else if (r.top < zoneTop) delta = r.top - zoneTop;
      const y = clamp(cur + delta, 0, maxScroll);
      if (Math.abs(cur - y) > 1) window.scrollTo(0, y);
      lockY.current = y;
    } else if (lockY.current !== null && Math.abs(cur - lockY.current) > 1) {
      window.scrollTo(0, lockY.current);
    }
  };
  const reset = () => {
    lockY.current = 0;
    window.scrollTo(0, 0);
    document.querySelectorAll('.screen, .app-main, .profile-section').forEach((el) => {
      (el as HTMLElement).scrollTop = 0;
    });
  };
  return { enforce, reset };
}

/** TutorialManager — a finite state machine driven by real game events.
 *  Current step is persisted server-side (users.tutorial_step) and survives
 *  restarts; transitions happen only after confirmed game events. */
export function Tutorial({ open, onClose, navigate, screen }: TutorialProps) {
  const { state, markTutorialStep } = useStore();
  const [ready, setReady] = useState(false);
  const advancedRef = useRef(false);
  const baseline = useRef({ spins: 0, upgrades: 0, equipped: 0 });
  const spotRef = useRef<HTMLDivElement[] | null>(null);
  const dbgRef = useRef<HTMLDivElement | null>(null);
  /** step id whose target was already scrolled into view (once per step) */
  const scrollDoneRef = useRef<number>(-1);
  const scroller = useScrollLock();

  const stepId = open ? clamp(state?.user.tutorialStep ?? WELCOME, WELCOME, FINISH) : 0;
  const def = STEPS[stepId];
  const actionStep = def?.kind === 'click' ? def : null;

  const advance = (next: number) => {
    markTutorialStep(next);
    void api.tutorialStep(next).catch(() => {
      setTimeout(() => void api.tutorialStep(next).catch(() => {}), 2000);
    });
  };

  // No active pass → the whole pass tour (steps 10..17) is skipped:
  // the tutorial jumps straight to the final card
  useEffect(() => {
    if (!open || state?.passActive !== false) return;
    if (stepId >= NAV_PROFILE_BACK && stepId < FINISH) advance(FINISH);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stepId, state?.passActive]);

  const skip = () => {
    navigate.toOverview();
    onClose();
  };

  // --- spotlight layers (built once per open, mutated per frame) ---
  const clearElevation = () => {
    document.querySelectorAll('.tutorial-target').forEach((el) => {
      const htmlEl = el as HTMLElement;
      htmlEl.classList.remove('tutorial-target');
      if (htmlEl.getAttribute('data-tutorial-inline-pos') === '1') {
        htmlEl.style.removeProperty('position');
        htmlEl.removeAttribute('data-tutorial-inline-pos');
      }
    });
  };

  const clearSpotlight = () => {
    document.querySelectorAll('[data-tutorial-spot="1"]').forEach((d) => d.remove());
    clearElevation();
    spotRef.current = null;
  };

  const buildSpotlight = (): HTMLDivElement[] => {
    const mkDim = (): HTMLDivElement => {
      const d = document.createElement('div');
      d.style.position = 'fixed';
      d.style.left = '0';
      d.style.top = '0';
      d.style.zIndex = '95';
      d.style.background = DIM;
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

  const setRect = (d: HTMLDivElement, x: number, y: number, w: number, h: number): void => {
    d.style.left = `${Math.round(x)}px`;
    d.style.top = `${Math.round(y)}px`;
    d.style.width = `${Math.max(0, Math.round(w))}px`;
    d.style.height = `${Math.max(0, Math.round(h))}px`;
    d.style.display = 'block';
  };

  const hideAll = (layers: HTMLDivElement[]) => layers.forEach((d) => (d.style.display = 'none'));

  const elevate = (el: HTMLElement) => {
    clearElevation();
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

  // NOTE: no document-level touchmove/wheel blocking and no per-frame scroll
  // pinning — on Android they froze scrolling on every page while the tour
  // was open. The coach just highlights targets; the screen scrolls freely

  // Lock manual scrolling on LOCKED steps (unlocked steps scroll freely).
  // Android root cause was disableVerticalSwipes — fixed separately, so the
  // lock itself is safe again and works as intended on every platform
  useEffect(() => {
    if (!open) return;
    const cur = STEPS[stepId];
    if (cur?.kind === 'click' && cur.unlocked) return;
    const block = (e: Event) => e.preventDefault();
    document.addEventListener('wheel', block, { passive: false, capture: true });
    document.addEventListener('touchmove', block, { passive: false, capture: true });
    return () => {
      document.removeEventListener('wheel', block, { capture: true } as EventListenerOptions);
      document.removeEventListener('touchmove', block, { capture: true } as EventListenerOptions);
    };
  }, [open, stepId]);

  // Reset transient state on every step change — unlocked steps keep the
  // player's scroll position (no teleport to the top)
  useEffect(() => {
    setReady(false);
    advancedRef.current = false;
    scrollDoneRef.current = -1;
    baseline.current = {
      spins: state?.user.spins ?? 0,
      upgrades: state?.upgrades.length ?? 0,
      equipped: state?.equipped.length ?? 0,
    };
    const cur = STEPS[stepId];
    if (!(cur?.kind === 'click' && cur.unlocked)) scroller.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepId]);

  // Auto-navigate to the screen of event-waiting steps on entry
  // (navigation steps are NOT auto-navigated — tapping the tab IS the lesson)
  useEffect(() => {
    if (!open || !actionStep) return;
    if (actionStep.waitFor && screen !== actionStep.screen) {
      if (actionStep.screen === 'generator') navigate.toGenerator();
      else if (actionStep.screen === 'plates') navigate.toPlates();
      else if (actionStep.screen === 'upgrades') navigate.toUpgrades();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepId, open, screen, actionStep]);

  // The live tracking loop (rAF): screen lock, scroll pin, spotlight
  useEffect(() => {
    if (!open) {
      clearSpotlight();
      return;
    }
    if (!spotRef.current) spotRef.current = buildSpotlight();
    const layers = spotRef.current!;
    const [topP, bottomP, leftP, rightP, ring1, ring2] = layers;

    const frame = () => {
      const cur = STEPS[stepId];
      // pin the coach bar right above the section's content (measured) —
      // never above the top chrome: header + season banner/timer all count
      const barEl = document.querySelector('.tutorial-bar');
      const spacerEl = document.querySelector('.tutorial-spacer');
      const chrome = document.querySelectorAll<HTMLElement>('.app-header, .season-banner, .season-timer');
      if (barEl && chrome.length > 0) {
        let chromeBottom = 0;
        for (const el of chrome) {
          const bottom = el.getBoundingClientRect().bottom;
          if (bottom > chromeBottom) chromeBottom = bottom;
        }
        const barH = barEl.getBoundingClientRect().height;
        const contentTop = spacerEl ? spacerEl.getBoundingClientRect().bottom : chromeBottom + 120;
        const barTop = Math.max(chromeBottom + 6, contentTop - barH - 10);
        (barEl as HTMLElement).style.top = `${Math.round(barTop)}px`;
      }
      if (!cur || cur.kind !== 'click') {
        hideAll(layers);
        if (dbgRef.current) {
          dbgRef.current.textContent = `шаг ${stepId}`;
        }
        return;
      }
      // unlocked step: screen stays fully interactive — no dim, no rings,
      // no scroll pinning; only the coach bar with «ДАЛЬШЕ» is shown
      if (cur.unlocked) {
        hideAll(layers);
        clearElevation();
        if (dbgRef.current) {
          dbgRef.current.textContent = `шаг ${stepId}`;
        }
        return;
      }
      // screen lock: bounce the player back if they wandered off — but hold
      // on navigation steps (the tap IS the lesson) and during the ready
      // pause (the step advances by itself in a moment)
      if (screen !== cur.screen) {
        hideAll(layers);
        if (dbgRef.current) {
          dbgRef.current.textContent = `шаг ${stepId}`;
        }
        if (cur.arriveScreen || advancedRef.current) return;
        if (cur.screen === 'generator') navigate.toGenerator();
        else if (cur.screen === 'plates') navigate.toPlates();
        else if (cur.screen === 'profile') navigate.toProfile();
        else if (cur.screen === 'upgrades') navigate.toUpgrades();
        else if (cur.screen === 'pass') navigate.toPass();
        return;
      }
      // slot tile step completes when the picker is rendered
      if (cur.id === SLOT_TILE && document.querySelector('.slot-picker-list') !== null) {
        advance(Math.min(cur.id + 1, FINISH));
        return;
      }
      const el = document.querySelector(cur.target) as HTMLElement | null;
      if (dbgRef.current) {
        dbgRef.current.textContent = `шаг ${stepId}`;
      }
      if (!el) {
        hideAll(layers);
        return;
      }
      // bring the target to the screen center ONCE per step — on tall pages
      // (profile menu etc.) it may start below the fold
      if (scrollDoneRef.current !== stepId) {
        scrollDoneRef.current = stepId;
        el.scrollIntoView({ block: 'center' });
      }
      // ready pause: the action is confirmed — dim everything, no highlight,
      // nothing is clickable until the coach advances
      if (advancedRef.current) {
        clearElevation();
        setRect(topP, 0, 0, window.innerWidth, window.innerHeight);
        hideAll([bottomP, leftP, rightP, ring1, ring2]);
        return;
      }
      elevate(el);
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      // dim everything except the click target
      setRect(topP, 0, 0, vw, Math.max(0, r.top));
      setRect(bottomP, 0, r.bottom, vw, Math.max(0, vh - r.bottom));
      setRect(leftP, 0, r.top, Math.max(0, r.left), r.height);
      setRect(rightP, r.right, r.top, Math.max(0, vw - r.right), r.height);
      // ring 1 on the click target
      setRect(ring1, r.left - 3, r.top - 3, r.width + 6, r.height + 6);
      // ring 2 on a container (e.g. the СКОРОСТЬ branch card on the upgrade step)
      const containerSel = cur.rings[1];
      const containerEl = containerSel ? document.querySelector(containerSel) : null;
      if (containerEl) {
        const r2 = containerEl.getBoundingClientRect();
        setRect(ring2, r2.left - 3, r2.top - 3, r2.width + 6, r2.height + 6);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepId, open, screen]);

  // Show «ОТЛИЧНО!» when the awaited game event is confirmed in the state
  useEffect(() => {
    if (!open || !actionStep || !actionStep.waitFor || ready || advancedRef.current) return;
    const wait = actionStep.waitFor;
    const base = baseline.current;
    const done =
      (wait === 'spin' && (state?.user.spins ?? 0) > base.spins) ||
      (wait === 'equip' && (state?.equipped.length ?? 0) > base.equipped) ||
      (wait === 'upgrade' && (state?.upgrades.length ?? 0) > base.upgrades);
    if (!done) return;
    advancedRef.current = true;
    setReady(true);
  }, [state?.user.spins, state?.equipped.length, state?.upgrades.length, open, actionStep, ready]);

  // Auto-continue after the ready pause (spin waits for the reel animation)
  useEffect(() => {
    if (!open || !actionStep || !ready) return;
    const wait = actionStep.waitFor;
    if (!wait) return;
    const delay = wait === 'spin' ? (state?.user.stats.cooldownMs || 10_000) + 300 : 700;
    const t = setTimeout(() => {
      advancedRef.current = false;
      advance(Math.min(stepId + 1, FINISH));
    }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, open, actionStep, stepId, state?.user.stats.cooldownMs]);

  // Navigation steps complete when the player arrives at the target screen
  // (no advancedRef guard — an early tap during the ready pause is honoured)
  useEffect(() => {
    if (!open || !actionStep || !actionStep.arriveScreen) return;
    if (screen === actionStep.arriveScreen) {
      advance(Math.min(stepId + 1, FINISH));
    }
  }, [screen, open, actionStep, stepId]);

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
  return (
    <div className="tutorial-bar">
      <div className="tutorial-bar-head">
        <span className="tutorial-bar-title">{clickDef.title}</span>
        {dots}
        <button className="tutorial-skip-step" onClick={skip}>
          Пропустить
        </button>
      </div>
      <p className="tutorial-bar-text">{ready && clickDef.readyText ? clickDef.readyText : clickDef.text}</p>
      {clickDef.cta && !ready && (
        <button className="btn btn-primary tutorial-cta" onClick={() => advance(Math.min(stepId + 1, FINISH))}>
          {clickDef.cta}
        </button>
      )}
      <div className="tutorial-dbg" ref={dbgRef} />
    </div>
  );
}

