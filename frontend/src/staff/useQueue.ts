import { create } from 'zustand';
import { useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError, type Queue } from '../api/client';
import { useAction } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';

/** Journée affichée, partagée entre les pages du cabinet. */
interface ChosenDay {
  dayId: number | null;
  /** Ticket à ouvrir en arrivant sur la file, après la lecture d'un QR code. */
  ticketId: number | null;
  /** La journée affichée a été clôturée, ici ou sur un autre poste. */
  lost: boolean;
  choose: (id: number | null, ticketId?: number | null, lost?: boolean) => void;
}
export const useChosenDay = create<ChosenDay>((set) => ({
  dayId: null,
  ticketId: null,
  lost: false,
  choose: (dayId, ticketId = null, lost = false) => set({ dayId, ticketId, lost }),
}));

/**
 * Ouvre un patient depuis une notification : dans la file de SON médecin si la journée est
 * ouverte, sinon dans son dossier. Une fiche ne s'ouvre jamais dans la file d'un autre.
 */
export function useOpenTicket() {
  const navigate = useNavigate();
  return useCallback(
    async (id: number) => {
      try {
        const [{ ticket }, days] = await Promise.all([api.staff.ticket(id), api.staff.days()]);
        if (!days.some((d) => d.id === ticket.day_id))
          return void navigate(ticket.patient_id ? `/patients/${ticket.patient_id}` : '/patients');
        useChosenDay.getState().choose(ticket.day_id, id);
      } catch {
        // Plus d'accès à ce ticket : la file du jour reste le bon endroit.
      }
      void navigate('/');
    },
    [navigate],
  );
}

/** Une autre personne se connecte dans cet onglet : elle ne reprend pas la journée d'avant. */
export const useForgetDay = () => useEffect(() => () => useChosenDay.getState().choose(null), []);

export function useDays() {
  const days = usePoll(api.staff.days, 20_000, 'days');
  const { dayId, choose, lost } = useChosenDay();
  const current = days.data?.find((d) => d.id === dayId) ?? days.data?.[0] ?? null;
  const loaded = Boolean(days.data);
  const currentId = current?.id ?? null;
  useEffect(() => {
    // On retient la journée affichée : une autre qui s'ouvre ne prend jamais sa place.
    if (loaded && currentId !== dayId) choose(currentId, null, dayId !== null);
  }, [loaded, currentId, dayId, choose]);
  return { ...days, current, choose, lost };
}

/** La file d'une journée, relue toutes les 4 secondes, et ses actions. */
export function useQueue(dayId: number) {
  const load = useCallback(() => api.staff.queue(dayId), [dayId]);
  const poll = usePoll(load, 4000, dayId);
  const action = useAction();
  const { refresh, replace } = poll;
  const { run } = action;

  /** Chaque action renvoie la file recalculée : elle s'affiche sans attendre. */
  const act = useCallback(
    (name: string, work: () => Promise<Queue>) =>
      run(name, async () => {
        try {
          const queue = await work();
          // Un ticket scanné peut venir d'une autre journée : sa file ne remplace pas celle-ci.
          if (queue.day.id === dayId) replace(queue);
        } catch (e) {
          // Un autre poste a agi entre-temps : on montre tout de suite l'état réel.
          if (e instanceof ApiError && e.status === 409) void refresh();
          throw e;
        }
      }),
    [run, replace, refresh, dayId],
  );
  return { ...poll, ...action, loadError: poll.error, actionError: action.error, act };
}
export type QueueApi = ReturnType<typeof useQueue>;
