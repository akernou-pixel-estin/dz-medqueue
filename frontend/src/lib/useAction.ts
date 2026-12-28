import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../api/client';

/** Message lisible : traduit si le code est connu, sinon celui du serveur. */
export function useErrorText() {
  const { t, i18n } = useTranslation();
  return useCallback(
    (e: unknown) => {
      const error = e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', '');
      const key = `errors.${error.code}`;
      return i18n.exists(key) ? t(key) : error.message || t('errors.UNKNOWN');
    },
    [t, i18n],
  );
}

/**
 * Les actions passent l'une après l'autre. Un double clic sur le même bouton est ignoré,
 * mais un clic sur un autre bouton attend son tour au lieu d'être perdu.
 */
export function useAction() {
  const text = useErrorText();
  const waiting = useRef(new Set<string>());
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (name: string, work: () => Promise<unknown>) => {
      if (waiting.current.has(name)) return false;
      waiting.current.add(name);
      const before = last.current;
      let finish = () => {};
      last.current = new Promise<void>((done) => (finish = done));
      setError(null);
      try {
        await before;
        setBusy(name);
        await work();
        return true;
      } catch (e) {
        setError(text(e));
        return false;
      } finally {
        waiting.current.delete(name);
        setBusy(null);
        finish();
      }
    },
    [text],
  );
  return { run, busy, error, clear: () => setError(null) };
}
