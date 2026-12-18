import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, authenticate, getApiMode, setApiMode, type ApiMode } from './api';
import type { GameState, SeasonGameState } from '@burnomer/shared';

interface Store {
  state: GameState | null;
  /** When state was fetched — used for live per-second income ticking */
  stateAt: number;
  /** serverNow − client clock at fetch time; add to Date.now() before
   *  comparing against server timestamps (device clock skew protection) */
  clockOffset: number;
  error: string | null;
  /** First-launch onboarding */
  tutorialOpen: boolean;
  openTutorial(): void;
  closeTutorial(): void;
  /** Optimistic local tutorial progress update (server is persisted separately) */
  markTutorialStep(step: number): void;
  /** «What is the raffle» intro — replays once per new raffle season */
  seasonIntroOpen: boolean;
  closeSeasonIntro(): void;
  /** The captcha was solved — clears the gate optimistically (server already knows) */
  markCaptchaSolved(): void;
  /** Ids of plates sold anywhere in the app (generator cards react to it) */
  soldPlateIds: ReadonlySet<number>;
  markPlatesSold(ids: number[]): void;
  /** Ids of plates whose spin animation is still running — hidden in the
   *  inventory until the reel finishes */
  pendingPlateIds: ReadonlySet<number>;
  addPendingPlates(ids: number[]): void;
  clearPendingPlates(): void;
  setError(msg: string | null): void;
  refresh(): Promise<void>;
  retry(): Promise<void>;
  /** Which game the API routes to: main or season */
  mode: ApiMode;
  /** True while the server reports an active season (drives the switcher) */
  seasonActive: boolean;
  /** True while a mode switch is refetching state (hides stale tab content) */
  switching: boolean;
  setMode(mode: ApiMode): void;
}

const StoreContext = createContext<Store | null>(null);

/** When the player last dismissed the tutorial this session — a reset (server
 *  flag cleared) re-shows it after this cooldown */
let tutorialDismissedAt = 0;

/** The raffle intro was closed in this session — it never reopens, whatever a
 *  racing state fetch says while the "seen" flag is still travelling to the server */
let seasonIntroDismissed = false;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GameState | null>(null);
  const [stateAt, setStateAt] = useState(Date.now());
  const [clockOffset, setClockOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [soldPlateIds, setSoldPlateIds] = useState<ReadonlySet<number>>(new Set());
  const [pendingPlateIds, setPendingPlateIds] = useState<ReadonlySet<number>>(new Set());
  const [mode, setModeState] = useState<ApiMode>('main');
  const [seasonActive, setSeasonActive] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [seasonIntroOpen, setSeasonIntroOpen] = useState(false);

  const setPlateIds = (
    setter: React.Dispatch<React.SetStateAction<ReadonlySet<number>>>,
    ids: number[],
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of ids) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const markPlatesSold = (ids: number[]) => setPlateIds(setSoldPlateIds, ids);
  const addPendingPlates = (ids: number[]) => setPlateIds(setPendingPlateIds, ids);
  const clearPendingPlates = () => setPendingPlateIds(new Set());

  const refreshSeasonFlag = async () => {
    try {
      const info = await api.seasonPublic();
      setSeasonActive(info.season?.status === 'active');
    } catch {
      setSeasonActive(false);
    }
  };

  const refresh = async () => {
    try {
      const fetchedAt = Date.now();
      const s = await api.state();
      setState(s);
      setStateAt(Date.now());
      if (s?.questToast) setError(s.questToast);
      // Device clock skew protection: align client countdowns to server time
      if (s) setClockOffset(s.serverNow - fetchedAt);
      // Mode at the moment this fetch RESOLVED — read from the api module:
      // the React `mode` state inside this closure may still be the old one
      const fetchedMode = getApiMode();
      // Onboarding: every player who logs in before completing it — in the
      // main mode only, the raffle has its own one-time intro instead
      if (s && fetchedMode !== 'season' && !s.user.tutorialDone && Date.now() - tutorialDismissedAt > 3000) {
        setTutorialOpen(true);
      }
      const seasonId = (s as SeasonGameState | null)?.season?.id ?? null;
      // The intro replays once per NEW raffle: shown while the active season
      // id differs from the one whose intro was last dismissed
      if (s && fetchedMode === 'season' && seasonId && s.user.seasonIntroSeason !== seasonId && !seasonIntroDismissed) {
        setSeasonIntroOpen(true);
      }
      void refreshSeasonFlag();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
    }
  };

  const setMode = async (next: ApiMode) => {
    if (next === mode) return;
    // The onboarding teaches the main game; it must not keep running inside the raffle
    if (next === 'season') setTutorialOpen(false);
    setModeState(next);
    setApiMode(next);
    setSoldPlateIds(new Set());
    setPendingPlateIds(new Set());
    setSwitching(true);
    try {
      await refresh();
    } finally {
      setSwitching(false);
    }
  };

  const retry = async () => {
    setError(null);
    try {
      await authenticate();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось подключиться');
    }
  };

  useEffect(() => {
    void retry();
    void refreshSeasonFlag();
  }, []);

  return (
    <StoreContext.Provider
      value={{
        state,
        stateAt,
        clockOffset,
        error,
        tutorialOpen,
        openTutorial: () => {
          // обучение — только для основного режима: в розыгрыше его нет
          // (только подсказка SeasonIntro), повторный проход тоже запрещён
          if (getApiMode() === 'season') return;
          // explicit replay from the profile menu: reset the step (server
          // + local) so the whole tutorial goes from the beginning
          void api
            .tutorialReplay()
            .catch(() => {})
            .finally(() => {
              setState((prev) =>
                prev ? { ...prev, user: { ...prev.user, tutorialStep: 0, tutorialDone: false } } : prev,
              );
              setTutorialOpen(true);
            });
        },
        closeTutorial: () => {
          tutorialDismissedAt = Date.now();
          void api.tutorialDone().catch(() => {});
          setTutorialOpen(false);
        },
        markTutorialStep: (step: number) => {
          setState((prev) =>
            prev ? { ...prev, user: { ...prev.user, tutorialStep: step, tutorialDone: step >= 18 } } : prev,
          );
        },
        seasonIntroOpen,
        closeSeasonIntro: () => {
          seasonIntroDismissed = true;
          setSeasonIntroOpen(false);
          const seasonId = (state as SeasonGameState | null)?.season?.id ?? 0;
          setState((prev) =>
            prev ? { ...prev, user: { ...prev.user, seasonIntroSeen: true, seasonIntroSeason: seasonId } } : prev,
          );
          void api.seasonIntroSeen(seasonId).catch(() => {});
        },
        markCaptchaSolved: () => {
          setState((prev) => (prev ? { ...prev, captcha: { required: false } } : prev));
        },
        soldPlateIds,
        markPlatesSold,
        pendingPlateIds,
        addPendingPlates,
        clearPendingPlates,
        setError,
        refresh,
        retry,
        mode,
        seasonActive,
        switching,
        setMode,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore outside provider');
  return store;
}
