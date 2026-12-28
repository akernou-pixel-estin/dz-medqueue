import {
  MagnifyingGlassIcon,
  MapTrifoldIcon,
  NavigationArrowIcon,
  SealCheckIcon,
  UserIcon,
  XIcon,
} from '@phosphor-icons/react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { api, type Doctor, type PatientTicket, type Specialty, type Wilaya } from '../api/client';
import { useSession } from '../auth/session';
import { placeName, specialtyName } from '../i18n';
import { plain } from '../lib/text';
import { dayOf, today } from '../lib/time';
import { useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import { BackButton, Button, cx, Empty, Loading, LoadError, Message, Select } from '../ui';
import { PhoneLink } from '../ui/PhoneLink';
import { Avatar } from '../ui/Avatar';
import { ChosenHour } from '../ui/HourPicker';
import type { Point } from '../ui/PointMap';
import { FAMILIES, FamilyIcon } from '../ui/tones';

// La carte pèse plus que le reste de l'écran : elle ne vient que si on la demande.
const DoctorMap = lazy(() => import('./DoctorMap'));

/** Tout ce qu'on peut chercher sur un médecin, dans les trois langues. */
const searchable = ({ full_name, practice, specialty }: Doctor) =>
  plain(
    [
      full_name,
      practice.name,
      practice.address,
      practice.commune.name_fr,
      practice.commune.name_ar,
      specialty && `${specialty.name_fr} ${specialty.name_ar} ${specialtyName(specialty)}`,
    ].join(' '),
  );

function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const isAvailable = (d: Doctor) => d.published && !d.is_full;
const isToday = (d: Doctor) => d.next_slot_at !== null && dayOf(d.next_slot_at) === today();
const ACTION =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-button px-3 font-medium';

/** Un médecin. La bande de couleur est celle de sa famille de spécialités. */
function DoctorCard(props: { doctor: Doctor; here: Point | null; mine?: PatientTicket }) {
  const { doctor, here, mine } = props;
  const { t } = useTranslation();
  const { practice, specialty } = doctor;
  const available = isAvailable(doctor);
  const seats = Math.min(doctor.waiting_count, 8);
  return (
    <li data-tone={specialty?.family} className="@container overflow-hidden rounded-sheet bg-sheet">
      <p className="flex items-center gap-2 bg-tone px-4 py-1.5 font-medium text-on-tone">
        <FamilyIcon family={specialty?.family} code={specialty?.code} size={20} />
        <span className="flex-1">{specialty && specialtyName(specialty)}</span>
        {here && (
          <span className="tabular">
            {t('patient.km', { km: distance(here, practice).toFixed(1) })}
          </span>
        )}
      </p>
      <div className="p-4">
        <div className="flex gap-3">
          <Avatar
            id={doctor.id}
            name={doctor.full_name}
            photoAt={doctor.photo_at}
            tone={specialty?.family}
          />
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-1.5 text-lg">
              {doctor.full_name}
              {doctor.verified && (
                <SealCheckIcon
                  size={20}
                  weight="fill"
                  className="shrink-0 text-tone-ink"
                  aria-label={t('profile.verified')}
                />
              )}
            </h2>
            <p>{practice.name}</p>
            <p className="text-ink-2">
              <bdi>{practice.address}</bdi>
              {t('common.sep')}
              {placeName(practice.commune)}
            </p>
          </div>
        </div>
        <div
          className={cx(
            'mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-control px-3 py-2',
            available ? 'bg-tone-soft' : 'bg-ground text-ink-2',
          )}
        >
          {available ? (
            <>
              <span className="flex-1 font-medium">
                {t(doctor.open_today ? 'patient.waiting' : 'agenda.online', {
                  count: doctor.waiting_count,
                })}
                <span className="extra mt-0.5 flex gap-0.5 text-tone-ink" aria-hidden>
                  {Array.from({ length: seats }, (_, i) => (
                    <UserIcon key={i} size={16} weight="fill" />
                  ))}
                  {doctor.waiting_count > seats && (
                    <span className="text-sm">+{doctor.waiting_count - seats}</span>
                  )}
                </span>
              </span>
              {doctor.next_slot_at && (
                <span className="text-end">
                  <span className="block text-sm">{t('agenda.nextFree')}</span>
                  <ChosenHour at={doctor.next_slot_at} className="text-lg" />
                </span>
              )}
            </>
          ) : (
            t(doctor.is_full ? 'patient.full' : 'patient.closed')
          )}
        </div>
        {doctor.note && available && (
          <p className="extra mt-2 text-sm">{t('patient.dayNote', { note: doctor.note })}</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {mine && (
            <Link to={`/tickets/${mine.id}`} className={cx(ACTION, 'glass flex-1 text-brand-ink')}>
              {t('patient.seeMine', { number: mine.number })}
            </Link>
          )}
          {doctor.published && (
            <Link
              to={`/medecins/${doctor.id}`}
              aria-label={`${t(available ? 'patient.take' : 'agenda.others')}${t('common.sep')}${doctor.full_name}`}
              className={cx(ACTION, 'glossy flex-1 bg-brand text-on-brand')}
            >
              {t(available ? 'patient.take' : 'agenda.others')}
            </Link>
          )}
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${practice.latitude},${practice.longitude}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`${t('patient.route')}${t('common.sep')}${practice.name}`}
            className={cx(
              ACTION,
              'glass text-brand-ink active:scale-[0.97]',
              !doctor.published && 'flex-1',
            )}
          >
            <NavigationArrowIcon size={20} aria-hidden />
            {t('patient.route')}
          </a>
        </div>
        {/* Deux numéros, deux couleurs : l'accueil du cabinet, et le médecin lui-même. */}
        <div className="mt-2 flex flex-wrap gap-2">
          <PhoneLink
            owner="cabinet"
            phone={practice.phone}
            name={practice.name}
            className="flex-1"
          />
          <PhoneLink
            owner="doctor"
            phone={doctor.phone}
            name={doctor.full_name}
            className="flex-1"
          />
        </div>
      </div>
    </li>
  );
}

/** Un bout de plan : vous au centre, les cabinets autour. */
function NearArt({ busy }: { busy: boolean }) {
  return (
    <svg
      viewBox="0 0 120 96"
      preserveAspectRatio="xMaxYMid slice"
      className="extra absolute inset-y-0 end-0 -z-1 h-full w-28 rtl:-scale-x-100"
      aria-hidden
    >
      <path d="M40 0Q18 48 40 96H120V0Z" fill="var(--tone-line)" />
      <path
        d="M34 66Q70 52 120 60M78 0Q70 40 84 96M36 26L120 30"
        stroke="var(--sheet)"
        strokeWidth="7"
        fill="none"
      />
      <circle
        cx="78"
        cy="56"
        r="22"
        fill="var(--mint)"
        opacity="0.35"
        className={busy ? 'ring-out' : undefined}
      />
      {busy && (
        <circle
          cx="78"
          cy="56"
          r="34"
          fill="none"
          stroke="var(--mint)"
          strokeWidth="3"
          className="ring-out"
          style={{ animationDelay: '0.7s' }}
        />
      )}
      <circle cx="78" cy="56" r="8" fill="var(--mint)" stroke="#fff" strokeWidth="3" />
      {[
        [54, 24, '#0c7a70'],
        [103, 40, '#c0304a'],
        [98, 82, '#3560b8'],
      ].map(([x, y, color]) => (
        <path
          key={x}
          d={`M${x} ${y}c-7 -8 -9 -11 -9 -14a9 9 0 0 1 18 0c0 3 -2 6 -9 14Z`}
          fill={String(color)}
          stroke="#fff"
          strokeWidth="2.5"
        />
      ))}
    </svg>
  );
}

interface Filters {
  family: string | null;
  specialty: string | null;
  wilaya: number;
  openOnly: boolean;
}
const NO_FILTER: Filters = { family: null, specialty: null, wilaya: 0, openOnly: false };

/** Les filtres, ouverts par la recherche : famille, puis spécialité, wilaya, qui reçoit. */
function FilterPanel(props: {
  specialties: Specialty[];
  wilayas: Wilaya[];
  counts: Map<string, number>;
  value: Filters;
  onChange: (value: Filters) => void;
}) {
  const { t } = useTranslation();
  const { specialties, wilayas, counts, value, onChange } = props;
  const own = specialties.filter((s) => s.family === value.family);
  return (
    <div className="space-y-4 border-t-2 border-line p-4">
      <div
        role="group"
        aria-label={t('patient.specialty')}
        className="grid grid-cols-3 gap-2 @4xl:grid-cols-9"
      >
        {Object.keys(FAMILIES).map((family) => {
          const on = value.family === family;
          return (
            <button
              key={family}
              type="button"
              data-tone={family}
              aria-pressed={on}
              onClick={() => onChange({ ...value, family: on ? null : family, specialty: null })}
              className={cx(
                'flex min-h-20 flex-col items-center justify-center gap-1 rounded-control px-1 py-2 text-center text-sm font-medium',
                on
                  ? 'bg-tone text-on-tone'
                  : 'bg-tone-soft text-tone-ink hover:outline-2 hover:outline-tone',
              )}
            >
              <FamilyIcon family={family} size={26} />
              {t(`family.${family}`)}
            </button>
          );
        })}
      </div>
      {own.length > 0 && (
        <div data-tone={value.family ?? undefined} className="flex flex-wrap gap-2">
          {own.map((s) => (
            <button
              key={s.code}
              type="button"
              aria-pressed={value.specialty === s.code}
              onClick={() =>
                onChange({ ...value, specialty: value.specialty === s.code ? null : s.code })
              }
              className={cx(
                'min-h-11 rounded-control border-2 px-3',
                value.specialty === s.code
                  ? 'border-tone bg-tone font-medium text-on-tone'
                  : 'border-tone-line hover:border-tone',
              )}
            >
              {specialtyName(s)} <span className="tabular">{counts.get(s.code) ?? 0}</span>
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <Select
          aria-label={t('auth.wilaya')}
          value={value.wilaya}
          onChange={(e) => onChange({ ...value, wilaya: Number(e.target.value) })}
        >
          <option value={0}>{t('search.allWilayas')}</option>
          {wilayas.map((w) => (
            <option key={w.code} value={w.code}>
              {`${String(w.code).padStart(2, '0')} ${placeName(w)}`}
            </option>
          ))}
        </Select>
        <button
          type="button"
          aria-pressed={value.openOnly}
          onClick={() => onChange({ ...value, openOnly: !value.openOnly })}
          data-tone="leaf"
          className={cx(
            'min-h-11 rounded-control border-2 px-3 font-medium',
            value.openOnly ? 'border-tone bg-tone text-on-tone' : 'border-ink-2/50',
          )}
        >
          {t('patient.openNow')}
        </button>
      </div>
    </div>
  );
}

export function ChooseDoctor(props: { home?: boolean; mine?: PatientTicket[] }) {
  const { home = false, mine = [] } = props;
  const { t } = useTranslation();
  const text = useErrorText();
  const name = useSession((s) => s.user?.first_name);
  const { data, error, stale, refresh } = usePoll(api.doctors, 15_000, 'doctors');
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [filters, setFilters] = useState(NO_FILTER);
  const [panel, setPanel] = useState(false);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [map, setMap] = useState(false);
  const [practice, setPractice] = useState<number | null>(null);
  const [here, setHere] = useState<Point | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [locating, setLocating] = useState<'busy' | 'failed' | null>(null);
  useEffect(() => {
    api.specialties().then(setSpecialties, () => {});
    api.wilayas().then(setWilayas, () => {});
  }, []);

  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;

  const counts = new Map<string, number>();
  for (const { specialty } of data)
    if (specialty) counts.set(specialty.code, (counts.get(specialty.code) ?? 0) + 1);
  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = data.filter((d) => {
    const about = searchable(d);
    return (
      words.every((w) => about.includes(w)) &&
      (!filters.family || d.specialty?.family === filters.family) &&
      (!filters.specialty || d.specialty?.code === filters.specialty) &&
      (!filters.wilaya || d.practice.commune.wilaya_code === filters.wilaya) &&
      (!filters.openOnly || isToday(d))
    );
  });
  const listed = found.filter((d) => practice === null || d.practice.id === practice);
  // Sans position : ceux qui reçoivent d'abord, comme l'envoie le serveur.
  if (here) listed.sort((a, b) => distance(here, a.practice) - distance(here, b.practice));
  const practices = [...new Map(found.map((d) => [d.practice.id, d])).values()].map((d) => ({
    practice: d.practice,
    open: found.some((x) => x.practice.id === d.practice.id && isAvailable(x)),
    family: d.specialty?.family,
  }));
  const active = [
    filters.family && {
      label: filters.specialty
        ? specialtyName(specialties.find((s) => s.code === filters.specialty)!)
        : t(`family.${filters.family}`),
      tone: filters.family,
      clear: { family: null, specialty: null },
    },
    filters.wilaya > 0 && {
      label: placeName(wilayas.find((w) => w.code === filters.wilaya)!),
      tone: 'brand',
      clear: { wilaya: 0 },
    },
    filters.openOnly && { label: t('patient.openNow'), tone: 'leaf', clear: { openOnly: false } },
  ].filter((x) => !!x);

  const locate = () => {
    if (here) {
      setHere(null);
      return setMap(false);
    }
    setLocating('busy');
    // La position reste dans le téléphone : elle sert seulement à trier la liste.
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setHere({ latitude: coords.latitude, longitude: coords.longitude });
        setMap(true);
        setPanel(false);
        setLocating(null);
      },
      () => setLocating('failed'),
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const showPanel = () => {
    if (panel) return;
    setPanel(true);
    // Sur un téléphone, la recherche monte en haut pour laisser la place aux filtres.
    if (window.innerWidth < 1024) box.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <div className="@container">
      {!home && <BackButton to="/" />}
      <section className="mb-4 overflow-hidden rounded-sheet bg-night px-5 pt-5 pb-14 text-on-night @4xl:p-8">
        <div>
          <p className="text-lg text-on-night-2">{t('patient.hello', { name })}</p>
          <h1 className="text-2xl @4xl:text-3xl">{t('patient.search')}</h1>
        </div>
      </section>

      <div className="mb-4 space-y-3">
        <div className="grid grid-cols-1 items-start gap-3 @4xl:grid-cols-[minmax(0,1fr)_28rem]">
          <div
            ref={box}
            className={cx(
              'relative z-1 -mt-10 scroll-mt-2 rounded-sheet border-2 border-brand bg-sheet shadow-float @4xl:mt-0 has-[input:focus-visible]:outline-3 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-mint',
              panel && '@4xl:col-span-2',
            )}
          >
            <div className="flex items-center">
              <MagnifyingGlassIcon size={24} className="ms-4 shrink-0 text-brand-ink" aria-hidden />
              <input
                type="search"
                dir="auto"
                autoComplete="off"
                aria-label={t('patient.searchHint')}
                placeholder={t('patient.searchHint')}
                value={query}
                onFocus={showPanel}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPractice(null);
                }}
                className="min-h-14 min-w-0 flex-1 bg-transparent px-3 text-lg placeholder:text-ink-2 focus-visible:shadow-none focus-visible:outline-none"
              />
              <Button
                look="quiet"
                className="me-1.5"
                aria-expanded={panel}
                onClick={() => (panel ? setPanel(false) : showPanel())}
              >
                {t(panel ? 'search.hide' : 'search.filters')}
              </Button>
            </div>
            {panel && (
              <>
                <FilterPanel
                  specialties={specialties}
                  wilayas={wilayas}
                  counts={counts}
                  value={filters}
                  onChange={(value) => {
                    setFilters(value);
                    setPractice(null);
                  }}
                />
                <div className="sticky bottom-24 z-1 rounded-b-sheet border-t border-line bg-sheet p-3 lg:static">
                  <Button className="w-full" onClick={() => setPanel(false)}>
                    {t('search.show', { count: found.length })}
                  </Button>
                </div>
              </>
            )}
          </div>

          <div
            className={cx(
              'grid grid-cols-[minmax(0,1fr)_5.5rem] @4xl:grid-cols-[minmax(0,1fr)_8rem] gap-3',
              panel && '@4xl:col-span-2',
            )}
          >
            <button
              type="button"
              aria-pressed={here !== null}
              aria-busy={locating === 'busy' || undefined}
              onClick={locate}
              data-tone="mint"
              className={cx(
                'relative isolate flex min-h-24 flex-col justify-center overflow-hidden rounded-sheet py-2 ps-4 pe-26 text-start in-data-simple:pe-4 @4xl:min-h-16',
                here ? 'bg-tone text-on-tone' : 'bg-tone-soft hover:outline-2 hover:outline-tone',
              )}
            >
              <NearArt busy={locating === 'busy'} />
              <span className="text-lg font-medium">{t('patient.near')}</span>
              <span className="text-sm">
                {here && listed[0]
                  ? t('patient.closest', {
                      name: listed[0].practice.name,
                      km: distance(here, listed[0].practice).toFixed(1),
                    })
                  : t('patient.nearHelp')}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={map}
              onClick={() => setMap(!map)}
              data-tone="sky"
              className={cx(
                'flex min-h-24 flex-col items-center @4xl:min-h-16 @4xl:flex-row @4xl:gap-2 justify-center gap-1 rounded-sheet px-2 text-center font-medium',
                map
                  ? 'bg-tone text-on-tone'
                  : 'bg-tone-soft text-tone-ink hover:outline-2 hover:outline-tone',
              )}
            >
              <MapTrifoldIcon size={28} className="shrink-0" aria-hidden />
              {t(map ? 'search.list' : 'search.map')}
            </button>
          </div>
        </div>
        {active.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {active.map((f) => (
              <button
                key={f.label}
                type="button"
                data-tone={f.tone}
                onClick={() => setFilters({ ...filters, ...f.clear })}
                aria-label={`${t('common.remove')} ${f.label}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-tone px-4 font-medium text-on-tone"
              >
                {f.label}
                <XIcon size={16} weight="bold" aria-hidden />
              </button>
            ))}
          </div>
        )}

        {locating === 'failed' && <Message tone="error">{t('patient.nearError')}</Message>}
        {stale && <Message tone="error">{t('network.stale')}</Message>}
      </div>

      <div className="mb-4 grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2">
        {map && (
          <div className="@4xl:sticky @4xl:top-4 @4xl:col-start-2 @4xl:row-start-1">
            <Suspense fallback={<div className="h-72 rounded-sheet bg-tint" />}>
              <DoctorMap
                practices={practices}
                selected={practice}
                here={here}
                onSelect={(id) => setPractice(id === practice ? null : id)}
              />
            </Suspense>
          </div>
        )}
        <div className={map ? undefined : '@4xl:col-span-2'}>
          <p className="mb-2 flex min-h-11 items-center justify-between gap-4" role="status">
            <span className="text-lg font-medium">
              {t(here ? 'search.near' : 'patient.results', { count: listed.length })}
            </span>
            {practice !== null && (
              <Button look="quiet" onClick={() => setPractice(null)}>
                {t('patient.mapAll')}
              </Button>
            )}
          </p>
          {listed.length === 0 ? (
            <div className="rounded-sheet bg-sheet px-5">
              <Empty
                title={t('patient.results', { count: 0 })}
                help={t(filters.specialty ? 'search.noneYet' : 'patient.noResultHelp')}
              >
                <Button
                  look="secondary"
                  onClick={() => {
                    setFilters(NO_FILTER);
                    setQuery('');
                  }}
                >
                  {t('search.reset')}
                </Button>
              </Empty>
            </div>
          ) : (
            <ul className={cx('grid grid-cols-1 gap-3', !map && '@4xl:grid-cols-2')}>
              {listed.map((d) => (
                <DoctorCard
                  key={d.id}
                  doctor={d}
                  here={here}
                  mine={mine.find((x) => x.doctor_id === d.id)}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
