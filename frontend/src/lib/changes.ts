import type { DayPatch } from '../api/client';

/**
 * Garde seulement ce que la personne a modifié. Le médecin et la secrétaire peuvent régler la même
 * journée en même temps : envoyer tout le formulaire effacerait le changement de l'autre.
 */
export function changesOnly(before: DayPatch, after: DayPatch): DayPatch {
  const out: DayPatch = Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof DayPatch]),
    ),
  );
  // L'heure et la durée de la pause vont ensemble.
  if ('pause_at' in out || 'pause_minutes' in out) {
    out.pause_at = after.pause_at;
    out.pause_minutes = after.pause_minutes;
  }
  return out;
}
