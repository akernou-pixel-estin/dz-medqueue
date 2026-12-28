import {
  CaretRightIcon,
  FileIcon,
  ListNumbersIcon,
  MagnifyingGlassIcon,
  PhoneIcon,
  PlusIcon,
} from '@phosphor-icons/react';
import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { api, type PatientRow } from '../api/client';
import { useSession } from '../auth/session';
import { placeName, symptomName } from '../i18n';
import { fullDate, whenWord } from '../lib/time';
import { useAction, useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import { BackButton, Button, cx, Empty, Input, Loading, LoadError, Message } from '../ui';
import { Avatar } from '../ui/Avatar';
import { stateKey, stateTone } from '../ui/tones';
import { AddDialog } from './dialogs';
import { PANEL } from './parts';
import { useChosenDay, useDays } from './useQueue';

const PAGE = 20;

export function PatientsPage() {
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const [search, setSearch] = useState('');
  const asked = useDeferredValue(search.trim());
  const [rows, setRows] = useState<PatientRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);

  const latest = useRef(asked);
  useEffect(() => {
    latest.current = asked;
    let stale = false;
    // Petite pause : on ne lance pas une recherche à chaque lettre.
    const timer = setTimeout(() => {
      api.staff.patients(asked).then(
        (found) => {
          if (stale) return;
          setRows(found);
          setMore(found.length === PAGE);
          setFailed(false);
        },
        () => !stale && setFailed(true),
      );
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked]);

  const loadMore = () =>
    run('more', async () => {
      const next = await api.staff.patients(asked, rows?.length ?? 0);
      if (latest.current !== asked) return; // une nouvelle recherche a commencé entre-temps
      setRows([...(rows ?? []), ...next]);
      setMore(next.length === PAGE);
    });

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl">{t('staff.patientsTitle')}</h1>
      <p className="mb-4 text-lg text-ink-2">{t('patients.intro')}</p>
      <div className="relative mb-4">
        <MagnifyingGlassIcon
          size={24}
          className="pointer-events-none absolute start-4 top-4 text-brand-ink"
          aria-hidden
        />
        <Input
          type="search"
          dir="auto"
          autoComplete="off"
          className="min-h-14 ps-13"
          aria-label={t('staff.search')}
          placeholder={t('staff.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {(error || failed) && <Message tone="error">{error ?? t('errors.NETWORK')}</Message>}
      {!rows && !failed && <Loading />}
      {rows?.length === 0 && (
        <Empty title={t('staff.patientsEmpty')} help={t('staff.patientsEmptyHelp')} />
      )}
      <ul className={cx(PANEL, 'overflow-hidden')}>
        {rows?.map((r) => {
          const total = r.honoured_visits + r.missed_visits;
          return (
            <li key={r.id} className="border-b border-line last:border-0">
              <Link
                to={`/patients/${r.id}`}
                className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3 hover:bg-tint"
              >
                <Avatar id={r.id} name={r.full_name} photoAt={r.photo_at} />
                <span className="min-w-44 flex-1">
                  <span className="block text-lg font-medium">{r.full_name}</span>
                  <span className="block text-ink-2">
                    <span className="ltr tabular">{r.phone}</span>
                    {r.commune && `${t('common.sep')}${placeName(r.commune)}`}
                  </span>
                </span>
                {/* Venu ou absent, d'un coup d'œil : la barre est à l'échelle. */}
                <span className="w-52">
                  <span className="block text-sm">
                    {t('patients.came', { count: r.honoured_visits })}
                    {r.missed_visits > 0 && (
                      <span data-tone="alert" className="font-medium text-tone-ink">
                        {t('common.sep')}
                        {t('patients.missed', { count: r.missed_visits })}
                      </span>
                    )}
                  </span>
                  {total > 0 && (
                    <span className="mt-1 flex h-2 gap-0.5" aria-hidden>
                      <span
                        data-tone="leaf"
                        className="rounded-full bg-tone"
                        style={{ flexGrow: r.honoured_visits }}
                      />
                      <span
                        data-tone="alert"
                        className="rounded-full bg-tone"
                        style={{ flexGrow: r.missed_visits }}
                      />
                    </span>
                  )}
                </span>
                <span className="w-36 text-sm">
                  <span className="block text-ink-2">{t('staff.lastVisit')}</span>
                  {r.last_visit_at ? fullDate(r.last_visit_at) : t('patients.never')}
                </span>
                <CaretRightIcon size={20} className="rtl:-scale-x-100" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
      {more && (
        <Button look="secondary" className="mt-4" busy={busy === 'more'} onClick={loadMore}>
          {t('common.more')}
        </Button>
      )}
    </div>
  );
}

/** Tout le parcours d'un patient dans ce cabinet, du plus récent au plus ancien. */
export function PatientPage() {
  const { t } = useTranslation();
  const text = useErrorText();
  const id = Number(useParams().patientId);
  const { current } = useDays();
  const load = useCallback(() => api.staff.patient(id), [id]);
  const { data: p, error, refresh } = usePoll(load, 30_000, id);
  const navigate = useNavigate();
  const isDoctor = useSession((s) => s.user?.role === 'MEDECIN');
  const { run, busy } = useAction();
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  if (!p) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;
  const inQueue = p.visits.find((v) =>
    ['EN_ATTENTE', 'APPELE', 'EN_CONSULTATION'].includes(v.state),
  );
  const seeInQueue = async (ticketId: number) => {
    const { ticket } = await api.staff.ticket(ticketId);
    useChosenDay.getState().choose(ticket.day_id, ticketId);
    await navigate(isDoctor ? '/suivi' : '/');
  };
  const figures: [string, string | number, string][] = [
    ['patients.visits', p.honoured_visits, 'leaf'],
    ['patients.absences', p.missed_visits, 'alert'],
    ['patients.excused', p.excused_visits, 'mute'],
    [
      'patients.average',
      p.average_consultation_minutes === null
        ? t('common.none')
        : t('common.min', { count: p.average_consultation_minutes }),
      'brand',
    ],
  ];
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <BackButton to="/patients" />
      <section className={cx(PANEL, 'flex flex-wrap items-center gap-6 p-6')}>
        <Avatar size="huge" id={p.id} name={p.full_name} photoAt={p.photo_at} />
        <div className="min-w-56 flex-1">
          <h1 className="text-2xl">{p.full_name}</h1>
          <p className="text-lg text-ink-2">
            {[
              p.age !== null && t('staff.age', { count: p.age }),
              p.commune ? placeName(p.commune) : t('common.unknown'),
            ]
              .filter(Boolean)
              .join(t('common.sep'))}
          </p>
          {p.first_visit_at && <p>{t('patients.since', { date: fullDate(p.first_visit_at) })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {p.phone && (
            <a
              href={`tel:${p.phone}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-control bg-tint px-4 font-medium text-brand-ink"
            >
              <PhoneIcon size={20} aria-hidden />
              <span className="ltr tabular">{p.phone}</span>
            </a>
          )}
          {inQueue && (
            <Button
              icon={ListNumbersIcon}
              busy={busy === 'see'}
              onClick={() => void run('see', () => seeInQueue(inQueue.ticket_id))}
            >
              {t('patients.inQueue')}
            </Button>
          )}
          {current && !inQueue && !isDoctor && (
            <Button icon={PlusIcon} onClick={() => setAdding(true)}>
              {t('staff.addToQueue')}
            </Button>
          )}
        </div>
      </section>
      {notice && <Message>{notice}</Message>}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figures.map(([label, value, tone]) => (
          <div
            key={label}
            data-tone={tone}
            className="flex flex-col-reverse justify-end rounded-sheet bg-tone-soft p-5"
          >
            <dt>{t(label)}</dt>
            <dd className="tabular text-2xl font-medium text-tone-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <section className={cx(PANEL, 'p-6')}>
        <h2 className="mb-4 text-xl">{t('patients.history')}</h2>
        {p.visits.length === 0 && <p className="text-ink-2">{t('patients.noVisit')}</p>}
        <ol>
          {p.visits.map((v) => {
            const facts = [
              v.wait_minutes !== null && t('patients.waited', { count: v.wait_minutes }),
              v.consultation_minutes !== null &&
                t('patients.lasted', { count: v.consultation_minutes }),
              v.severity && v.severity !== 'A_LIRE' && t(`staff.severity.${v.severity}`),
              v.absence_excused && v.absence_reason === 'NON_PRESENTE' && t('patients.justified'),
            ].filter(Boolean);
            return (
              <li
                key={v.ticket_id}
                data-tone={stateTone(v)}
                className="group relative flex gap-5 pb-5 last:pb-0"
              >
                {/* La ligne du parcours, un point par visite. */}
                <span
                  className="absolute start-[7px] top-4 h-full w-0.5 bg-line group-last:hidden"
                  aria-hidden
                />
                <span
                  className="relative mt-1.5 size-4 shrink-0 rounded-full bg-tone ring-4 ring-sheet"
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-3">
                    <span className="text-lg font-medium">{fullDate(v.created_at)}</span>
                    <span className="rounded-chip bg-tone px-2 text-sm font-medium text-on-tone">
                      {t(stateKey(v))}
                    </span>
                    <span>{t(`motif.${v.motif}`)}</span>
                    <span className="text-ink-2">{v.doctor_name}</span>
                  </p>
                  {v.symptoms.length > 0 && (
                    <p>{v.symptoms.map(symptomName).join(t('common.sep'))}</p>
                  )}
                  {v.description && (
                    <p dir="auto" className="break-words">
                      {v.description}
                    </p>
                  )}
                  <p className="flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
                    {facts.join(t('common.sep'))}
                    {v.file_count > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <FileIcon size={16} aria-hidden />
                        {t('patients.files', { count: v.file_count })}
                      </span>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
      {adding && current && (
        <AddDialog
          doctorId={current.doctor.id}
          dayId={current.id}
          specialty={current.doctor.specialty?.code}
          patient={{ id: p.id, full_name: p.full_name }}
          onClose={() => setAdding(false)}
          onAdded={(x) => {
            setAdding(false);
            setNotice(
              t(x.day_id === current.id ? 'staff.addedAt' : 'staff.booked', {
                name: x.patient_name,
                number: x.number,
                when: whenWord(t, x.estimated_at ?? x.planned_at),
              }),
            );
            void refresh();
          }}
        />
      )}
    </div>
  );
}
