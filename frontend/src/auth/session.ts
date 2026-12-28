import { create } from 'zustand';
import { api, setOnExpired, token, type Session, type User } from '../api/client';

interface SessionState {
  user: User | null;
  status: 'loading' | 'ready' | 'unreachable';
  expired: boolean;
  /** La dernière personne connectée ici travaille au cabinet : on lui rouvre sa porte. */
  atWork: boolean;
  restore: () => Promise<void>;
  open: (session: Session) => void;
  setUser: (user: User) => void;
  asPatient: () => void;
  close: () => void;
}

const DOOR = 'medqueue.door';
const remember = (user: User) => {
  const atWork = user.role !== 'PATIENT';
  localStorage.setItem(DOOR, atWork ? 'cabinet' : 'patient');
  return atWork;
};

export const useSession = create<SessionState>((set) => ({
  user: null,
  status: 'loading',
  expired: false,
  atWork: localStorage.getItem(DOOR) === 'cabinet',
  restore: async () => {
    if (!token.get()) return set({ status: 'ready' });
    set({ status: 'loading' });
    try {
      set({ user: await api.me(), status: 'ready' });
    } catch {
      // Jeton refusé : retour à la connexion. Serveur injoignable : on propose de réessayer.
      set({ status: token.get() ? 'unreachable' : 'ready' });
    }
  },
  open: (session) => {
    token.set(session.access_token);
    set({
      user: session.user,
      status: 'ready',
      expired: false,
      atWork: remember(session.user),
    });
  },
  setUser: (user) => set({ user }),
  asPatient: () => {
    localStorage.setItem(DOOR, 'patient');
    set({ atWork: false });
  },
  close: () => {
    token.clear();
    set({ user: null, expired: false });
  },
}));

setOnExpired(() => {
  token.clear();
  useSession.setState({ user: null, status: 'ready', expired: true });
});
