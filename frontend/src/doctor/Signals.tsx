// Le médecin prévient, la secrétaire agit. Rien ici ne fait bouger la file.
import { BellRingingIcon, CheckIcon, TimerIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, type Queue, type StaffTicket } from '../api/client';
import { clock } from '../lib/time';
import { usePoll } from '../lib/usePoll';
import { activeOf, waitingOf } from '../staff/parts';
import type { QueueApi } from '../staff/useQueue';
import { Button } from '../ui';

/** A-t-il quelqu'un pour tenir sa file ? */
export function useHasSecretary() {
  const { data } = usePoll(api.staff.links, 15_000, 'links');
  return data ? data.some((x) => x.status === 'ACCEPTE') : null;
}

export function NoSecretary() {
  const { t } = useTranslation();
  return (
    <>
      <p className="mt-2 text-lg">{t('doc.noSecretary')}</p>
      <Link
        to="/cabinet"
        className="mt-4 inline-flex min-h-14 items-center rounded-control bg-white px-6 text-lg font-medium text-[#10262a] hover:brightness-95"
      >
        {t('doc.seeTeam')}
      </Link>
    </>
  );
}

function MoreTime({ ticket, desk }: { ticket: StaffTicket; desk: QueueApi }) {
  const { t } = useTranslation();
  return [5, 10].map((count) => (
    <Button
      key={count}
      size="large"
      icon={TimerIcon}
      className="border-2 border-current bg-transparent! text-on-tone!"
      busy={desk.busy === `more-${count}`}
      disabled={ticket.duration_minutes + count > 120}
      onClick={() =>
        void desk.act(`more-${count}`, () =>
          api.staff.duration(ticket.id, ticket.duration_minutes + count),
        )
      }
    >
      {t('doc.moreTime', { count })}
    </Button>
  ));
}

export function Signals({ queue, desk }: { queue: Queue; desk: QueueApi }) {
  const { t } = useTranslation();
  const has = useHasSecretary();
  const active = activeOf(queue);
  const inside = active?.state === 'EN_CONSULTATION';
  const wanted = inside ? 'FINI' : 'PRET';
  const { signal, signal_at } = queue.day;
  if (has === false) return <NoSecretary />;
  // Personne dans la file : il n'y a pas de suivant à demander.
  if (!active && !waitingOf(queue).length) return <p>{t('doc.signalHelpOut')}</p>;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {signal === wanted && signal_at ? (
          <p
            role="status"
            className="inline-flex min-h-14 items-center gap-3 rounded-control bg-white px-5 text-lg font-medium text-[#10262a]"
          >
            <CheckIcon size={24} weight="bold" aria-hidden />
            {t('doc.told', { time: clock(signal_at) })}
          </p>
        ) : (
          <Button
            look="light"
            size="large"
            icon={BellRingingIcon}
            busy={desk.busy === 'signal'}
            onClick={() => void desk.act('signal', () => api.staff.signal(queue.day.id, wanted))}
          >
            {t(`doc.signal.${wanted}`)}
          </Button>
        )}
        {inside && signal !== 'FINI' && <MoreTime ticket={active} desk={desk} />}
      </div>
      <p className="mt-3">{t(inside ? 'doc.signalHelpIn' : 'doc.signalHelpOut')}</p>
    </>
  );
}
