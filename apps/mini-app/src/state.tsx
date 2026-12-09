import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, authenticate } from './api';
import type { GameState } from '@burnomer/shared';

interface Store {
  state: GameState | null;
  error: string | null;
  setError(msg: string | null): void;
  refresh(): Promise<void>;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      setState(await api.state());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
    }
  };

  useEffect(() => {
    authenticate()
      .then(refresh)
      .catch(() => setError('Не удалось авторизоваться'));
  }, []);

  return (
    <StoreContext.Provider value={{ state, error, setError, refresh }}>{children}</StoreContext.Provider>
  );
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore outside provider');
  return store;
}
