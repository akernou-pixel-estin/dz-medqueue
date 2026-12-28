import { ClockCountdownIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import type { Day, StaffTicket } from '../api/client';
import { clock, minutesBetween } from '../lib/time';
import { useErrorText } from '../lib/useAction';
import { useNow } from '../lib/useNow';
import { DayWindows, type Window } from '../staff/DayWindows';
import { SendMessage } from '../staff/notices';
import { activeOf, doneOf, PANEL, Presence, Reason, SeverityBars, waitingOf } from '../staff/parts';
import { UrgencyStrip } from '../staff/QueueRows';
import { PastDay } from '../staff/PastDay';
import { useDays, useQueue } from '../staff/useQueue';
import { Button, cx, Loading, LoadError, Message } from '../ui';
import { Avatar } from '../ui/Avatar';
import { stateKey, stateTone } from '../ui/tones';
import { Notes, OpenNotes } from './Notes';
import { NoSecretary, Signals, useHasSecretary } from './Signals';

/** La journée du médecin, une fois que sa secrétaire l'a ouverte. */
export function WithDay({ children }: { children: (day: Day, refresh: () => void) => ReactNode }) {
  const text = useErrorText();
  const { data, error, current, refresh } = useDays();
  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;
  if (!current) return <NotOpen />;
  return (
    <div className="space-y-5">
      <PastDay key={`past-${current.id}`} day={current} onClosed={() => void refresh()} />
      {children(current, () => void refresh())}
    </div>
  );
}

function NotOpen() {
  const { t } = useTranslation();
  const has = useHasSecretary();
  return (
    <section
      className={cx(
        'mx-auto grid items-center gap-8 rounded-sheet bg-night p-8 text-on-night lg:p-10',
        has ? 'max-w-4xl md:grid-cols-2' : 'max-w-2xl',
      )}
    >
      <div>
        <h1 className="text-2xl">{t('doc.noDay')}</h1>
        {has === false ? <NoSecretary /> : <p className="mt-2 text-lg">{t('doc.noDayHelp')}</p>}
      </div>
      {has && (
        <div className="rounded-control bg-sheet p-5 text-ink">
          <SendMessage label={t('doc.toSecretary')} />
        </div>
      )}
    </section>
  );
}

export function ConsultationPage() {
  return <WithDay>{(day, refresh) => <Now key={day.id} day={day} onClosed={refresh} />}</WithDay>;
}

/** Le temps de la consultation, comme un cadran qui se remplit. */
function Dial({ ticket }: { ticket: StaffTicket }) {
  const { t } = useTranslation();
  const now = useNow(5000);
  const minutes = Math.max(0, minutesBetween(ticket.started_at ?? now, now));
  const share = Math.min(1, minutes / ticket.duration_minutes);
  const over = minutes - ticket.duration_minutes;
  const LENGTH = 2 * Math.PI * 52;
  return (
    <div className="relative grid size-40 shrink-0 place-items-center">
      <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle
          cx="60"
          cy="60"
          r="52"
          fill="none"
          stroke="rgb(255 255 255 / 0.25)"
          strokeWidth="12"
        />
        <circle
          cx="60"
          cy="60"
          r="52"
          fill="none"
          stroke={over > 0 ? '#72c792' : '#ffffff'}
          strokeWidth="12"
          strokeDasharray={`${share * LENGTH} ${LENGTH}`}
        />
      </svg>
      <p className="text-center">
        <span className="tabular block text-3xl font-medium">{minutes}</span>
        {t('doc.ofMinutes', { count: ticket.duration_minutes })}
      </p>
    </div>
  );
}

function Now({ day, onClosed }: { day: Day; onClosed: () => void }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const desk = useQueue(day.id);
  const { data: queue, actionError, clear } = desk;
  const navigate = useNavigate();
  const [open, setOpen] = useState<Window>(null);
  if (!queue)
    return desk.loadError ? (
      <LoadError message={text(desk.loadError)} onRetry={desk.refresh} />
    ) : (
      <Loading lines={6} />
    );
  const active = activeOf(queue);
  const next = queue.tickets.find((x) => x.id === queue.next_ticket_id);
  const waiting = waitingOf(queue);
  const served = doneOf(queue).filter((x) => x.state === 'TERMINE').length;
  const inside = active?.state === 'EN_CONSULTATION';
  const shown = active ?? next;
  const show = (window: Window) => {
    clear();
    setOpen(window);
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="space-y-5">
        <section
          data-tone={active ? stateTone(active) : undefined}
          className={cx(
            'rounded-sheet px-6 py-7 lg:px-9',
            active ? 'bg-tone text-on-tone' : 'bg-night text-on-night',
            active?.state === 'APPELE' && 'lamp',
          )}
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center gap-6">
            {shown && (
              <Avatar
                size="large"
                id={shown.patient_id ?? shown.id}
                name={shown.patient_name}
                photoAt={shown.photo_at}
              />
            )}
            <div className="min-w-64 flex-1">
              <p className="text-lg">
                {active
                  ? t(active.state === 'APPELE' ? 'doc.coming' : stateKey(active))
                  : t(next ? 'doc.nextUp' : 'doc.free')}
              </p>
              <h1 className="text-3xl">{shown ? shown.patient_name : t('staff.nobody')}</h1>
              {shown ? (
                <p className="mt-1 text-xl">
                  {t('patient.ticket')} <span className="tabular">{shown.number}</span>
                  {t('common.sep')}
                  <Reason ticket={shown} />
                  {shown.severity && (
                    <span className="ms-3 inline-block rounded-chip bg-sheet px-2.5 text-base text-ink">
                      <SeverityBars severity={shown.severity} />
                    </span>
                  )}
                </p>
              ) : (
                <p className="mt-1 text-lg">
                  {t(waiting.length ? 'staff.nobodyHelp' : 'staff.queueEmptyHelp')}
                </p>
              )}
            </div>
            {inside && <Dial ticket={active} />}
          </div>
          {desk.stale && <Message tone="error">{t('network.stale')}</Message>}
          {actionError && !open && <Message tone="error">{actionError}</Message>}
          <div className="mt-6">
            <Signals queue={queue} desk={desk} />
          </div>
        </section>
        {waiting
          .filter((x) => x.id !== shown?.id)
          .map((x) => (
            <UrgencyStrip
              key={x.id}
              ticket={x}
              desk={desk}
              onSelect={() => void navigate('/suivi')}
            />
          ))}
        {shown && <Notes key={shown.id} ticket={shown} />}
      </div>

      <aside className="space-y-5">
        <section className={cx(PANEL, 'p-5')}>
          <dl className="grid grid-cols-3 text-center">
            {(
              [
                ['doc.served', served],
                ['doc.waiting', waiting.length],
                ['doc.end', shown ? clock(queue.expected_end_at) : '–'],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-sm text-ink-2">{t(label)}</dt>
                <dd className="tabular text-xl font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {waiting.some((x) => x.id !== shown?.id) && (
            <h2 className="mt-5 mb-1 text-lg">{t('doc.after')}</h2>
          )}
          <ol>
            {waiting
              .filter((x) => x.id !== shown?.id)
              .slice(0, 4)
              .map((x) => (
                <li key={x.id} className="flex gap-3 border-t border-line py-2">
                  <time className="ltr w-12 font-medium">
                    {x.estimated_at && clock(x.estimated_at)}
                  </time>
                  <div className="min-w-0 flex-1">
                    <OpenNotes ticket={x} className="block max-w-full truncate" />
                    <p className="flex flex-wrap gap-x-3 text-sm">
                      <Reason ticket={x} />
                      <Presence ticket={x} />
                      <SeverityBars severity={x.severity} />
                    </p>
                  </div>
                </li>
              ))}
          </ol>
          <Link
            to="/suivi"
            className="inline-flex min-h-11 items-center font-medium text-brand-ink underline"
          >
            {t('doc.seeDay')}
          </Link>
        </section>
        <section className={cx(PANEL, 'space-y-3 p-5')}>
          <h2 className="text-lg">{t('doc.tell')}</h2>
          <SendMessage label={t('doc.toSecretary')} />
          {queue.day.resume_at && (
            <Message tone="you">
              {t('staff.lateActive', { time: clock(queue.day.resume_at) })}
            </Message>
          )}
          <Button
            look="secondary"
            icon={ClockCountdownIcon}
            className="w-full"
            onClick={() => show({ kind: 'delay' })}
          >
            {t('doc.late')}
          </Button>
        </section>
      </aside>
      <DayWindows
        queue={queue}
        desk={desk}
        open={open}
        onClose={() => setOpen(null)}
        onDayClosed={onClosed}
      />
    </div>
  );
}
