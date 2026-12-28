// Le bilan répond à des questions simples. Chaque bloc a sa réponse en toutes lettres,
// puis le dessin qui la montre. Rien n'est estimé : tout vient des tickets.
import { ArrowDownIcon, ArrowUpIcon, LightbulbIcon, UserIcon } from '@phosphor-icons/react';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type PracticeStats } from '../api/client';
import { Pick } from '../account/SettingsPage';
import { longDate, shortDate, weekday } from '../lib/time';
import { useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import { cx, Empty, Loading, LoadError } from '../ui';
import { Count } from '../ui/Count';
import { PANEL } from './parts';

type Totals = PracticeStats['now'];

/** Une question, sa réponse, et l'écart avec la période d'avant. */
export function Answer(props: {
  question: string;
  value: number | null;
  /** Comment écrire ce nombre : minutes, pourcentage. */
  write?: (n: number) => string;
  change?: { by: number; text: string; good: boolean } | null;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { question, value, change } = props;
  return (
    <section className="border-line p-6 max-md:border-b md:border-e last:border-0">
      <h2 className="text-lg xl:flex xl:min-h-14 xl:items-end">{question}</h2>
      <p className={value === null ? 'text-lg text-ink-2' : 'tabular text-3xl font-medium'}>
        {value === null ? t('staff.noData') : <Count value={value} write={props.write} />}
      </p>
      {change && change.by !== 0 && (
        <p
          data-tone={change.good ? 'leaf' : 'alert'}
          className="mt-1 inline-flex items-center gap-1 font-medium text-tone-ink"
        >
          {change.by > 0 ? (
            <ArrowUpIcon size={18} aria-hidden />
          ) : (
            <ArrowDownIcon size={18} aria-hidden />
          )}
          {change.text}
        </p>
      )}
      {props.children && <div className="mt-2 text-ink-2">{props.children}</div>}
    </section>
  );
}

function Numbers({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  const { t } = useTranslation();
  return (
    <details className="mt-3">
      <summary className="min-h-11 py-2.5 text-brand-ink underline">{t('staff.showTable')}</summary>
      <div className="max-h-72 overflow-auto">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" className="pe-8 text-start font-medium">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j} className="tabular pe-8">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Une personne par patient : ceux qui sont venus, puis ceux qu'on a attendus. */
function DayPeople({ day }: { day: PracticeStats['days'][number] }) {
  const { t } = useTranslation();
  const people = [
    ...Array<string>(day.served).fill('text-came'),
    ...Array<string>(day.absent).fill('text-missed'),
  ];
  const facts = [
    ['report.came', String(day.served)],
    ['report.missed', String(day.absent)],
    ['report.warned', String(day.cancelled)],
    [
      'report.waited',
      day.average_wait_minutes === null
        ? t('common.unknown')
        : t('common.min', { count: day.average_wait_minutes }),
    ],
  ] as const;
  return (
    <div className="mt-4 rounded-sheet bg-ground p-4 sm:p-5" aria-live="polite">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h3 className="text-xl first-letter:uppercase">{longDate(`${day.day}T12:00:00+01:00`)}</h3>
        <dl className="flex flex-wrap gap-x-7 gap-y-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-ink-2">{t(label)}</dt>
              <dd className="tabular text-lg font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div key={day.day} className="mt-3 flex flex-wrap gap-1" aria-hidden>
        {people.map((color, i) => (
          <span key={i} className={cx('pop', color)} style={{ animationDelay: `${i * 28}ms` }}>
            <UserIcon size={24} weight={color === 'text-came' ? 'fill' : 'regular'} />
          </span>
        ))}
      </div>
    </div>
  );
}

/** Une colonne par journée travaillée. On en touche une : la journée s'ouvre dessous. */
export function DaysChart({ days }: { days: PracticeStats['days'] }) {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState<number | null>(null);
  const [chosen, setChosen] = useState(() =>
    // La dernière journée où quelqu'un est venu : celle du matin même est encore vide.
    days.findLastIndex((d) => d.served + d.absent > 0),
  );
  const peak = Math.max(1, ...days.map((d) => d.served + d.absent));
  const step = peak > 40 ? 20 : peak > 8 ? 10 : 4;
  const top = Math.ceil(peak / step) * step;
  const every = Math.ceil(days.length / 10);
  const open = days[chosen] ?? days.at(-1);
  const line = (d: PracticeStats['days'][number]) =>
    t('report.dayLine', { day: shortDate(d.day), came: d.served, missed: d.absent });
  return (
    <>
      <p className="mb-9 flex flex-wrap gap-x-5">
        {(
          [
            ['bg-came', 'report.came'],
            ['bg-missed', 'report.missed'],
          ] as const
        ).map(([color, label]) => (
          <span key={label} className="inline-flex items-center gap-2">
            <span className={cx('size-3 rounded-[3px]', color)} aria-hidden />
            {t(label)}
          </span>
        ))}
        <span className="text-ink-2">{t('report.pickDay')}</span>
      </p>
      <div dir="ltr" className="flex gap-3">
        <div className="tabular flex h-56 flex-col justify-between text-end text-sm text-ink-2">
          <span className="-translate-y-1/2">{top}</span>
          <span>{top / 2}</span>
          <span className="translate-y-1/2">0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="relative flex h-56 items-end border-b border-ink-2"
            onPointerLeave={() => setHovered(null)}
          >
            <span className="absolute inset-x-0 top-0 h-px bg-line" aria-hidden />
            <span className="absolute inset-x-0 top-1/2 h-px bg-line" aria-hidden />
            {days.map((d, i) => {
              const total = d.served + d.absent;
              const height = `${(total / top) * 100}%`;
              return (
                <button
                  key={d.day}
                  type="button"
                  aria-label={line(d)}
                  aria-pressed={d === open}
                  onPointerEnter={() => setHovered(i)}
                  onFocus={() => setHovered(i)}
                  onBlur={() => setHovered(null)}
                  onClick={() => setChosen(i)}
                  className={cx(
                    'group relative flex h-full min-w-0 flex-1 items-end justify-center rounded-t-control',
                    d === open && 'bg-tint',
                  )}
                >
                  <span
                    className="grow-up flex w-3/5 max-w-7 flex-col gap-0.5 overflow-hidden rounded-t-[5px] transition-[width,filter] duration-300 group-hover:w-4/5 group-hover:brightness-110 group-focus-visible:w-4/5"
                    style={{
                      height,
                      animationDelay: `${Math.round((i / days.length) * 550)}ms`,
                    }}
                  >
                    {d.absent > 0 && <span className="bg-missed" style={{ flexGrow: d.absent }} />}
                    {d.served > 0 && <span className="bg-came" style={{ flexGrow: d.served }} />}
                  </span>
                  {hovered === i && (
                    <span
                      className={cx(
                        'arrive pointer-events-none absolute z-10 mb-1.5 rounded-control bg-night px-3 py-1.5 text-sm whitespace-nowrap text-on-night',
                        i < days.length / 4 ? 'start-0' : i > (days.length * 3) / 4 && 'end-0',
                      )}
                      style={{ bottom: height }}
                      dir="auto"
                      aria-hidden
                    >
                      {line(d)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex text-sm text-ink-2" aria-hidden>
            {days.map((d, i) => (
              <span key={d.day} className="relative h-6 min-w-0 flex-1">
                {i % every === 0 && (
                  <span
                    className={cx(
                      'absolute start-1/2 -translate-x-1/2 whitespace-nowrap',
                      i % (every * 3) !== 0 && 'max-sm:hidden',
                    )}
                  >
                    {shortDate(d.day)}
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>
      {open && <DayPeople day={open} />}
      <Numbers
        columns={['staff.day', 'report.came', 'report.missed', 'report.warned'].map((c) => t(c))}
        rows={days.map((d) => [shortDate(d.day), d.served, d.absent, d.cancelled])}
      />
    </>
  );
}

const WEEK = [6, 0, 1, 2, 3, 4, 5]; // la semaine commence le dimanche

/** Le jour et l'heure à Alger, pour montrer « maintenant » dans la grille. */
function algiersNow() {
  const at = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Algiers' }));
  return { weekday: (at.getDay() + 6) % 7, hour: at.getHours() };
}

const LEVELS = ['calm', 'medium', 'full'] as const;
const SHADE = [18, 40, 68];
const levelOf = (value: number, peak: number) =>
  value < 0.5 ? null : value > peak * 0.7 ? 2 : value > peak * 0.35 ? 1 : 0;

/** Jour par heure, en trois niveaux : calme, moyen, chargé. Le mot est écrit dans la case. */
function BusyGrid({ hours }: { hours: PracticeStats['busy_hours'] }) {
  const { t } = useTranslation();
  const at = new Map(hours.map((h) => [`${h.weekday}-${h.hour}`, h.average]));
  const peak = Math.max(...hours.map((h) => h.average));
  // Une heure où presque personne ne vient n'apprend rien : pas de colonne.
  const columns = [...new Set(hours.filter((h) => h.average >= 0.5).map((h) => h.hour))].sort(
    (a, b) => a - b,
  );
  const rows = WEEK.filter((d) => hours.some((h) => h.weekday === d));
  const now = algiersNow();
  const nowShown = rows.includes(now.weekday) && columns.includes(now.hour);
  return (
    <>
      <div
        className="overflow-x-auto"
        dir="ltr"
        tabIndex={0}
        role="group"
        aria-label={t('report.whenBusy')}
      >
        <table className="w-full table-fixed border-separate border-spacing-0.5 text-center">
          <thead>
            <tr>
              <td className="w-14" />
              {columns.map((h) => (
                <th key={h} scope="col" className="tabular text-sm font-normal text-ink-2">
                  {t('report.hour', { hour: h })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d, row) => (
              <tr key={d}>
                <th scope="row" className="text-start font-normal">
                  {weekday(d)}
                </th>
                {columns.map((h) => {
                  const value = at.get(`${d}-${h}`) ?? 0;
                  const level = levelOf(value, peak);
                  return (
                    <td
                      key={h}
                      title={`${weekday(d, 'long')} ${t('report.hour', { hour: h })} : ${t('report.arrivals', { count: value })}`}
                      style={{
                        animationDelay: `${(row + columns.indexOf(h)) * 45}ms`,
                        background: `color-mix(in oklab, var(--chart-came) ${level === null ? 0 : SHADE[level]}%, var(--ground))`,
                      }}
                      className={cx(
                        'pop h-11 rounded-[6px] text-sm transition-[scale] hover:scale-108',
                        level === 2 && 'font-medium',
                        d === now.weekday && h === now.hour && 'ring-3 ring-ink',
                      )}
                    >
                      {level !== null && t(`report.${LEVELS[level]!}`)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {nowShown && (
        <p className="mt-2 flex items-center gap-2 text-sm">
          <span className="size-3.5 rounded-[4px] ring-3 ring-ink ring-inset" aria-hidden />
          {t('inbox.now')}
        </p>
      )}
    </>
  );
}

/** Les heures chargées qui se suivent, autour de la plus forte. */
function busiestSpell(hours: PracticeStats['busy_hours']) {
  const top = hours.reduce<(typeof hours)[number] | null>(
    (best, h) => (!best || h.average > best.average ? h : best),
    null,
  );
  if (!top) return null;
  const busy = (hour: number) =>
    hours.some(
      (h) => h.weekday === top.weekday && h.hour === hour && h.average >= top.average * 0.75,
    );
  let [from, to] = [top.hour, top.hour];
  while (busy(from - 1)) from--;
  while (busy(to + 1)) to++;
  return { weekday: top.weekday, from, to: to + 1 };
}

/** Durée prévue et durée réelle, sur la même règle. */
export function Durations({ motifs }: { motifs: PracticeStats['motifs'] }) {
  const { t } = useTranslation();
  const known = motifs.filter((m) => m.real_minutes !== null && m.planned_minutes !== null);
  const top = Math.max(...known.flatMap((m) => [m.real_minutes!, m.planned_minutes!]), 1);
  return (
    <ul className="space-y-5">
      {known.map((m, i) => {
        const gap = m.real_minutes! - m.planned_minutes!;
        return (
          <li key={m.motif}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="text-lg font-medium">{t(`motif.${m.motif}`)}</span>
              <span className="text-sm text-ink-2">{t('patients.came', { count: m.served })}</span>
            </p>
            {(
              [
                ['report.planned', m.planned_minutes!, 'bg-ink-2'],
                ['report.real', m.real_minutes!, 'bg-came'],
              ] as const
            ).map(([label, value, color]) => (
              <p key={label} className="mt-1 grid grid-cols-[4.5rem_1fr] items-center gap-2">
                <span>{t(label)}</span>
                <span className="flex items-center gap-2">
                  <span
                    className={cx('grow-along h-4 rounded-e-[4px]', color)}
                    style={{ width: `${(value / top) * 78}%`, animationDelay: `${i * 110}ms` }}
                    aria-hidden
                  />
                  <span className="tabular whitespace-nowrap">
                    {t('common.min', { count: value })}
                  </span>
                </span>
              </p>
            ))}
            <p className="mt-1 text-ink-2">
              {Math.abs(gap) < 3
                ? t('report.fits')
                : t(gap > 0 ? 'report.tooShort' : 'report.tooLong', { count: Math.abs(gap) })}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

const percent = (n: number) => `${Math.round(n * 100)} %`;

/** Le conseil le plus utile, un seul, avec le chiffre qui le justifie. */
function advice(data: PracticeStats, t: ReturnType<typeof useTranslation>['t']) {
  const slow = slowMotif(data.motifs);
  if (slow)
    return t('report.adviceDuration', {
      motif: t(`motif.${slow.motif}`).toLowerCase(),
      count: slow.real_minutes!,
    });
  const { absence_rate: rate, average_wait_minutes: wait } = data.now;
  if (rate !== null && rate >= 0.12) return t('report.adviceAbsent', { rate: percent(rate) });
  if (wait !== null && wait >= 30) return t('report.adviceWait', { count: wait });
  return t('report.adviceFine');
}

/** Le titre, et la période à droite. */
export function useReport() {
  const { t } = useTranslation();
  const [length, setLength] = useState<'7' | '30' | '90'>('30');
  const load = useCallback(() => api.staff.stats(Number(length)), [length]);
  const poll = usePoll(load, 60_000, length);
  const head = (title: string) => (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl">{title}</h1>
        <p className="text-lg text-ink-2">{t('report.intro')}</p>
      </div>
      <div className="w-full sm:w-96">
        <Pick
          raised
          label={t('report.period')}
          value={length}
          onChange={setLength}
          options={[
            { value: '7', label: t('report.days', { count: 7 }) },
            { value: '30', label: t('report.days', { count: 30 }) },
            { value: '90', label: t('report.days', { count: 90 }) },
          ]}
        />
      </div>
    </div>
  );
  return { ...poll, head };
}

/** Un seul conseil, avec le chiffre qui le justifie. */
export const Advice = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-3 rounded-sheet bg-night px-6 py-5 text-lg text-on-night">
    <LightbulbIcon size={28} weight="fill" className="shrink-0 text-mint" aria-hidden />
    {children}
  </p>
);

/** Une durée plus longue que prévu, sur assez de visites pour compter. */
export const slowMotif = (motifs: PracticeStats['motifs']) =>
  motifs
    .filter((m) => m.served >= 5 && m.real_minutes! - m.planned_minutes! >= 3)
    .sort((a, b) => b.served - a.served)[0];

export function ReportPage() {
  const { t } = useTranslation();
  const text = useErrorText();
  const { data, error, refresh, head } = useReport();

  const difference = (key: keyof Totals, upIsGood: boolean, unit: 'patients' | 'min') => {
    const [now, before] = [data!.now[key], data!.before[key]];
    // Deux périodes de tailles trop différentes ne se comparent pas.
    const alike = data!.before.days >= data!.now.days * 0.7;
    if (now === null || before === null || !alike) return null;
    const by = now - before;
    return {
      by,
      good: by > 0 === upIsGood,
      text: t(`report.${by > 0 ? 'more' : 'less'}.${unit}`, { count: Math.abs(by) }),
    };
  };
  const busiest = data && busiestSpell(data.busy_hours);
  const rate = { now: data?.now.absence_rate ?? null, before: data?.before.absence_rate ?? null };
  const known = data ? data.new_patients + data.returning_patients : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {head(t('report.title'))}
      {!data && (error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />)}
      {data && data.now.days === 0 && (
        <Empty title={t('report.empty')} help={t('report.emptyHelp')} />
      )}
      {data && data.now.days > 0 && (
        <>
          <Advice>{advice(data, t)}</Advice>
          <div className={cx(PANEL, 'grid md:grid-cols-2 xl:grid-cols-4')}>
            <Answer
              question={t('report.howMany')}
              value={data.now.served}
              change={difference('served', true, 'patients')}
            >
              {t('report.perDay', { count: Math.round(data.now.served / data.now.days) })}
            </Answer>
            <Answer
              question={t('report.howLong')}
              value={data.now.average_wait_minutes}
              write={(count) => t('common.min', { count })}
              change={difference('average_wait_minutes', false, 'min')}
            >
              {t('report.howLongHelp')}
            </Answer>
            <Answer
              question={t('report.whoMissed')}
              value={rate.now === null ? null : Math.round(rate.now * 100)}
              write={(n) => `${n} %`}
              change={
                rate.now === null ||
                rate.before === null ||
                data.before.days < data.now.days * 0.7 ||
                percent(rate.now) === percent(rate.before)
                  ? null
                  : {
                      by: rate.now - rate.before,
                      good: rate.now < rate.before,
                      text: t(rate.now < rate.before ? 'report.rateDown' : 'report.rateUp', {
                        rate: percent(rate.before),
                      }),
                    }
              }
            >
              {t('report.missedHelp', { count: data.now.absent, warned: data.now.cancelled })}
            </Answer>
            <Answer question={t('report.newOnes')} value={known ? data.new_patients : null}>
              {t('report.returning', { count: data.returning_patients })}
            </Answer>
          </div>
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[1.35fr_1fr]">
            <section className={cx(PANEL, 'p-6')}>
              <h2 className="text-xl">{t('report.whenBusy')}</h2>
              {busiest ? (
                <>
                  <p className="mb-4 text-lg">
                    {t('report.busiest', {
                      day: weekday(busiest.weekday, 'long'),
                      from: t('report.hour', { hour: busiest.from }),
                      to: t('report.hour', { hour: busiest.to }),
                    })}
                    <span className="block text-sm text-ink-2">{t('report.busyHelp')}</span>
                  </p>
                  <BusyGrid hours={data.busy_hours} />
                </>
              ) : (
                <p className="text-ink-2">{t('staff.noData')}</p>
              )}
            </section>
            <section className={cx(PANEL, 'p-6')}>
              <h2 className="text-xl">{t('report.durations')}</h2>
              <p className="mb-4 text-ink-2">{t('report.durationsHelp')}</p>
              <Durations motifs={data.motifs} />
            </section>
          </div>
          <section className={cx(PANEL, 'p-6')}>
            <h2 className="mb-3 text-xl">{t('report.dayByDay')}</h2>
            <DaysChart days={data.days} />
          </section>
        </>
      )}
    </div>
  );
}
