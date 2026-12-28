import { create } from 'zustand';

/** Réglages d'affichage. Ils restent sur cet appareil : rien n'est envoyé au serveur. */
export interface Prefs {
  theme: 'auto' | 'light' | 'dark';
  size: 'normal' | 'large' | 'huge';
  simple: boolean;
  calm: boolean;
  sound: boolean;
  banner: boolean;
  /** Compte qui a accepté de partager sa position ici. Un autre compte devra accepter aussi. */
  shares: number | null;
  /** Compte à qui la question a déjà été posée : elle ne revient pas toute seule. */
  asked: number | null;
  /** Ticket dont la file est affichée en bas de l'écran. Fermée au départ : elle cache la page. */
  queue: number | null;
}
const KEY = 'medqueue.prefs';
const START: Prefs = {
  theme: 'auto',
  size: 'normal',
  simple: false,
  calm: false,
  sound: true,
  banner: false,
  shares: null,
  asked: null,
  queue: null,
};
const SIZES = { normal: 100, large: 112.5, huge: 125 };
const night = matchMedia('(prefers-color-scheme: dark)');

const read = (): Prefs => {
  try {
    return { ...START, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return START;
  }
};

function apply(p: Prefs) {
  const root = document.documentElement;
  const dark = p.theme === 'dark' || (p.theme === 'auto' && night.matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.toggleAttribute('data-simple', p.simple);
  root.toggleAttribute('data-calm', p.calm);
  const size = p.simple ? Math.max(112.5, SIZES[p.size]) : SIZES[p.size];
  root.style.setProperty('--reading-size', `${size}%`);
}

export const usePrefs = create<Prefs & { set: (change: Partial<Prefs>) => void }>((set, get) => ({
  ...read(),
  set: (change) => {
    set(change);
    const prefs = get(); // la fonction `set` ne s'écrit pas en JSON
    localStorage.setItem(KEY, JSON.stringify(prefs));
    apply(prefs);
  },
}));

apply(read());
night.addEventListener('change', () => apply(usePrefs.getState()));

export const isCalm = () =>
  usePrefs.getState().calm || matchMedia('(prefers-reduced-motion: reduce)').matches;
