// « Suivi du jour » : ce que la secrétaire a préparé, ce qui est fait, ce qui reste.
import {
  ClockCountdownIcon,
  CoffeeIcon,
  FlagCheckeredIcon,
  PencilSimpleIcon,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Day } from '../api/client';
import { clock, longDate } from '../lib/time';
import { useErrorText } from '../lib/useAction';
import { DayFacts } from '../staff/DayFacts';
import { DayWindows, type Window } from '../staff/DayWindows';
import {
  activeOf,
  Complaint,
  doneOf,
  PANEL,
  Presence,
  Reason,
  SeverityBars,
  waitingOf,
} from '../staff/parts';
import { useQueue } from '../staff/useQueue';
import { Button, cx, Loading, LoadError, Message } from '../ui';
import { stateKey, stateTone } from '../ui/tones';
import { AdjustDay } from './AdjustDay';
import { WithDay } from './ConsultationPage';
import { OpenNotes } from './Notes';

export function FollowPage() {
  return <WithDay>{(day, reload) => <Agenda key={day.id} day={day} onClosed={reload} />}</WithDay>;
}

function Line(props: { time: string | null; tone: string; strong?: boolean; children: ReactNode }) {
  return (
    <li data-tone={props.tone} className="relative flex gap-4 pb-3 last:pb-0">
      <time className="ltr w-14 shrink-0 pt-3 text-lg font-medium">
        {props.time && clock(props.time)}
      </time>
      <span className="absolute start-[4.9rem] top-0 h-full w-1 bg-line" aria-hidden />
      <span
        className="relative mt-4 size-4 shrink-0 rounded-full bg-tone ring-4 ring-ground"
        aria-hidden
      />
      <div
        className={cx(
          'min-w-0 flex-1 rounded-control px-4 py-2.5',
          props.strong ? 'bg-tone text-on-tone' : 'bg-sheet',
        )}
      >
        {props.children}
      </div>
    </li>
  );
}

function Agenda({ day, onClosed }: { day: Day; onClosed: () => void }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const desk = useQueue(day.id);
  const { data: queue, clear } = desk;
  const [open, setOpen] = useState<Window>(null);
  const [adjusting, setAdjusting] = useState(false);
  if (!queue)
    return desk.loadError ? (
      <LoadError message={text(desk.loadError)} onRetry={desk.refresh} />
    ) : (
      <Loading lines={8} />
    );
  const show = (window: Window) => {
    clear();
    setOpen(window);
  };
  const active = activeOf(queue);
  const waiting = waitingOf(queue);
  const done = doneOf(queue).sort((a, b) =>
    (a.started_at ?? a.finished_at ?? '').localeCompare(b.started_at ?? b.finished_at ?? ''),
  );
  const { pause_at, pause_minutes } = queue.day;
  // La pause se glisse à sa place entre deux patients.
  const breakAt = pause_at
    ? waiting.findIndex((x) => x.estimated_at && x.estimated_at >= pause_at)
    : -1;
  const pause = pause_at && new Date(pause_at) > new Date(queue.server_time) && (
    <Line key="pause" time={pause_at} tone="mint">
      <p className="flex items-center gap-2 font-medium">
        <CoffeeIcon size={20} aria-hidden />
        {t('doc.pause', { count: pause_minutes ?? 0 })}
      </p>
    </Line>
  );
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div>
        <h1 className="text-2xl">{t('doc.dayTitle')}</h1>
        <p className="mb-5 text-lg text-ink-2">
          {longDate(day.starts_at)}. {t('doc.dayHelp')}
        </p>
        <ol>
          {done.map((x) => (
            <Line key={x.id} time={x.started_at ?? x.finished_at} tone={stateTone(x)}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <OpenNotes ticket={x} className="text-lg" />
                <span className="font-medium text-tone-ink">{t(stateKey(x))}</span>
              </div>
            </Line>
          ))}
          {active && (
            <Line time={active.started_at ?? active.called_at} tone={stateTone(active)} strong>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <OpenNotes ticket={active} className="text-lg" />
                <span className="font-medium">{t(stateKey(active))}</span>
              </div>
              <Reason ticket={active} />
            </Line>
          )}
          {waiting.map((x, i) => (
            <Agendum key={x.id} before={i === breakAt ? pause : null}>
              <Line time={x.estimated_at} tone="mute">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <OpenNotes ticket={x} className="text-lg" />
                  <Presence ticket={x} />
                </div>
                <p className="flex flex-wrap items-center gap-x-4">
                  <Reason ticket={x} />
                  <span className="text-ink-2">
                    {t('common.min', { count: x.duration_minutes })}
                  </span>
                  <SeverityBars severity={x.severity} />
                </p>
                <p className="flex">
                  <Complaint ticket={x} inline />
                </p>
              </Line>
            </Agendum>
          ))}
          {breakAt === -1 && pause}
          <Line time={queue.expected_end_at} tone="brand">
            <p className="flex items-center gap-2 font-medium">
              <FlagCheckeredIcon size={20} aria-hidden />
              {t('doc.dayEnd')}
            </p>
          </Line>
        </ol>
      </div>
      <aside className="space-y-5 lg:sticky lg:top-5">
        <section className={cx(PANEL, 'space-y-4 p-5')}>
          <div>
            <h2 className="text-lg">{t('doc.context')}</h2>
            <p className="text-sm text-ink-2">{t('doc.contextHelp')}</p>
          </div>
          <DayFacts queue={queue} />
          <dl>
            {(
              [
                ['staff.durControl', queue.day.control_minutes],
                ['staff.durConsult', queue.day.consultation_minutes],
                ['staff.durUrgence', queue.day.emergency_minutes],
              ] as const
            ).map(([label, count]) => (
              <div key={label} className="flex justify-between gap-4 border-t border-line py-2">
                <dt className="text-ink-2">{t(label)}</dt>
                <dd className="tabular font-medium">{t('common.min', { count })}</dd>
              </div>
            ))}
          </dl>
          {queue.day.note && <Message>{queue.day.note}</Message>}
          {queue.day.resume_at && (
            <Message tone="you">
              {t('staff.lateActive', { time: clock(queue.day.resume_at) })}
            </Message>
          )}
          <div className="flex flex-col gap-2">
            <Button
              look="secondary"
              icon={ClockCountdownIcon}
              onClick={() => show({ kind: 'delay' })}
            >
              {t('doc.late')}
            </Button>
            <Button look="quiet" icon={PencilSimpleIcon} onClick={() => setAdjusting(true)}>
              {t('doc.adjust')}
            </Button>
          </div>
        </section>
      </aside>
      {adjusting && (
        <AdjustDay
          day={queue.day}
          onClose={() => setAdjusting(false)}
          onSaved={(saved) => {
            desk.replace(saved);
            setAdjusting(false);
          }}
        />
      )}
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

const Agendum = ({ before, children }: { before: ReactNode; children: ReactNode }) => (
  <>
    {before}
    {children}
  </>
);
