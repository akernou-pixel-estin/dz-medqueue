import { FirstAidIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { Position } from '../api/client';
import { span } from '../lib/time';
import { cx } from '.';

const NEAR_KM = 0.3;

/** La route qui reste : le point avance vers le cabinet. `far` : la distance au départ. */
export function Road(props: { position: Position; far?: number; night?: boolean }) {
  const { km } = props.position;
  const start = Math.max(props.far ?? 0, km, 5);
  const done = km <= NEAR_KM ? 100 : Math.min(96, (1 - km / start) * 100);
  return (
    <div className="flex items-center gap-2" aria-hidden>
      <div className="relative h-6 flex-1">
        <span
          className={cx(
            'absolute inset-x-0 top-1/2 -mt-px border-t-2 border-dashed',
            props.night ? 'border-on-night-2/50' : 'border-ink-2/50',
          )}
        />
        <span
          className="absolute start-0 top-1/2 -mt-0.5 h-1 rounded-full bg-mint transition-[width] duration-1000"
          style={{ width: `${done}%` }}
        />
        <span
          data-tone="mint"
          className="halo absolute top-1/2 -ms-2 -mt-2 size-4 rounded-full bg-mint transition-[inset-inline-start] duration-1000"
          style={{ insetInlineStart: `clamp(0.5rem, ${done}%, calc(100% - 0.5rem))` }}
        />
      </div>
      <span className="grid size-8 shrink-0 place-items-center rounded-control bg-mint text-on-mint">
        <FirstAidIcon size={20} weight="fill" />
      </span>
    </div>
  );
}

/** « À 12 min du cabinet », ou tout près. */
export function useAway(position: Position) {
  const { t, i18n } = useTranslation();
  const km = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(position.km);
  return {
    away:
      position.km <= NEAR_KM ? t('gps.close') : t('gps.away', { time: span(t, position.minutes) }),
    km: t('patient.km', { km }),
  };
}
