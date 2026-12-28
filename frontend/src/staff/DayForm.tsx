// Ouvrir la journée : le premier geste du matin. Tout ce que le cabinet sait déjà
// sert à calculer les heures, et on voit tout de suite ce que chaque choix change.
import {
  BabyCarriageIcon,
  BusIcon,
  CalendarBlankIcon,
  CarProfileIcon,
  CloudFogIcon,
  CloudIcon,
  CloudLightningIcon,
  CloudRainIcon,
  ConfettiIcon,
  DropSlashIcon,
  LightningSlashIcon,
  MoonStarsIcon,
  PlugsIcon,
  ProhibitIcon,
  SnowflakeIcon,
  StudentIcon,
  SunIcon,
  ThermometerHotIcon,
  TornadoIcon,
  UserIcon,
  UsersIcon,
  UsersFourIcon,
  UsersThreeIcon,
  VirusIcon,
  WarningIcon,
  WifiSlashIcon,
  WindIcon,
  WrenchIcon,
  CheckIcon,
  type Icon,
} from '@phosphor-icons/react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  api,
  type Conditions,
  type Day,
  type DayAdvice,
  type StaffMember,
  type Week,
} from '../api/client';
import { clock, isWeekend, longDate, today, todayAt } from '../lib/time';
import { changesOnly } from '../lib/changes';
import { useAction } from '../lib/useAction';
import { Button, Check, cx, Field, Input, Message, Select, TextArea } from '../ui';
import { PANEL } from './parts';

type Option = [value: string, icon: Icon, tone: string];
/** Chaque critère, ses choix, un dessin et une couleur. L'ordre est celui de l'écran. */
export const CRITERIA: { key: keyof Conditions; options: Option[] }[] = [
  {
    key: 'weather',
    options: [
      ['SOLEIL', SunIcon, 'sun'],
      ['NUAGES', CloudIcon, 'DENTS'],
      ['PLUIE', CloudRainIcon, 'sky'],
      ['ORAGE', CloudLightningIcon, 'alert'],
      ['NEIGE', SnowflakeIcon, 'TETE'],
      ['BROUILLARD', CloudFogIcon, 'EXAMENS'],
      ['VENT', WindIcon, 'brand'],
      ['SABLE', TornadoIcon, 'VENTRE'],
      ['CANICULE', ThermometerHotIcon, 'alert'],
    ],
  },
  {
    key: 'roads',
    options: [
      ['FLUIDES', CarProfileIcon, 'leaf'],
      ['CHARGEES', WarningIcon, 'sun'],
      ['COUPEES', ProhibitIcon, 'alert'],
    ],
  },
  {
    key: 'transport',
    options: [
      ['NORMAUX', BusIcon, 'leaf'],
      ['PERTURBES', WarningIcon, 'sun'],
      ['GREVE', ProhibitIcon, 'alert'],
    ],
  },
  {
    key: 'period',
    options: [
      ['NORMALE', CalendarBlankIcon, 'brand'],
      ['RAMADAN', MoonStarsIcon, 'TETE'],
      ['VACANCES', BabyCarriageIcon, 'FEMME_ENFANT'],
      ['RENTREE', StudentIcon, 'VENTRE'],
      ['FERIE', ConfettiIcon, 'leaf'],
    ],
  },
  {
    key: 'crowd',
    options: [
      ['CALME', UserIcon, 'leaf'],
      ['NORMALE', UsersIcon, 'brand'],
      ['MARCHE', UsersFourIcon, 'sun'],
      ['EPIDEMIE', VirusIcon, 'alert'],
    ],
  },
  {
    key: 'team',
    options: [
      ['COMPLETE', UsersThreeIcon, 'leaf'],
      ['REDUITE', UserIcon, 'sun'],
    ],
  },
  {
    key: 'equipment',
    options: [
      ['NORMAL', CheckIcon, 'leaf'],
      ['ELECTRICITE', LightningSlashIcon, 'alert'],
      ['EAU', DropSlashIcon, 'sky'],
      ['INTERNET', WifiSlashIcon, 'sun'],
      ['APPAREIL', WrenchIcon, 'VENTRE'],
    ],
  },
];
export const conditionLook = (key: keyof Conditions, value: string) =>
  CRITERIA.find((c) => c.key === key)?.options.find(([v]) => v === value) ??
  (['', PlugsIcon, 'mute'] as Option);

function Tiles(props: {
  criterion: keyof Conditions;
  value: string;
  suggested?: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const { criterion, value, suggested, onChange } = props;
  const { options } = CRITERIA.find((c) => c.key === criterion)!;
  return (
    <div>
      <h3 className="mb-2 flex flex-wrap items-baseline gap-x-3">
        {t(`day.${criterion}.title`)}
        {suggested && suggested !== value && (
          <button
            type="button"
            onClick={() => onChange(suggested)}
            className="min-h-11 text-sm font-normal text-brand-ink underline"
          >
            {t('day.suggested', { value: t(`day.${criterion}.${suggested}`) })}
          </button>
        )}
      </h3>
      <div
        role="group"
        aria-label={t(`day.${criterion}.title`)}
        className="grid grid-cols-[repeat(auto-fill,minmax(9.75rem,1fr))] gap-2"
      >
        {options.map(([option, Shape, tone]) => {
          const on = value === option;
          return (
            <button
              key={option}
              type="button"
              data-tone={tone}
              aria-pressed={on}
              onClick={() => onChange(option)}
              className={cx(
                'flex min-h-12 items-center gap-2 rounded-control px-3 text-start leading-tight font-medium',
                on
                  ? 'bg-tone text-on-tone'
                  : 'bg-tone-soft text-tone-ink hover:outline-2 hover:outline-tone',
              )}
            >
              <Shape size={26} weight={on ? 'fill' : 'regular'} className="shrink-0" aria-hidden />
              <span className="flex-1">{t(`day.${criterion}.${option}`)}</span>
              {on && <CheckIcon size={18} weight="bold" className="shrink-0" aria-hidden />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Group({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <section className={cx(PANEL, 'space-y-4 p-5')}>
      <div>
        <h2 className="text-xl">{title}</h2>
        {help && <p className="text-ink-2">{help}</p>}
      </div>
      {children}
    </section>
  );
}

const START: Conditions = {
  weather: 'NUAGES',
  transport: 'NORMAUX',
  roads: 'FLUIDES',
  period: 'NORMALE',
  crowd: 'NORMALE',
  team: 'COMPLETE',
  equipment: 'NORMAL',
};

const now = () => clock(new Date().toISOString());
const later = (time: string, minutes: number) => {
  const [h = 0, m = 0] = time.split(':').map(Number);
  const total = Math.min(23 * 60 + 55, h * 60 + m + minutes);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

export function DayForm(props: {
  /** Vide : une nouvelle journée. Sinon, on modifie celle-ci. */
  day?: Day;
  doctors: StaffMember[];
  onDone: (day: Day) => Promise<void> | void;
}) {
  const { t } = useTranslation();
  const { day, doctors } = props;
  const { run, busy, error } = useAction();
  const [doctorId, setDoctorId] = useState(day?.doctor.id ?? doctors[0]?.id);
  const [start, setStart] = useState(() =>
    day ? clock(day.starts_at) : now() < '08:00' ? '08:00' : now(),
  );
  const [end, setEnd] = useState(() =>
    day ? (day.ends_at ? clock(day.ends_at) : '') : now() < '14:30' ? '16:30' : later(now(), 120),
  );
  const [pause, setPause] = useState(() => ({
    on: Boolean(day?.pause_at),
    at: day?.pause_at ? clock(day.pause_at) : '12:30',
    minutes: day?.pause_minutes ?? 45,
  }));
  const [seats, setSeats] = useState(day?.seats ? String(day.seats) : '');
  const [note, setNote] = useState(day?.note ?? '');
  const [chosen, setChosen] = useState<Partial<Conditions>>(day?.conditions ?? {});
  // Une valeur tapée à la main reste ; sinon elle suit le conseil.
  const [own, setOwn] = useState<Record<string, string>>(
    day
      ? {
          control: String(day.control_minutes),
          consultation: String(day.consultation_minutes),
          max: String(day.max_tickets),
        }
      : {},
  );
  const [emergency, setEmergency] = useState(String(day?.emergency_minutes ?? 20));
  const [advice, setAdvice] = useState<DayAdvice | null>(null);
  const [bad, setBad] = useState(false);
  const [week, setWeek] = useState<Week | null>(null);
  const isNew = !day;
  const [late, setLate] = useState(false);

  // Le programme de la semaine remplit les heures : la secrétaire vérifie, puis ouvre.
  useEffect(() => {
    if (!isNew || !doctorId) return;
    let stale = false;
    api.staff.week(doctorId).then(
      (found) => {
        if (stale) return;
        setWeek(found);
        const planned = found.days[0];
        if (!planned?.starts_at) return;
        const over = planned.ends_at !== null && Date.parse(planned.ends_at) <= Date.now();
        setLate(over);
        // Le programme est passé : on garde « maintenant » et deux heures, au lieu d'heures mortes.
        if (over) {
          setStart(now());
          setEnd(later(now(), 120));
          return setPause((p) => ({ ...p, on: false }));
        }
        setStart(clock(planned.starts_at));
        setEnd(planned.ends_at ? clock(planned.ends_at) : '');
        const usual = found.hours.find(
          (h) => h.weekday === (new Date(today()).getUTCDay() + 6) % 7,
        );
        if (usual?.pause_at)
          setPause({
            on: true,
            at: usual.pause_at.slice(0, 5),
            minutes: usual.pause_minutes ?? 45,
          });
        else setPause((p) => ({ ...p, on: false }));
      },
      () => {}, // sans programme, elle remplit elle-même
    );
    return () => {
      stale = true;
    };
  }, [isNew, doctorId]);
  const booked = week?.days[0]?.booked ?? 0;
  const forbidden = isNew && isWeekend(today()) && week !== null && !week.days[0]?.starts_at;

  // La météo et la période viennent du serveur ; tout le reste part de « normal ».
  const conditions: Conditions = { ...START, ...advice?.suggested, ...chosen };
  const asked = JSON.stringify({
    doctor_id: doctorId,
    starts_at: todayAt(start || '08:00'),
    ends_at: end > start ? todayAt(end) : null,
    pause_minutes: pause.on ? pause.minutes || 0 : 0,
    conditions: advice || day ? conditions : null,
  });
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      api.staff.dayAdvice(JSON.parse(asked) as Parameters<typeof api.staff.dayAdvice>[0]).then(
        (found) => !stale && setAdvice(found),
        () => {}, // sans conseil, la journée s'ouvre quand même
      );
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked]);

  const control = own.control ?? String(advice?.control_minutes ?? 10);
  const consultation = own.consultation ?? String(advice?.consultation_minutes ?? 20);
  const max = own.max ?? String(advice?.max_tickets ?? 40);

  const shared = {
    ends_at: end ? todayAt(end) : null,
    pause_at: pause.on ? todayAt(pause.at) : null,
    pause_minutes: pause.on ? pause.minutes : null,
    seats: seats ? Number(seats) : null,
    note: note.trim() || null,
    conditions,
    control_minutes: Number(control),
    consultation_minutes: Number(consultation),
    emergency_minutes: Number(emergency),
    max_tickets: Number(max),
  };
  const [opened] = useState(shared);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const wrong = Boolean(end && end <= start);
    setBad(wrong);
    if (wrong) return;
    void run('save', async () => {
      await props.onDone(
        day
          ? (await api.staff.updateDay(day.id, changesOnly(opened, shared))).day
          : await api.staff.openDay({
              ...shared,
              doctor_id: doctorId ?? null,
              starts_at: todayAt(start),
            }),
      );
    });
  };

  const timeField = (label: string, value: string, set: (v: string) => void, required = false) => (
    <Field label={t(label)}>
      {(p) => (
        <Input
          {...p}
          type="time"
          dir="ltr"
          required={required}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </Field>
  );
  const numberField = (
    label: string,
    value: string,
    set: (v: string) => void,
    limits: [number, number],
    hint?: string,
    optional = false,
  ) => (
    <Field label={t(label)} hint={hint} optional={optional}>
      {(p) => (
        <Input
          {...p}
          type="number"
          inputMode="numeric"
          dir="ltr"
          required={!optional}
          min={limits[0]}
          max={limits[1]}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </Field>
  );
  const pick = (key: keyof Conditions) => (
    <Tiles
      criterion={key}
      // Sans relevé, rien n'est coché d'avance : ce serait inventer la météo.
      value={
        key === 'weather' && !day && !chosen.weather && !advice?.weather ? '' : conditions[key]!
      }
      suggested={key === 'weather' || key === 'period' ? advice?.suggested[key] : undefined}
      onChange={(value) => setChosen({ ...chosen, [key]: value })}
    />
  );
  const sum = (list?: { percent: number }[]) =>
    Math.round(((list ?? []).reduce((f, e) => f * (1 + e.percent / 100), 1) - 1) * 100);

  return (
    <form
      onSubmit={submit}
      className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div className="space-y-5">
        {forbidden && (
          <Message tone="you">
            {t('errors.WEEKEND_CLOSED')}{' '}
            <Link to="/semaine" className="font-medium underline">
              {t('week.goTo')}
            </Link>
          </Message>
        )}
        {week?.hours.length === 0 && !forbidden && (
          <Message tone="you">
            {t('week.none')}{' '}
            <Link to="/semaine" className="font-medium underline">
              {t('week.goTo')}
            </Link>
          </Message>
        )}
        {late && <Message tone="you">{t('day.late')}</Message>}
        <Group title={t('day.when')}>
          {!day && doctors.length > 1 && (
            <Field label={t('staff.doctor')}>
              {(p) => (
                <Select
                  {...p}
                  value={doctorId}
                  onChange={(e) => {
                    setDoctorId(Number(e.target.value));
                    setOwn({});
                  }}
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.full_name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            {!day && timeField('day.start', start, setStart, true)}
            {timeField('day.end', end, setEnd, true)}
            {numberField('day.seats', seats, setSeats, [1, 200], t('day.seatsHint'), true)}
          </div>
          {bad && <Message tone="error">{t('day.badEnd')}</Message>}
          <div className="flex flex-wrap items-end gap-4">
            <Check
              label={t('day.pause')}
              checked={pause.on}
              onChange={(on) => setPause({ ...pause, on })}
            />
            {pause.on && (
              <>
                {timeField('day.pauseAt', pause.at, (at) => setPause({ ...pause, at }), true)}
                {numberField(
                  'day.pauseMinutes',
                  String(pause.minutes || ''),
                  (v) => setPause({ ...pause, minutes: Number(v) }),
                  [5, 180],
                )}
              </>
            )}
          </div>
        </Group>
        <Group title={t('day.numbers')} help={t('day.numbersHelp')}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {numberField(
              'staff.durControl',
              control,
              (v) => setOwn({ ...own, control: v }),
              [5, 120],
            )}
            {numberField(
              'staff.durConsult',
              consultation,
              (v) => setOwn({ ...own, consultation: v }),
              [5, 120],
            )}
            {numberField('staff.durUrgence', emergency, setEmergency, [5, 120])}
            {numberField('staff.maxTickets', max, (v) => setOwn({ ...own, max: v }), [1, 200])}
          </div>
          <Field label={t('day.note')} hint={t('day.noteHint')} optional>
            {(p) => (
              <TextArea
                {...p}
                dir="auto"
                rows={2}
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </Group>
        <Group title={t('day.outside')} help={t('day.outsideHelp')}>
          {pick('weather')}
          <div className="grid gap-5 lg:grid-cols-2">
            {pick('roads')}
            {pick('transport')}
          </div>
        </Group>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Group title={t('day.today')}>
            {pick('period')}
            {pick('crowd')}
          </Group>
          <Group title={t('day.inside')} help={t('day.insideHelp')}>
            {pick('team')}
            {pick('equipment')}
          </Group>
        </div>
      </div>

      <aside className="rounded-sheet bg-night p-6 text-on-night xl:sticky xl:top-5">
        <p className="text-on-night-2">{longDate(day?.starts_at ?? new Date().toISOString())}</p>
        <h2 className="mb-4 text-xl">{t('day.result')}</h2>
        {booked > 0 && (
          <p className="mb-4 rounded-control bg-night-2 px-3 py-2 font-medium">
            {t('week.alreadyToday', { count: booked })}
          </p>
        )}
        <p className="tabular text-4xl font-medium">{advice?.max_tickets ?? max}</p>
        <p className="mb-5">{t(advice?.max_tickets ? 'day.capacity' : 'day.capacityNoEnd')}</p>
        <dl className="space-y-3">
          <div>
            <dt className="text-on-night-2">{t('day.realWeather')}</dt>
            <dd>
              {advice?.weather
                ? t('day.weatherNow', {
                    sky: t(`day.weather.${advice.weather.weather}`),
                    degrees: Math.round(advice.weather.temperature),
                    mm: advice.weather.rain_mm,
                  })
                : t('staff.noWeather')}
            </dd>
          </div>
          {(
            [
              ['day.travel', advice?.travel_effects],
              ['day.durations', advice?.duration_effects],
            ] as const
          ).map(([label, list]) => (
            <div key={label}>
              <dt className="text-on-night-2">{t(label)}</dt>
              <dd>
                {list?.length ? (
                  <>
                    <span className="text-xl font-medium">
                      {t('day.longer', { percent: sum(list) })}
                    </span>
                    <span className="block">
                      {list.map((e) => t(`patient.slow.${e.code}`)).join(t('common.sep'))}
                    </span>
                  </>
                ) : (
                  t('day.normal')
                )}
              </dd>
            </div>
          ))}
        </dl>
        {error && (
          <div className="mt-4">
            <Message tone="error">{error}</Message>
          </div>
        )}
        <Button
          type="submit"
          look="light"
          size="large"
          className="mt-6 w-full"
          busy={busy === 'save'}
          disabled={forbidden}
        >
          {t(day ? 'day.save' : 'staff.open')}
        </Button>
        <p className="mt-3 text-sm text-on-night-2">{t(day ? 'day.saveHelp' : 'day.openHelp')}</p>
      </aside>
    </form>
  );
}
