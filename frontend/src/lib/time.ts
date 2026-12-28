import i18n, { type TFunction } from 'i18next';

const ZONE = 'Africa/Algiers';
// Chiffres 0-9 dans les deux langues, comme sur les documents en Algérie.
const locale = () =>
  ({ ar: 'ar-DZ-u-nu-latn', en: 'en-GB' })[i18n.language as 'ar' | 'en'] ?? 'fr-DZ';

const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale(), { timeZone: ZONE, ...options }).format(new Date(iso));

export const clock = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

/** Heure pour un patient, arrondie à 5 minutes : pas de fausse précision. */
export const roughClock = (iso: string) => {
  const step = 5 * 60_000;
  return clock(new Date(Math.round(new Date(iso).getTime() / step) * step).toISOString());
};

export const longDate = (iso: string) =>
  format(iso, { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = (iso: string) => format(iso, { day: 'numeric', month: 'short' });

export const minutesBetween = (from: string | number, to: string | number) =>
  Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000);

/** « 08:30 » saisi à Alger aujourd'hui, en date complète. L'Algérie est toujours à UTC+1. */
export const todayAt = (time: string) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date());
  return `${day}T${time}:00+01:00`;
};

export const fullDate = (iso: string) =>
  format(iso, { day: 'numeric', month: 'short', year: 'numeric' });
/** Nom du jour. 0 : lundi, comme dans l'API. */
export const weekday = (index: number, length: 'short' | 'long' = 'short') =>
  new Intl.DateTimeFormat(locale(), { weekday: length, timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, 1 + index)),
  );

/** « 35 min », puis « 1 h 05 » : personne ne compte 645 minutes. */
export const span = (t: TFunction, minutes: number) =>
  minutes < 60
    ? t('common.min', { count: minutes })
    : t('activity.hours', {
        h: Math.floor(minutes / 60),
        m: String(minutes % 60).padStart(2, '0'),
      });

// --- Des jours, sans heure : « 2026-12-24 », comme dans l'API.

/** Le jour d'Alger où tombe ce moment. */
export const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date(iso));
export const today = () => dayOf(new Date().toISOString());
/** Midi à Alger : un jour ne glisse jamais sur la veille à l'affichage. */
export const noon = (day: string) => `${day}T12:00:00+01:00`;
export const weekdayOf = (day: string, length: 'short' | 'long') =>
  format(noon(day), { weekday: length });
/** Vendredi ou samedi. */
export const isWeekend = (day: string) => [5, 6].includes(new Date(day).getUTCDay());
export const dayNumber = (day: string) => String(Number(day.slice(8)));

/** « aujourd'hui », « demain », ou « jeudi 24 décembre ». */
export const dayWord = (t: TFunction, day: string) => {
  if (day === today()) return t('agenda.today');
  if (day === dayOf(new Date(Date.now() + 86_400_000).toISOString())) return t('agenda.tomorrow');
  return longDate(noon(day));
};
/** Une heure, avec son jour s'il ne s'agit pas d'aujourd'hui. */
export const whenWord = (t: TFunction, iso: string) =>
  dayOf(iso) === today() ? clock(iso) : `${dayWord(t, dayOf(iso))}${t('common.sep')}${clock(iso)}`;
