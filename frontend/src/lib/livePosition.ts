// La position du patient, seulement s'il l'a acceptée et le jour de son passage.
// Une page web ne peut pas suivre un téléphone verrouillé : la position part quand la page est ouverte.
import { useEffect } from 'react';
import { create } from 'zustand';
import { api, type PatientTicket } from '../api/client';
import { usePrefs } from './prefs';
import { dayOf } from './time';

export type LocateError = 'denied' | 'lost' | 'vague';
const EVERY_MS = 45_000;
const VAGUE_METERS = 3000; // un ordinateur sans GPS se trompe souvent de plusieurs kilomètres

/** `far` : la plus grande distance vue pour chaque ticket. Elle donne le début de la route. */
export const useLive = create<{ error: LocateError | null; far: Record<number, number> }>(() => ({
  error: null,
  far: {},
}));

export const canLocate = () => 'geolocation' in navigator;

export const locate = () =>
  new Promise<{ latitude: number; longitude: number }>((done, fail) =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        coords.accuracy > VAGUE_METERS
          ? fail('vague')
          : done({ latitude: coords.latitude, longitude: coords.longitude }),
      (e) => fail(e.code === e.PERMISSION_DENIED ? 'denied' : 'lost'),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 20_000 },
    ),
  );

/** Le ticket est pour aujourd'hui, et le patient n'est pas encore au cabinet. */
export const isExpected = (x: PatientTicket) =>
  x.state === 'EN_ATTENTE' && !x.arrived_at && x.day === dayOf(x.server_time);

export async function sendPosition(id: number, place: Awaited<ReturnType<typeof locate>>) {
  const ticket = await api.sharePosition(id, place);
  const km = ticket.position?.km ?? 0;
  useLive.setState((s) => ({ error: null, far: { ...s.far, [id]: Math.max(km, s.far[id] ?? 0) } }));
  return ticket;
}

/** Arrête tout de suite, puis efface la dernière distance du serveur. */
export async function stopSharing() {
  usePrefs.getState().set({ shares: null });
  useLive.setState({ error: null, far: {} });
  const mine = await api.myTickets();
  await Promise.all(mine.filter((x) => x.position).map((x) => api.hidePosition(x.id)));
}

export function useLivePosition(user: number | undefined, tickets: PatientTicket[] | undefined) {
  const shares = usePrefs((p) => p.shares);
  const on = user !== undefined && shares === user;
  const ids = (tickets ?? []).filter(isExpected).map((x) => x.id);
  const key = on ? ids.join() : '';
  useEffect(() => {
    if (!key || !canLocate()) return;
    let stopped = false;
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const place = await locate();
        for (const id of key.split(',').map(Number))
          // Un refus du serveur (déjà arrivé, réseau coupé) n'intéresse pas le patient.
          if (!stopped) await sendPosition(id, place).catch(() => {});
      } catch (e) {
        if (!stopped) useLive.setState({ error: e as LocateError });
      } finally {
        busy = false;
      }
    };
    const wake = () => void tick();
    wake();
    const timer = setInterval(wake, EVERY_MS);
    document.addEventListener('visibilitychange', wake);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [key]);
}
