import { useCallback, useEffect, useState } from 'react';
import type { SeasonAdminState } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { errorText } from './ui';

/** Season admin state (season, participants, prize pool, prizes) plus the
 *  reload-after-action helper shared by the season sections */
export function useSeasonAdmin() {
  const { setError } = useStore();
  const [admin, setAdmin] = useState<SeasonAdminState | null>(null);

  const reload = useCallback(async () => {
    try {
      setAdmin(await api.adminSeasonState());
    } catch (e) {
      setError(errorText(e, 'Ошибка загрузки'));
    }
  }, [setError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Run an action, then refresh; resolves to whether it succeeded */
  const act = useCallback(
    async (fn: () => Promise<unknown>): Promise<boolean> => {
      try {
        await fn();
        await reload();
        return true;
      } catch (e) {
        setError(errorText(e));
        return false;
      }
    },
    [reload, setError],
  );

  return { admin, reload, act };
}
