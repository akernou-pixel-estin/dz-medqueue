import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';

/**
 * Temps réel par relecture régulière. Simple, et compatible avec l'hébergement gratuit.
 * - s'arrête quand l'onglet est caché, reprend tout de suite au retour ;
 * - garde la dernière donnée si le réseau coupe, et signale `stale` ;
 * - ignore une réponse partie avant une action de l'utilisateur.
 */
export function usePoll<T>(load: () => Promise<T>, everyMs: number, key: unknown) {
  const [state, setState] = useState<{ key: unknown; data?: T; error?: ApiError }>({ key });
  const loadRef = useRef(load);
  const version = useRef(0);
  useEffect(() => {
    loadRef.current = load;
  });

  const refresh = useCallback(async () => {
    const mine = ++version.current;
    try {
      const data = await loadRef.current();
      if (mine === version.current) setState({ key, data });
    } catch (e) {
      const error = e instanceof ApiError ? e : new ApiError(0, 'NETWORK', '');
      if (mine === version.current)
        setState((s) => ({ key, data: s.key === key ? s.data : undefined, error }));
    }
  }, [key]);

  /** Réponse d'une action : elle remplace tout de suite ce qui est affiché. */
  const replace = useCallback(
    (data: T) => {
      version.current++;
      setState({ key, data });
    },
    [key],
  );

  useEffect(() => {
    const counter = version;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const loop = async () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') await refresh();
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(loop, everyMs);
    };
    const wake = () => {
      if (document.visibilityState === 'visible') void loop();
    };
    void loop();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      counter.current++;
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [refresh, everyMs]);

  const current = state.key === key ? state : { key };
  return {
    data: current.data,
    error: current.error,
    stale: Boolean(current.data && current.error),
    refresh,
    replace,
  };
}
