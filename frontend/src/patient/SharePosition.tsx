// Demander la position : pourquoi, qui la voit, et ce que cela donne. Rien ne part sans un oui.
import {
  HouseLineIcon,
  NavigationArrowIcon,
  ShieldCheckIcon,
  UserIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PatientTicket } from '../api/client';
import { useSession } from '../auth/session';
import { canLocate, locate, sendPosition, useLive, type LocateError } from '../lib/livePosition';
import { usePrefs } from '../lib/prefs';
import { minutesBetween, clock } from '../lib/time';
import { useErrorText } from '../lib/useAction';
import { Button, cx, Dialog, Message } from '../ui';
import { Road, useAway } from '../ui/Road';

type Phase = 'ask' | 'busy' | 'found' | 'failed';
const ROUTE = 'M52 116C104 120 96 70 150 74S214 116 268 44';

/** Le plan : le téléphone cherche, puis la route se trace jusqu'au cabinet. */
function MapArt({ phase }: { phase: Phase }) {
  return (
    <svg
      viewBox="0 0 320 160"
      className="extra mb-4 block w-full rounded-control bg-night rtl:-scale-x-100"
      data-phase={phase}
      aria-hidden
    >
      <g stroke="var(--night-2)" strokeWidth="12" fill="none">
        <path d="M-10 40C70 52 120 20 330 34M-10 140C90 128 180 150 330 124M96 -10C84 60 120 110 104 170M222 -10C236 60 196 100 214 170" />
      </g>
      <path
        d={ROUTE}
        stroke="var(--on-night-2)"
        strokeWidth="3"
        strokeDasharray="1 9"
        strokeLinecap="round"
        fill="none"
        opacity="0.6"
      />
      {phase === 'found' && (
        <path
          d={ROUTE}
          pathLength={1}
          className="trace"
          stroke="var(--mint)"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
        />
      )}
      {phase === 'busy' &&
        [0, 0.7, 1.4].map((delay) => (
          <circle
            key={delay}
            cx="52"
            cy="116"
            r="44"
            fill="none"
            stroke="var(--mint)"
            strokeWidth="3"
            className="ring-out"
            style={{ animationDelay: `${delay}s` }}
          />
        ))}
      <circle
        cx="52"
        cy="116"
        r="10"
        fill={phase === 'failed' ? 'var(--on-night-2)' : 'var(--mint)'}
        stroke="#fff"
        strokeWidth="4"
      />
      <g className={phase === 'found' ? 'land' : undefined}>
        <path
          d="M268 48c-13 -15 -18 -21 -18 -29a18 18 0 0 1 36 0c0 8 -5 14 -18 29Z"
          fill="#fff"
          opacity={phase === 'found' ? 1 : 0.55}
        />
        <path d="M268 11v16M260 19h16" stroke="#0c6a68" strokeWidth="5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

const PROMISES = [
  ['gps.why', NavigationArrowIcon],
  ['gps.who', UserIcon],
  ['gps.erased', ShieldCheckIcon],
] as const;

/** La demande, puis la recherche, puis le résultat, dans la même fenêtre. */
export function AskPosition(props: {
  ticket: PatientTicket;
  onClose: () => void;
  onTicket: (ticket: PatientTicket) => void;
}) {
  const { t } = useTranslation();
  const text = useErrorText();
  const user = useSession((s) => s.user!.id);
  const set = usePrefs((p) => p.set);
  const [phase, setPhase] = useState<Phase>('ask');
  const [problem, setProblem] = useState('');
  const { ticket } = props;

  const accept = async () => {
    setPhase('busy');
    try {
      const place = await locate();
      props.onTicket(await sendPosition(ticket.id, place));
      set({ shares: user });
      setPhase('found');
    } catch (e) {
      setProblem(typeof e === 'string' ? t(`gps.${e as LocateError}`) : text(e));
      setPhase('failed');
    }
  };
  const title = { ask: 'gps.title', busy: 'gps.busy', found: 'gps.found', failed: 'gps.failed' };
  return (
    <Dialog title={t(title[phase])} onClose={props.onClose}>
      <MapArt phase={phase} />
      <div aria-live="polite">
        {phase === 'found' && ticket.position ? (
          <Found ticket={ticket} />
        ) : phase === 'failed' ? (
          <Message tone="error">{problem}</Message>
        ) : phase === 'busy' ? (
          <p>{t('gps.busyHelp')}</p>
        ) : (
          <ul className="space-y-3">
            {PROMISES.map(([words, Shape]) => (
              <li key={words} className="flex gap-3">
                <Shape size={24} className="shrink-0 text-brand-ink" aria-hidden />
                {t(words)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-5 flex flex-col gap-2">
        {phase === 'found' ? (
          <Button size="large" onClick={props.onClose}>
            {t('gps.back')}
          </Button>
        ) : (
          <>
            <Button size="large" busy={phase === 'busy'} onClick={() => void accept()}>
              {t(phase === 'failed' ? 'common.retry' : 'gps.share')}
            </Button>
            <Button look="quiet" onClick={props.onClose}>
              {t('gps.later')}
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}

function Found({ ticket }: { ticket: PatientTicket }) {
  const { t } = useTranslation();
  const { away, km } = useAway(ticket.position!);
  return (
    <>
      <p className="text-2xl font-medium">{away}</p>
      <p className="text-ink-2">{km}</p>
      {ticket.leave_at && (
        <p className="mt-2 text-lg">
          {minutesBetween(ticket.server_time, ticket.leave_at) <= 0 ? (
            t('patient.leaveNow')
          ) : (
            <>
              {t('patient.leaveAt')} <time className="font-medium">{clock(ticket.leave_at)}</time>
            </>
          )}
        </p>
      )}
    </>
  );
}

/** Sur le ticket : la route qui reste, avec l'heure de la dernière position. */
export function MyRoad({ ticket }: { ticket: PatientTicket }) {
  const { t } = useTranslation();
  const far = useLive((s) => s.far[ticket.id]);
  const position = ticket.position!;
  const { away, km } = useAway(position);
  return (
    <div className="px-5 pb-5">
      <Road position={position} far={far} night />
      <p className="mt-1 text-lg font-medium">{away}</p>
      <p className="text-on-night-2">
        {km}
        {t('common.sep')}
        {t('gps.at', { time: clock(position.at) })}
      </p>
    </div>
  );
}

/** Sous le ticket : proposer le partage, ou dire pourquoi il ne marche plus. */
export function ShareStrip({ ticket, onAsk }: { ticket: PatientTicket; onAsk: () => void }) {
  const { t } = useTranslation();
  const user = useSession((s) => s.user?.id);
  const shares = usePrefs((p) => p.shares);
  const error = useLive((s) => s.error);
  if (!canLocate()) return null;
  const { position, estimated_at, server_time } = ticket;
  if (position && estimated_at) {
    const arrives = Date.parse(server_time) + position.minutes * 60_000;
    return minutesBetween(estimated_at, arrives) > 0 ? (
      <Message tone="you">{t('gps.tooFar')}</Message>
    ) : null;
  }
  if (shares === user)
    return error ? (
      <Message tone="error">{t(`gps.${error}`)}</Message>
    ) : (
      <Message>{t('gps.busy')}</Message>
    );
  return (
    <button
      type="button"
      onClick={onAsk}
      data-tone="mint"
      className={cx(
        'extra flex min-h-16 items-center gap-3 rounded-sheet bg-tone-soft px-4 py-2 text-start',
        'hover:outline-2 hover:outline-tone',
      )}
    >
      <span className="flex shrink-0 items-center gap-1 text-tone-ink" aria-hidden>
        <NavigationArrowIcon size={22} weight="fill" className="rtl:-scale-x-100" />
        <span className="w-6 border-t-2 border-dashed border-current" />
        <HouseLineIcon size={22} />
      </span>
      <span>
        <span className="block font-medium">{t('gps.share')}</span>
        <span className="block text-sm">{t('gps.stripHelp')}</span>
      </span>
    </button>
  );
}
