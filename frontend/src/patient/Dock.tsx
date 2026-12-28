// Votre place, en bas de l'écran quand vous la demandez : qui passe avant, vous, qui passe après.
import { CaretRightIcon, XIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { PatientTicket } from '../api/client';
import { roughClock } from '../lib/time';
import { cx } from '../ui';

const MOST_BEFORE = 6;
const MOST_AFTER = 3;

/** Des personnes qui attendent, un point chacune. Une lumière avance de l'une à l'autre. */
function Dots({ count, most, after }: { count: number; most: number; after?: boolean }) {
  const shown = Math.min(count, most);
  return (
    <>
      {Array.from({ length: shown }, (_, i) => (
        <span
          key={i}
          // La file avance vers le médecin : la lumière part de vous et remonte.
          style={{ animationDelay: `${(after ? i + 1 : shown - i) * 0.22}s` }}
          className={cx(
            'turn relative size-3 shrink-0 rounded-full',
            after ? 'bg-on-night-2/45' : 'bg-white',
          )}
        />
      ))}
      {count > shown && (
        <span className="ltr tabular relative shrink-0 rounded-full bg-night px-1 text-sm font-medium">
          +{count - shown}
        </span>
      )}
    </>
  );
}

/** La file vue de haut : le médecin au début, vous en jaune, les autres autour. */
function Track({ ticket }: { ticket: PatientTicket }) {
  const ahead = ticket.people_ahead ?? 0;
  const inside = ticket.current_number;
  const before = Math.max(0, ahead - (inside === null ? 0 : 1));
  return (
    <div className="relative mt-1.5 flex h-9 items-center justify-between gap-1.5" aria-hidden>
      <span className="absolute inset-x-2 top-1/2 h-0.5 -translate-y-1/2 bg-on-night-2/35" />
      <span
        data-tone="leaf"
        className={cx(
          'tabular relative grid h-8 min-w-8 shrink-0 place-items-center rounded-full px-1.5 font-medium',
          inside === null
            ? 'border-2 border-dashed border-on-night-2 bg-night'
            : 'halo bg-tone text-on-tone',
        )}
      >
        {inside}
      </span>
      <Dots count={before} most={MOST_BEFORE} />
      <span
        data-tone="mint"
        className="halo tabular relative grid h-9 min-w-9 shrink-0 place-items-center rounded-full bg-tone px-1.5 text-lg font-medium text-on-tone"
      >
        {ticket.number}
      </span>
      <Dots count={ticket.people_behind ?? 0} most={MOST_AFTER} after />
      <span className="relative h-2 w-2 shrink-0" />
    </div>
  );
}

export function QueueDock(props: {
  ticket: PatientTicket;
  linked: boolean;
  /** Absent pour un appel : il doit rester visible. */
  onClose?: () => void;
}) {
  const { t } = useTranslation();
  const { ticket, linked, onClose } = props;
  const { state, people_ahead: ahead, people_behind: behind } = ticket;
  const waiting = state === 'EN_ATTENTE';
  const body = waiting ? (
    <>
      <div className="flex items-end justify-between gap-4">
        <p aria-live="polite" className="flex items-baseline gap-2.5">
          {ahead ? (
            <>
              {/* La clé rejoue l'entrée du chiffre quand la file avance. */}
              <span key={ahead} className="tick tabular text-3xl font-medium text-mint">
                {ahead}
              </span>{' '}
              <span className="text-lg font-medium">{t('dock.ahead', { count: ahead })}</span>
            </>
          ) : (
            <span className="text-xl font-medium text-mint">{t('dock.first')}</span>
          )}
        </p>
        {linked && ticket.estimated_at && (
          <p className="shrink-0 text-end text-sm text-on-night-2">
            {t('patient.passAt')}
            <time className="block text-xl leading-tight font-medium text-on-night">
              {roughClock(ticket.estimated_at)}
            </time>
          </p>
        )}
      </div>
      <Track ticket={ticket} />
      <p className="extra mt-1 flex justify-between gap-3 text-sm text-on-night-2">
        <span>
          {ticket.current_number === null
            ? t('dock.nobodyIn')
            : t('dock.inside', { number: ticket.current_number })}
        </span>
        <span>{t('dock.behind', { count: behind ?? 0 })}</span>
      </p>
    </>
  ) : (
    <p className="flex min-h-11 items-center gap-3 text-xl font-medium" aria-live="assertive">
      <span
        data-tone={state === 'APPELE' ? 'mint' : 'leaf'}
        className="halo tabular grid h-9 min-w-9 place-items-center rounded-full bg-tone px-1.5 text-lg text-on-tone"
      >
        {ticket.number}
      </span>
      {t(state === 'APPELE' ? 'patient.calledTitle' : 'patient.inTitle')}
    </p>
  );
  const look = cx('block w-full ps-5 pt-3 pb-2.5', onClose ? 'pe-13' : 'pe-5');
  return (
    <section
      aria-label={t('dock.title')}
      className="glass-night relative mx-auto w-full max-w-sm rounded-[26px] text-on-night"
    >
      {linked ? (
        <Link to={`/tickets/${ticket.id}`} className={cx(look, 'relative')}>
          {body}
          <span className="sr-only">{t('dock.open')}</span>
          {!onClose && (
            <CaretRightIcon
              size={16}
              className="absolute end-2 top-4 rtl:-scale-x-100"
              aria-hidden
            />
          )}
        </Link>
      ) : (
        <div className={look}>{body}</div>
      )}
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={t('dock.hide')}
          className="absolute end-1.5 top-1.5 grid size-11 place-items-center rounded-full hover:bg-white/15"
        >
          <XIcon size={22} aria-hidden />
        </button>
      )}
    </section>
  );
}
