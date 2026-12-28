// La semaine d'un médecin : les 8 prochains jours, puis les horaires qui reviennent chaque semaine.
// Vendredi et samedi restent fermés. La secrétaire demande une date, le médecin accepte ou refuse.
import {
  CalendarPlusIcon,
  CalendarXIcon,
  HourglassIcon,
  PhoneIcon,
  PlusIcon,
} from '@phosphor-icons/react';
import { useCallback, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  api,
  type Hours,
  type StaffMember,
  type StaffTicket,
  type Week,
  type WeekDay,
} from '../api/client';
import { useSession } from '../auth/session';
import {
  clock,
  dayNumber,
  dayOf,
  dayWord,
  isWeekend,
  longDate,
  noon,
  today,
  weekday,
  weekdayOf,
} from '../lib/time';
import { useAction, useErrorText } from '../lib/useAction';
import { useNow } from '../lib/useNow';
import { usePoll } from '../lib/usePoll';
import {
  Button,
  Check,
  cx,
  Dialog,
  Field,
  Input,
  Loading,
  LoadError,
  Message,
  Switch,
} from '../ui';
import { AddDialog } from './dialogs';
import { Avatar } from '../ui/Avatar';
import { stateKey, stateTone } from '../ui/tones';
import { Complaint, PANEL, Reason, RiskNote, SeverityBars, waitingOf } from './parts';

/** Le nombre de demandes de vendredi ou samedi que ce médecin n'a pas encore vues. */
export const openingsOf = (week: Week | undefined) =>
  week?.days.filter((d) => d.request?.status === 'EN_ATTENTE') ?? [];

/** Semaine d'un médecin, relue régulièrement. `null` : rien à lire pour ce compte. */
export function useWeek(doctorId: number | null) {
  const load = useCallback(
    async () => (doctorId === null ? null : api.staff.week(doctorId)),
    [doctorId],
  );
  return usePoll(load, 10_000, `week-${doctorId}`);
}

const short = (time: string) => time.slice(0, 5); // « 08:30:00 » vient de l'API

/** Accepter ou refuser un vendredi : la réponse vaut pour cette date seulement. */
export function OpeningAnswer(props: { day: WeekDay; onAnswered: (week: Week) => void }) {
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const { day, request } = props.day;
  if (!request) return null;
  const answer = (accept: boolean) =>
    run(String(accept), async () =>
      props.onAnswered(await api.staff.answerOpening(request.id, accept)),
    );
  return (
    <section data-tone="mint" className="rounded-sheet bg-tone-soft p-5">
      <h3 className="text-xl">{t('week.question', { date: longDate(noon(day)) })}</h3>
      <p>
        {t('week.questionHelp', {
          name: request.asked_by,
          opens: short(request.opens),
          closes: short(request.closes),
        })}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button busy={busy === 'true'} onClick={() => void answer(true)}>
          {t('week.accept')}
        </Button>
        <Button look="secondary" busy={busy === 'false'} onClick={() => void answer(false)}>
          {t('week.refuse')}
        </Button>
      </div>
      {error && <Message tone="error">{error}</Message>}
    </section>
  );
}

type Tool = { kind: 'ask' | 'close'; day: WeekDay } | { kind: 'book' } | null;

const isOpenDay = (d: WeekDay) => d.status === 'OUVERT' || d.status === 'COMPLET';
const TONE = { OUVERT: 'leaf', COMPLET: 'brand', DEMANDE: 'mint', FERME: 'mute' };

/** Les heures du jour sont passées sans personne : c'est fini, pas « complet ». */
const isOver = (d: WeekDay, now: number) =>
  !d.opened && d.booked === 0 && d.ends_at !== null && Date.parse(d.ends_at) <= now;
const weekdayOfDate = (day: string) => (new Date(day).getUTCDay() + 6) % 7;

/** Un jour, en petit. On appuie dessus, ses patients s'ouvrent dessous. */
function DayTile(props: { day: WeekDay; over: boolean; on: boolean; onPick: () => void }) {
  const { t } = useTranslation();
  const { day: d, over, on, onPick } = props;
  const open = isOpenDay(d);
  const places = d.booked + d.free;
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        data-tone={TONE[d.status]}
        onClick={onPick}
        className={cx(
          'flex h-full min-h-28 w-full flex-col rounded-control px-3 py-2 text-start transition-[scale,background-color] active:scale-[0.98]',
          on
            ? 'bg-night text-on-night'
            : [open ? 'bg-sheet' : 'bg-tint', 'hover:outline-2 hover:outline-brand'].join(' '),
        )}
      >
        <span className="flex w-full items-baseline justify-between gap-1">
          <span className="first-letter:uppercase">
            <span aria-hidden>{weekdayOf(d.day, 'short')}</span>
            <span className="sr-only">{longDate(noon(d.day))}</span>
          </span>
          <span className="tabular text-2xl font-medium" aria-hidden>
            {dayNumber(d.day)}
          </span>
        </span>
        <span className="mt-auto w-full">
          {open || d.booked > 0 ? (
            <>
              <span className="block font-medium">
                {over ? t('week.over') : t('week.booked', { count: d.booked })}
              </span>
              {d.starts_at && d.ends_at && (
                <span
                  className={cx('ltr tabular block text-sm', on ? 'text-on-night-2' : 'text-ink-2')}
                >
                  {clock(d.starts_at)} – {clock(d.ends_at)}
                </span>
              )}
              {/* La part de la journée déjà prise. */}
              <span
                className={cx(
                  'mt-1 block h-1.5 overflow-hidden rounded-full',
                  on ? 'bg-on-night-2/35' : 'bg-line',
                )}
                aria-hidden
              >
                <span
                  className="block h-full rounded-full bg-tone"
                  style={{ width: `${places ? (d.booked / places) * 100 : 0}%` }}
                />
              </span>
            </>
          ) : (
            <span className={on ? 'text-on-night-2' : 'text-ink-2'}>
              {t(`week.status.${d.status}`)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

const PARTS = [
  { name: 'agenda.morning', from: 0, to: 12 },
  { name: 'agenda.afternoon', from: 12, to: 17 },
  { name: 'agenda.evening', from: 17, to: 24 },
];

/** Un patient du jour : quand, qui, pourquoi, et comment le joindre. */
function DayPatient(props: {
  ticket: StaffTicket;
  desk: boolean;
  running: boolean;
  onFree: (ticket: StaffTicket) => Promise<boolean>;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const { ticket: x, desk, running, busy, onFree } = props;
  const [leaving, setLeaving] = useState(false);
  const grave = x.severity?.level === 'FORTE';
  return (
    <li
      data-tone={grave ? 'alert' : undefined}
      className={cx('border-t border-line px-4 py-2.5', grave && 'bg-tone-soft')}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <time className="ltr tabular w-16 text-xl font-medium">{clock(x.planned_at)}</time>
        <Avatar id={x.patient_id ?? x.id} name={x.patient_name} photoAt={x.photo_at} />
        <div className="min-w-52 flex-1">
          <p className="text-lg font-medium">
            {x.patient_id ? (
              <Link to={`/patients/${x.patient_id}`} className="hover:underline">
                {x.patient_name}
              </Link>
            ) : (
              x.patient_name
            )}
          </p>
          <p className="flex items-center gap-2">
            <span className="shrink-0">
              <Reason ticket={x} />
              {t('common.sep')}
              {t('common.min', { count: x.duration_minutes })}
            </span>
            <Complaint ticket={x} inline />
          </p>
        </div>
        <div className="w-36 text-sm">
          <SeverityBars severity={x.severity} />
          <RiskNote risk={x.risk} />
        </div>
        {running && (
          <span
            data-tone={stateTone(x)}
            className="rounded-chip bg-tone px-2 py-0.5 text-sm font-medium text-on-tone"
          >
            {t(stateKey(x))}
          </span>
        )}
        {x.patient_phone && (
          <a
            href={`tel:${x.patient_phone}`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 font-medium text-brand-ink hover:bg-tint"
          >
            <PhoneIcon size={18} aria-hidden />
            <span className="ltr tabular">{x.patient_phone}</span>
          </a>
        )}
        {desk && !running && !leaving && (
          <Button look="dangerQuiet" size="compact" onClick={() => setLeaving(true)}>
            {t('week.freeHour')}
            <span className="sr-only">{x.patient_name}</span>
          </Button>
        )}
      </div>
      {leaving && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          <p className="flex-1">{t('week.freeSure', { name: x.patient_name })}</p>
          <Button look="quiet" size="compact" onClick={() => setLeaving(false)}>
            {t('common.cancel')}
          </Button>
          <Button look="danger" size="compact" busy={busy} onClick={() => void onFree(x)}>
            {t('week.freeYes')}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Les patients d'un jour, rangés par moment. La secrétaire peut libérer une heure. */
function DayPatients(props: { day: WeekDay; desk: boolean; onChanged: () => void }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const { day, desk } = props;
  const load = useCallback(() => api.staff.queue(day.day_id!), [day.day_id]);
  const { data, error, refresh, replace } = usePoll(load, 10_000, day.day_id);
  const action = useAction();
  if (!data)
    return (
      <div className="px-4 pb-4">
        {error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />}
      </div>
    );
  // Un jour à venir : seulement ceux qui viennent. La journée en cours : tout le monde.
  const list = (day.opened ? [...data.tickets] : waitingOf(data)).sort((a, b) =>
    a.planned_at.localeCompare(b.planned_at),
  );
  if (!list.length)
    return <p className="border-t border-line px-4 py-6 text-ink-2">{t('week.nobody')}</p>;
  const free = (x: StaffTicket) =>
    action.run(`free-${x.id}`, async () => {
      replace(await api.staff.move(x.id, 'ABSENT', true));
      props.onChanged();
    });
  return (
    <>
      {action.error && <Message tone="error">{action.error}</Message>}
      {PARTS.map(({ name, from, to }) => {
        const part = list.filter((x) => {
          const hour = Number(clock(x.planned_at).slice(0, 2));
          return hour >= from && hour < to;
        });
        return (
          part.length > 0 && (
            <section key={name} aria-label={t(name)}>
              <h4 className="flex gap-2 border-t border-line bg-ground px-4 py-1.5 font-medium">
                {t(name)}
                <span className="font-normal text-ink-2">
                  {t('week.booked', { count: part.length })}
                </span>
              </h4>
              <ul>
                {part.map((x) => (
                  <DayPatient
                    key={x.id}
                    ticket={x}
                    desk={desk}
                    running={day.opened}
                    busy={action.busy === `free-${x.id}`}
                    onFree={free}
                  />
                ))}
              </ul>
            </section>
          )
        );
      })}
    </>
  );
}

/** Le jour choisi : ses heures, ses patients, et ce qu'on peut y faire. */
function DaySheet(props: {
  day: WeekDay;
  over: boolean;
  desk: boolean;
  onTool: (tool: Tool) => void;
  onChanged: () => void;
  undo: ReactNode;
}) {
  const { t } = useTranslation();
  const { day: d, over, desk, onTool, onChanged, undo } = props;
  const open = isOpenDay(d);
  const refused = d.request?.status === 'REFUSE';
  const weekend = isWeekend(d.day);
  return (
    <section className={cx(PANEL, 'overflow-hidden')} aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
        <div className="min-w-64 flex-1">
          <h3 className="flex flex-wrap items-center gap-3 text-xl">
            <span className="first-letter:uppercase">{longDate(noon(d.day))}</span>
            <span
              data-tone={over ? 'mute' : TONE[d.status]}
              className="rounded-chip bg-tone px-2 py-0.5 text-sm font-medium text-on-tone"
            >
              {t(over ? 'week.over' : d.opened ? 'week.running' : `week.status.${d.status}`)}
            </span>
          </h3>
          {open && d.starts_at && (
            <p>
              <span className="ltr tabular font-medium">
                {clock(d.starts_at)}
                {d.ends_at && ` – ${clock(d.ends_at)}`}
              </span>
              {t('common.sep')}
              {t('week.booked', { count: d.booked })}
              {t('common.sep')}
              {t('week.free', { count: d.free })}
            </p>
          )}
          {d.status === 'DEMANDE' && d.request && (
            <p className="flex items-center gap-1.5">
              <HourglassIcon size={20} className="shrink-0" aria-hidden />
              {t('week.waiting', {
                opens: short(d.request.opens),
                closes: short(d.request.closes),
              })}
            </p>
          )}
          {d.status === 'FERME' && (
            <p className="text-ink-2">
              {t(refused ? 'week.refused' : d.closed_by_hand ? 'week.byHand' : 'week.usual')}
            </p>
          )}
        </div>
        {d.opened && (
          <Link
            to={desk ? '/' : '/suivi'}
            className="glass inline-flex min-h-11 items-center gap-2 rounded-button px-4 font-medium text-brand-ink"
          >
            {t('week.toQueue')}
          </Link>
        )}
        {/* Même après l'heure prévue, le cabinet peut recevoir le soir. */}
        {desk && open && !d.opened && d.day === today() && (
          <Link
            to="/"
            className="glass inline-flex min-h-11 items-center gap-2 rounded-button px-4 font-medium text-brand-ink"
          >
            {t(over ? 'week.openAnyway' : 'staff.openDay')}
          </Link>
        )}
        {desk && open && !d.opened && !over && (
          <Button
            look="dangerQuiet"
            icon={CalendarXIcon}
            onClick={() => onTool({ kind: 'close', day: d })}
          >
            {t('week.close')}
          </Button>
        )}
        {desk && d.status === 'FERME' && weekend && (
          <Button icon={CalendarPlusIcon} onClick={() => onTool({ kind: 'ask', day: d })}>
            {t(refused ? 'week.askAgain' : 'week.ask')}
          </Button>
        )}
        {/* Rouvrir un vendredi demande un nouvel accord : le bouton du dessus s'en charge. */}
        {desk && (d.status === 'DEMANDE' || (d.closed_by_hand && !weekend)) && undo}
      </div>
      {d.day_id !== null ? (
        <DayPatients key={d.day_id} day={d} desk={desk} onChanged={onChanged} />
      ) : (
        open && <p className="border-t border-line px-4 py-6 text-ink-2">{t('week.nobody')}</p>
      )}
    </section>
  );
}

function AskDialog(props: {
  doctorId: number;
  name: string;
  day: string;
  onClose: () => void;
  onDone: (week: Week) => void;
}) {
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const [opens, setOpens] = useState('09:00');
  const [closes, setCloses] = useState('12:00');
  const bad = closes <= opens;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (bad) return;
    void run('ask', async () =>
      props.onDone(await api.staff.askOpening(props.doctorId, { day: props.day, opens, closes })),
    );
  };
  return (
    <Dialog title={t('week.askTitle', { date: longDate(noon(props.day)) })} onClose={props.onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p>{t('week.askHelp', { name: props.name })}</p>
        <div className="grid grid-cols-2 gap-4">
          <TimeField label={t('day.start')} value={opens} onChange={setOpens} />
          <TimeField label={t('day.end')} value={closes} onChange={setCloses} />
        </div>
        {bad && <Message tone="error">{t('day.badEnd')}</Message>}
        {error && <Message tone="error">{error}</Message>}
        <Button type="submit" size="large" className="w-full" busy={busy === 'ask'}>
          {t('week.send')}
        </Button>
      </form>
    </Dialog>
  );
}

function CloseDialog(props: {
  doctorId: number;
  day: WeekDay;
  onClose: () => void;
  onDone: (week: Week) => void;
}) {
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const { day } = props;
  return (
    <Dialog title={t('week.closeTitle', { date: longDate(noon(day.day)) })} onClose={props.onClose}>
      <p>{t('week.closeHelp', { count: day.booked })}</p>
      {error && <Message tone="error">{error}</Message>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button look="quiet" onClick={props.onClose}>
          {t('common.back')}
        </Button>
        <Button
          look="danger"
          busy={busy === 'close'}
          onClick={() =>
            void run('close', async () =>
              props.onDone(await api.staff.closeDate(props.doctorId, day.day)),
            )
          }
        >
          {t('week.close')}
        </Button>
      </div>
    </Dialog>
  );
}

function TimeField(props: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={props.label}>
      {(p) => (
        <Input
          {...p}
          type="time"
          dir="ltr"
          required
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

// --- Les horaires qui reviennent

const WORKDAYS = [6, 0, 1, 2, 3] as const; // dimanche à jeudi. 0 : lundi, comme dans l'API
interface Row {
  open: boolean;
  opens: string;
  closes: string;
  pause: boolean;
  pauseAt: string;
  minutes: string;
}
const EMPTY: Row = {
  open: false,
  opens: '08:30',
  closes: '16:30',
  pause: false,
  pauseAt: '12:30',
  minutes: '45',
};
const rowsOf = (hours: Week['hours']) =>
  Object.fromEntries(
    WORKDAYS.map((n) => {
      const h = hours.find((x) => x.weekday === n);
      return [
        n,
        h
          ? {
              open: true,
              opens: short(h.opens),
              closes: short(h.closes),
              pause: h.pause_at !== null,
              pauseAt: h.pause_at ? short(h.pause_at) : EMPTY.pauseAt,
              minutes: String(h.pause_minutes ?? EMPTY.minutes),
            }
          : EMPTY,
      ];
    }),
  ) as Record<(typeof WORKDAYS)[number], Row>;

function HoursForm(props: {
  week: Week;
  /** `changed` : les jours de la semaine qui viennent de changer. */
  onSaved: (week: Week, changed: number[]) => void;
}) {
  const { week, onSaved } = props;
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const [rows, setRows] = useState(() => rowsOf(week.hours));
  const [saved, setSaved] = useState(false);
  // Le médecin et la secrétaire règlent la même semaine, chacun sur son écran.
  const [base, setBase] = useState(week.hours);
  const known = rowsOf(base);
  const mine = WORKDAYS.filter((n) => JSON.stringify(rows[n]) !== JSON.stringify(known[n]));
  const moved = JSON.stringify(week.hours) !== JSON.stringify(base);
  const follow = () => {
    setBase(week.hours);
    setRows(rowsOf(week.hours));
    setSaved(false);
  };
  if (moved && mine.length === 0) follow();
  const change = (n: (typeof WORKDAYS)[number], patch: Partial<Row>) => {
    setRows({ ...rows, [n]: { ...rows[n], ...patch } });
    setSaved(false);
  };
  const wrong = WORKDAYS.filter((n) => {
    const r = rows[n];
    return (
      r.open &&
      (r.closes <= r.opens || (r.pause && (r.pauseAt <= r.opens || r.pauseAt >= r.closes)))
    );
  });
  /** Une semaine se ressemble : on règle un jour, puis on le recopie. */
  const copy = (n: (typeof WORKDAYS)[number]) => {
    setRows(Object.fromEntries(WORKDAYS.map((x) => [x, { ...rows[n] }])) as typeof rows);
    setSaved(false);
  };
  const conflict = moved && mine.length > 0;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (wrong.length || conflict) return;
    const hours: Hours[] = WORKDAYS.filter((n) => rows[n].open).map((n) => ({
      weekday: n,
      opens: rows[n].opens,
      closes: rows[n].closes,
      pause_at: rows[n].pause ? rows[n].pauseAt : null,
      pause_minutes: rows[n].pause ? Number(rows[n].minutes) : null,
    }));
    await run('save', async () => {
      const next = await api.staff.setWeek(week.doctor.id, hours);
      setBase(next.hours);
      setRows(rowsOf(next.hours));
      setSaved(true);
      onSaved(next, mine);
    });
  };
  return (
    <form onSubmit={submit} className={cx(PANEL, 'p-5')}>
      <h2 className="text-xl">{t('week.usualTitle')}</h2>
      <p className="mb-2 text-ink-2">{t('week.usualHelp')}</p>
      {WORKDAYS.map((n) => {
        const r = rows[n];
        const day = weekday(n, 'long');
        const name = day.charAt(0).toUpperCase() + day.slice(1);
        return (
          <fieldset
            key={n}
            className="flex flex-wrap items-end gap-x-5 gap-y-2 border-t border-line py-2"
          >
            <legend className="sr-only">{name}</legend>
            <div className="w-44">
              <Switch label={name} checked={r.open} onChange={(open) => change(n, { open })} />
            </div>
            {r.open ? (
              <>
                <div className="w-38">
                  <TimeField
                    label={t('day.start')}
                    value={r.opens}
                    onChange={(opens) => change(n, { opens })}
                  />
                </div>
                <div className="w-38">
                  <TimeField
                    label={t('day.end')}
                    value={r.closes}
                    onChange={(closes) => change(n, { closes })}
                  />
                </div>
                <Check
                  label={t('week.pause')}
                  checked={r.pause}
                  onChange={(pause) => change(n, { pause })}
                />
                {r.pause && (
                  <>
                    <div className="w-38">
                      <TimeField
                        label={t('week.pauseAt')}
                        value={r.pauseAt}
                        onChange={(pauseAt) => change(n, { pauseAt })}
                      />
                    </div>
                    <div className="w-28">
                      <Field label={t('week.minutes')}>
                        {(p) => (
                          <Input
                            {...p}
                            type="number"
                            inputMode="numeric"
                            dir="ltr"
                            required
                            min={5}
                            max={180}
                            value={r.minutes}
                            onChange={(e) => change(n, { minutes: e.target.value })}
                          />
                        )}
                      </Field>
                    </div>
                  </>
                )}
                <Button look="quiet" size="compact" className="ms-auto" onClick={() => copy(n)}>
                  {t('week.copy')}
                  <span className="sr-only">{name}</span>
                </Button>
                {wrong.includes(n) && (
                  <div className="w-full">
                    <Message tone="error">{t('week.badHours')}</Message>
                  </div>
                )}
              </>
            ) : (
              <p className="flex min-h-14 items-center text-ink-2">{t('agenda.closed')}</p>
            )}
          </fieldset>
        );
      })}
      <p className="border-t border-line py-4 text-ink-2">{t('week.weekend')}</p>
      {error && <Message tone="error">{error}</Message>}
      {saved && <Message>{t('week.saved')}</Message>}
      {conflict && (
        <div className="space-y-2">
          <Message tone="you">{t('week.moved')}</Message>
          <Button look="secondary" onClick={follow}>
            {t('week.seeNew')}
          </Button>
        </div>
      )}
      {/* Rien n'est appliqué sans ce bouton : il reste visible tant qu'un jour a changé. */}
      <div
        className={cx(
          'mt-3 flex flex-wrap items-center gap-4',
          mine.length > 0 && 'sticky bottom-0 -mx-5 -mb-5 border-t border-line bg-sheet px-5 py-3',
        )}
      >
        <Button type="submit" size="large" busy={busy === 'save'} disabled={conflict}>
          {t('week.save')}
        </Button>
        {mine.length > 0 && (
          <p role="status">
            {t('week.unsaved', {
              days: mine.map((n) => weekday(n, 'long')).join(t('common.sep')),
            })}
          </p>
        )}
      </div>
    </form>
  );
}

/** Le même tableau pour les deux rôles. Le médecin répond, la secrétaire demande et ferme. */
export function WeekBoard({ doctorId, desk }: { doctorId: number; desk: boolean }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const { data: week, error: loadError, stale, refresh, replace } = useWeek(doctorId);
  const { run, busy, error } = useAction();
  const [tool, setTool] = useState<Tool>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const now = useNow();
  if (!week)
    return loadError ? <LoadError message={text(loadError)} onRetry={refresh} /> : <Loading />;
  const done = (message: string) => (next: Week) => {
    replace(next);
    setTool(null);
    setNotice(message);
  };
  // Sans choix : le premier jour qui a des patients, sinon le premier jour ouvert.
  const shown =
    week.days.find((d) => d.day === picked) ??
    week.days.find((d) => d.booked > 0) ??
    week.days.find((d) => isOpenDay(d) && !isOver(d, now)) ??
    week.days.find(isOpenDay) ??
    week.days[0]!;
  const published = week.days.some((d) => d.status === 'OUVERT' || d.status === 'COMPLET');
  return (
    <div className="space-y-5">
      {stale && <Message tone="error">{t('network.stale')}</Message>}
      {!published && <Message tone="you">{t('week.none')}</Message>}
      {!desk &&
        openingsOf(week).map((d) => (
          <OpeningAnswer key={d.day} day={d} onAnswered={done(t('week.answered'))} />
        ))}
      <section>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="flex-1 text-xl">{t('week.coming')}</h2>
          {desk && published && (
            <Button icon={PlusIcon} onClick={() => setTool({ kind: 'book' })}>
              {t('week.book')}
            </Button>
          )}
        </div>
        {notice && (
          <div className="mb-3">
            <Message>{notice}</Message>
          </div>
        )}
        {error && (
          <div className="mb-3">
            <Message tone="error">{error}</Message>
          </div>
        )}
        <ul className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {week.days.map((d) => (
            <DayTile
              key={d.day}
              day={d}
              over={isOver(d, now)}
              on={d.day === shown.day}
              onPick={() => setPicked(d.day)}
            />
          ))}
        </ul>
        <DaySheet
          key={shown.day}
          day={shown}
          over={isOver(shown, now)}
          desk={desk}
          onChanged={() => void refresh()}
          onTool={(next) => {
            setNotice(null);
            setTool(next);
          }}
          undo={
            <Button
              look="quiet"
              busy={busy === `undo-${shown.day}`}
              onClick={() =>
                void run(`undo-${shown.day}`, async () => {
                  replace(await api.staff.forgetDate(doctorId, shown.day));
                  setNotice(null);
                })
              }
            >
              {t(shown.closed_by_hand ? 'week.reopen' : 'week.withdraw')}
            </Button>
          }
        />
      </section>
      <HoursForm
        key={doctorId}
        week={week}
        onSaved={(next, changed) => {
          replace(next);
          // Le jour réglé s'ouvre au-dessus : on voit tout de suite ses nouvelles heures.
          const day = next.days.find(
            (d) => changed.includes(weekdayOfDate(d.day)) && !isOver(d, now),
          );
          if (day) setPicked(day.day);
        }}
      />
      {tool?.kind === 'ask' && (
        <AskDialog
          doctorId={doctorId}
          name={week.doctor.full_name}
          day={tool.day.day}
          onClose={() => setTool(null)}
          onDone={done(t('week.sent', { name: week.doctor.full_name }))}
        />
      )}
      {tool?.kind === 'close' && (
        <CloseDialog
          doctorId={doctorId}
          day={tool.day}
          onClose={() => setTool(null)}
          onDone={done(t('week.closedDone', { date: longDate(noon(tool.day.day)) }))}
        />
      )}
      {tool?.kind === 'book' && (
        <AddDialog
          doctorId={doctorId}
          specialty={week.doctor.specialty?.code}
          onClose={() => setTool(null)}
          onAdded={(x) => {
            setTool(null);
            const day = week.days.find((d) => d.day === dayOf(x.planned_at));
            setPicked(dayOf(x.planned_at));
            setNotice(
              t('staff.booked', {
                name: x.patient_name,
                when: `${day ? `${dayWord(t, day.day)}${t('common.sep')}` : ''}${clock(x.planned_at)}`,
              }),
            );
            void refresh();
          }}
        />
      )}
    </div>
  );
}

/** La page de la secrétaire : un onglet par médecin. */
export function WeekPage({ doctors }: { doctors: StaffMember[] }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState(doctors[0]?.id);
  const doctor = doctors.find((d) => d.id === chosen) ?? doctors[0];
  const role = useSession((s) => s.user?.role);
  if (!doctor) return null;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl">{t('week.title', { name: doctor.full_name })}</h1>
        <p className="text-lg text-ink-2">{t('week.lead')}</p>
      </div>
      {doctors.length > 1 && (
        <div role="group" aria-label={t('staff.doctor')} className="flex flex-wrap gap-1">
          {doctors.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-pressed={d.id === doctor.id}
              onClick={() => setChosen(d.id)}
              className={cx(
                'min-h-11 rounded-control px-4 font-medium',
                d.id === doctor.id ? 'bg-brand text-on-brand' : 'bg-sheet hover:bg-tint',
              )}
            >
              {d.full_name}
            </button>
          ))}
        </div>
      )}
      <WeekBoard key={doctor.id} doctorId={doctor.id} desk={role === 'SECRETAIRE'} />
    </div>
  );
}
