import { useEffect, useRef } from 'react';
import { isCalm } from '../lib/prefs';

const LENGTH_MS = 800;

/**
 * Un chiffre qui monte jusqu'à sa valeur, puis glisse vers la suivante quand elle change.
 * Le texte écrit par React est toujours le vrai : l'animation ne fait que passer devant.
 */
export function Count({ value, write }: { value: number; write?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const say = useRef(write ?? String);
  useEffect(() => void (say.current = write ?? String));
  useEffect(() => {
    const from = shown.current;
    shown.current = value;
    if (from === value || isCalm()) return;
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const part = Math.min(1, (now - start) / LENGTH_MS);
      const eased = 1 - (1 - part) ** 3;
      if (ref.current)
        ref.current.textContent = say.current(Math.round(from + (value - from) * eased));
      if (part < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  const text = (write ?? String)(value);
  return (
    <>
      <span ref={ref} aria-hidden>
        {text}
      </span>
      <span className="sr-only">{text}</span>
    </>
  );
}
