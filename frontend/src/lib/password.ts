// La force d'un mot de passe, calculée sur l'appareil. Le serveur vérifie les mêmes règles.
import { plain } from './text';

export const PASSWORD_RULES = [
  { code: 'length', sign: '10', ok: (p: string) => p.length >= 10 },
  { code: 'upper', sign: 'A', ok: (p: string) => /\p{Lu}/u.test(p) },
  { code: 'lower', sign: 'a', ok: (p: string) => /\p{Ll}/u.test(p) },
  { code: 'digit', sign: '7', ok: (p: string) => /\d/.test(p) },
  { code: 'symbol', sign: '#', ok: (p: string) => /[^\p{L}\p{N}\s]/u.test(p) },
] as const;

export const followsRules = (p: string) => PASSWORD_RULES.every((r) => r.ok(p));

const COMMON =
  /pass(word)?|mot ?de ?passe|azerty|qwerty|admin|bonjour|welcome|algerie|algeria|bejaia|alger|iloveyou|medqueue/g;
const ROWS = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'azertyuiop', 'qwertyuiop'];

/** Enlève ce qu'on devine : répétitions et suites. « aaa » et « 123 » valent un seul signe. */
function unpredictable(text: string) {
  let kept = '';
  for (const c of text) {
    const pair = kept.slice(-1) + c;
    const known = ROWS.some((r) => r.includes(pair) || [...r].reverse().join('').includes(pair));
    if (pair.length < 2 || (c !== kept.slice(-1) && !known)) kept += c;
  }
  return kept;
}

/** 0 : vide. 1 : facile à deviner. 2 : moyen. 3 : solide. 4 : très solide. */
export function passwordStrength(password: string, personal: string[] = []) {
  if (!password) return { level: 0, guessable: false };
  const low = plain(password);
  let rest = low.replace(COMMON, '');
  for (const word of personal.flatMap((p) => plain(p).split(/[\s@.]+/)))
    if (word.length >= 3) rest = rest.replaceAll(word, '');
  const useful = unpredictable(rest);
  const kinds = PASSWORD_RULES.slice(1).filter((r) => r.ok(password)).length;
  const bits = useful.length * [0, 4, 4.7, 5.4, 6][kinds]!;
  const level = bits < 36 ? 1 : bits < 54 ? 2 : bits < 78 ? 3 : 4;
  return {
    level: followsRules(password) ? level : 1,
    guessable: low.length - useful.length >= 4,
  };
}
