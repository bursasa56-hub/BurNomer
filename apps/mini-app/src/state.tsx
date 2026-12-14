import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, authenticate, setApiMode, type ApiMode } from './api';
import type { GameState } from '@burnomer/shared';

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
      // Device clock skew protection: align client countdowns to server time
      if (s) setClockOffset(s.serverNow - fetchedAt);
      // Onboarding: every player who logs in before completing it
      if (s && !s.user.tutorialDone && Date.now() - tutorialDismissedAt > 3000) setTutorialOpen(true);
      void refreshSeasonFlag();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
    }
  };

  const setMode = async (next: ApiMode) => {
    if (next === mode) return;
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
            prev ? { ...prev, user: { ...prev.user, tutorialStep: step, tutorialDone: step >= 10 } } : prev,
          );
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
