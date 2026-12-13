import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, authenticate } from './api';
import type { GameState } from '@burnomer/shared';

interface Store {
  state: GameState | null;
  /** When state was fetched — used for live per-second income ticking */
  stateAt: number;
  error: string | null;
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
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GameState | null>(null);
  const [stateAt, setStateAt] = useState(Date.now());
  const [error, setError] = useState<string | null>(null);
  const [soldPlateIds, setSoldPlateIds] = useState<ReadonlySet<number>>(new Set());
  const [pendingPlateIds, setPendingPlateIds] = useState<ReadonlySet<number>>(new Set());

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

  const refresh = async () => {
    try {
      setState(await api.state());
      setStateAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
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
  }, []);

  return (
    <StoreContext.Provider
      value={{
        state,
        stateAt,
        error,
        soldPlateIds,
        markPlatesSold,
        pendingPlateIds,
        addPendingPlates,
        clearPendingPlates,
        setError,
        refresh,
        retry,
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
