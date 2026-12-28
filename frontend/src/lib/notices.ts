import type { TFunction } from 'i18next';
import type { Notice } from '../api/client';
import type { Tone } from '../ui/tones';
import { clock, dayOf, longDate, noon, roughClock } from './time';

/** Couleur d'un message : ce qu'il demande ou ce qu'il change. */
const TONES: Partial<Record<Notice['kind'], Tone>> = {
  APPELE: 'mint',
  ECHANGE_DEMANDE: 'mint',
  URGENCE_DEMANDE: 'mint',
  MEDECIN_EN_RETARD: 'mint',
  URGENCE_VALIDEE: 'leaf',
  URGENCE_AVANCE: 'leaf',
  ECHANGE_OBTENU: 'leaf',
  URGENCE_REFUSEE: 'alert',
  ABSENT: 'alert',
  JOURNEE_ROUVERTE: 'leaf',
  CABINET_URGENCE: 'alert',
  CABINET_REFUS: 'alert',
  CABINET_ACCORD: 'leaf',
  CABINET_ECHANGE: 'leaf',
  CABINET_EN_ROUTE: 'sky',
  CABINET_ANNULE: 'mute',
  CABINET_RETARD: 'mint',
  CABINET_SIGNAL: 'mint',
  CABINET_MESSAGE: 'brand',
  CABINET_JOURNEE: 'brand',
  LIEN_DEMANDE: 'mint',
  LIEN_ACCEPTE: 'leaf',
  LIEN_REFUSE: 'alert',
  OUVERTURE_DEMANDE: 'mint',
  OUVERTURE_ACCEPTEE: 'leaf',
  OUVERTURE_REFUSEE: 'alert',
};
export const noticeTone = (kind: Notice['kind']): Tone => TONES[kind] ?? 'mute';

// Un patient reçoit une heure arrondie, le cabinet l'heure exacte.
const hour = (kind: string, value: string) =>
  kind.startsWith('CABINET') ? clock(value) : roughClock(value);
/** L'heure, avec son jour quand ce n'est pas celui du message. */
const time = ({ kind, created_at }: Notice, value: unknown) => {
  if (typeof value !== 'string') return '';
  const day = dayOf(value) === dayOf(created_at) ? '' : `${longDate(value)}, `;
  return day + hour(kind, value);
};

/** Le nom de la phrase : deux messages ont deux formes selon ce qui s'est passé. */
function keyOf({ kind, payload, created_at }: Notice): string {
  // Une place libérée un autre jour : la secrétaire doit savoir lequel.
  const { at } = payload;
  if (kind === 'CABINET_ANNULE' && typeof at === 'string' && dayOf(at) !== dayOf(created_at))
    return 'CABINET_ANNULE_JOUR';
  if (kind === 'CABINET_RETARD' && !payload.new) return 'CABINET_RETARD_FINI';
  if (kind === 'CABINET_SIGNAL') return `CABINET_SIGNAL_${String(payload.signal)}`;
  return kind;
}
const values = (n: Notice) => ({
  ...n.payload,
  old: time(n, n.payload.old),
  new: time(n, n.payload.new),
  at: time(n, n.payload.at),
  date: longDate(typeof n.payload.day === 'string' ? noon(n.payload.day) : n.created_at),
});

/** Deux à cinq mots : de quoi parle ce message. */
export const noticeTitle = (t: TFunction, n: Notice): string =>
  t(`noticeTitle.${keyOf(n)}`, values(n));

/** Des mots écrits par quelqu'un, dans sa langue : ils gardent leur sens de lecture. */
export const noticeDir = (n: Notice) => (n.kind === 'CABINET_MESSAGE' ? 'auto' : undefined);

/** Sous le titre. Un message écrit par quelqu'un garde ses mots, son nom est déjà au-dessus. */
export const noticeBody = (t: TFunction, n: Notice): string =>
  n.kind === 'CABINET_MESSAGE' ? String(n.payload.text) : t(`notice.${keyOf(n)}`, values(n));

/** L'heure d'avant et la nouvelle, quand le message en parle. */
export function noticeTimes(n: Notice) {
  const { kind, payload } = n;
  // Une demande ou une possibilité n'a encore rien changé.
  if (typeof payload.new !== 'string' || /_(DEMANDE|POSSIBLE)$/.test(kind)) return null;
  return { old: time(n, payload.old), now: time(n, payload.new) };
}
