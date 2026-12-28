import { ArrowLeftIcon, PhoneCallIcon } from '@phosphor-icons/react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import {
  api,
  ApiError,
  type Doctor,
  type Intensity,
  type Motif,
  type PatientTicket,
} from '../api/client';
import { placeName, specialtyName } from '../i18n';
import { shrink } from '../lib/image';
import { clock, dayOf } from '../lib/time';
import { useAction, useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import {
  BackButton,
  Button,
  Check,
  Choice,
  Dialog,
  Field,
  Loading,
  LoadError,
  Message,
  TextArea,
} from '../ui';
import { Avatar } from '../ui/Avatar';
import { ChosenHour, HourPicker } from '../ui/HourPicker';
import { IntensityChoice, SymptomPicker, useSymptoms } from '../ui/SymptomPicker';
import { FileList, MAX_SIZE } from './Files';

const showNow = (box: HTMLElement | null) => box?.scrollIntoView({ block: 'center' });

/** Orientation, pas diagnostic : les numéros de secours passent avant le ticket. */
function DangerSigns(props: { safe: boolean; fromText: boolean; onSafe: (safe: boolean) => void }) {
  const { safe, fromText, onSafe } = props;
  const { t } = useTranslation();
  return (
    <section
      // L'alerte trouvée dans le texte doit être vue : on l'amène au milieu de l'écran.
      ref={fromText ? showNow : undefined}
      data-tone="alert"
      className="rounded-sheet bg-tone-soft p-4"
      role={fromText ? 'alert' : undefined}
    >
      <h2 className="text-lg text-tone-ink">
        {t(fromText ? 'patient.dangerFound' : 'patient.dangerTitle')}
      </h2>
      {!fromText && (
        <ul className="my-2 list-disc space-y-1 ps-5">
          {[1, 2, 3, 4].map((n) => (
            <li key={n}>{t(`patient.danger${n}`)}</li>
          ))}
        </ul>
      )}
      <p className="font-medium">{t('patient.dangerCall')}</p>
      <div className="my-3 flex gap-2">
        {['14', '115'].map((number) => (
          <a
            key={number}
            href={`tel:${number}`}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-control bg-tone font-medium text-on-tone"
          >
            <PhoneCallIcon size={20} aria-hidden />
            <span className="ltr">{number}</span>
          </a>
        ))}
      </div>
      <Check
        label={t(fromText ? 'patient.dangerFoundNone' : 'patient.dangerNone')}
        checked={safe}
        onChange={onSafe}
      />
    </section>
  );
}

/** Plus rien de la semaine : on le dit, et on montre qui peut recevoir à la place. */
function OtherDoctors({ doctor, all }: { doctor: Doctor; all: Doctor[] }) {
  const { t } = useTranslation();
  const others = all
    .filter((d) => d.id !== doctor.id && d.next_slot_at)
    .filter((d) => d.specialty?.code === doctor.specialty?.code)
    .sort((a, b) => Date.parse(a.next_slot_at!) - Date.parse(b.next_slot_at!))
    .slice(0, 4);
  return (
    <section data-tone="mint" className="rounded-sheet bg-tone-soft p-4" role="status">
      <h2 className="text-lg">{t('agenda.weekFull', { name: doctor.full_name })}</h2>
      <p>{t(others.length ? 'agenda.weekFullOthers' : 'agenda.weekFullAlone')}</p>
      <ul className="mt-3 space-y-2">
        {others.map((d) => (
          <li key={d.id}>
            <Link
              to={`/medecins/${d.id}`}
              className="flex min-h-14 items-center gap-3 rounded-control bg-sheet px-3 py-2 hover:outline-2 hover:outline-brand"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{d.full_name}</span>
                <span className="block text-ink-2">{placeName(d.practice.commune)}</span>
              </span>
              <span className="text-end">
                <span className="block text-sm text-ink-2">{t('agenda.nextFree')}</span>
                <ChosenHour at={d.next_slot_at!} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {others.length === 0 && (
        <Link
          to="/medecins"
          className="mt-3 inline-flex min-h-11 items-center font-medium text-brand-ink underline"
        >
          {t('agenda.searchOther')}
        </Link>
      )}
    </section>
  );
}

type Reason = Parameters<typeof api.agenda>[1];

/** Le jour et l'heure. Les heures sont relues : une autre personne peut en prendre une. */
function WhenStep(props: {
  doctor: Doctor;
  all: Doctor[];
  reason: Reason;
  at: string | null;
  onPick: (at: string | null) => void;
}) {
  const { doctor, all, reason, at, onPick } = props;
  const { t } = useTranslation();
  const text = useErrorText();
  const key = JSON.stringify(reason);
  const load = useCallback(
    () => api.agenda(doctor.id, JSON.parse(key) as Reason),
    [doctor.id, key],
  );
  const { data, error, stale, refresh } = usePoll(load, 15_000, `${doctor.id}-${key}`);
  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;
  const none = data.days.every((d) => d.times.length + d.near_times.length === 0);
  if (none && data.days.some((d) => d.taken))
    return <Message tone="you">{t('patient.onlyTaken')}</Message>;
  if (none) return <OtherDoctors doctor={doctor} all={all} />;
  const gone = at !== null && !data.days.some((d) => [...d.times, ...d.near_times].includes(at));
  return (
    <>
      <p className="-mt-2 text-ink-2">{t('agenda.help', { count: data.duration_minutes })}</p>
      {stale && <Message tone="error">{t('network.stale')}</Message>}
      {gone && <Message tone="error">{t('errors.SLOT_TAKEN')}</Message>}
      <HourPicker agenda={data} value={gone ? null : at} onChange={onPick} />
    </>
  );
}

/** L'autre médecin choisi depuis « complet » repart d'une page neuve. */
export function TakeTicket({ mine }: { mine: PatientTicket[] }) {
  const { doctorId } = useParams();
  return <TakeForm key={doctorId} doctorId={Number(doctorId)} mine={mine} />;
}

function TakeForm({ doctorId, mine }: { doctorId: number; mine: PatientTicket[] }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const navigate = useNavigate();
  const { data, error: loadError, refresh } = usePoll(api.doctors, 15_000, 'doctors');
  const { run, busy, error } = useAction();
  const [motif, setMotif] = useState<Motif | null>(null);
  const [safe, setSafe] = useState(false);
  const [found, setFound] = useState(false); // signes graves lus dans la description
  const [chosen, setChosen] = useState<string[]>([]);
  const [intensity, setIntensity] = useState<Intensity | null>(null);
  const [about, setAbout] = useState('');
  const [vehicle, setVehicle] = useState<'yes' | 'no' | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [step, setStep] = useState<'why' | 'when'>('why');
  const [at, setAt] = useState<string | null>(null);
  const [clash, setClash] = useState(false); // un autre ticket à la même heure

  const doctor = data?.find((d) => d.id === doctorId);
  const symptoms = useSymptoms(doctor?.specialty?.code, motif);

  if (!data)
    return loadError ? <LoadError message={text(loadError)} onRetry={refresh} /> : <Loading />;
  if (!doctor?.published) return <Navigate to="/medecins" replace />;
  // Pendant l'envoi, le ticket qui vient d'être pris est déjà dans la liste : on ne le signale pas.
  const already = busy ? [] : mine.filter((x) => x.doctor_id === doctorId);
  const sameDay = busy || !at ? [] : mine.filter((x) => x.day === dayOf(at));
  const urgent = motif === 'URGENCE';

  const grave = symptoms.some((s) => s.danger && chosen.includes(s.code));
  const danger = urgent || found || grave;
  const described = chosen.length > 0 || about.trim().length >= 3;
  const missing = [
    !motif && 'patient.missMotif',
    motif && !described && 'patient.missText',
    motif && chosen.length > 0 && !intensity && motif !== 'CONTROLE' && 'patient.missIntensity',
    motif && !vehicle && 'patient.missVehicle',
    danger && !safe && 'patient.missDanger',
  ].filter((x) => typeof x === 'string');

  const addFile = async (picked: File) => {
    const file = await shrink(picked, 2000);
    const good = file.type === 'application/pdf' || /^image\/(jpeg|png|webp)$/.test(file.type);
    if (!good) return setFileError(t('errors.FILE_TYPE'));
    if (file.size > MAX_SIZE) return setFileError(t('errors.FILE_TOO_LARGE'));
    setFileError(null);
    setFiles((list) => [...list, file]);
  };

  const reason = {
    motif: motif!,
    description: about.trim() || null,
    symptoms: chosen,
    intensity: chosen.length ? intensity : null,
  };
  const goTo = (next: typeof step) => {
    setStep(next);
    window.scrollTo(0, 0);
  };

  const confirm = (overlapOk = false) =>
    run('take', async () => {
      setClash(false);
      let ticket;
      try {
        ticket = await api.takeTicket({
          ...reason,
          doctor_id: doctorId,
          at: at!,
          has_vehicle: vehicle === 'yes',
          danger_checked: danger && safe,
          overlap_ok: overlapOk,
        });
      } catch (e) {
        if (e instanceof ApiError && e.code === 'SLOT_TAKEN') setAt(null);
        if (e instanceof ApiError && e.code === 'TICKETS_OVERLAP') return setClash(true);
        if (!(e instanceof ApiError && e.code === 'DANGER_SIGNS')) throw e;
        setSafe(false);
        setFound(true);
        setStep('why');
        return;
      }
      // Le ticket est pris : un document en échec ne doit pas faire perdre la place.
      let failed = false;
      for (const file of files) await api.addFile(ticket.id, file).catch(() => (failed = true));
      await navigate(`/tickets/${ticket.id}`, { replace: true, state: { failed } });
    });

  return (
    <div className="flex flex-1 flex-col gap-4 pt-4">
      <div>
        {step === 'why' ? (
          <BackButton to="/medecins" />
        ) : (
          <Button look="quiet" className="-ms-2 px-2" onClick={() => goTo('why')}>
            <ArrowLeftIcon size={20} className="rtl:-scale-x-100" aria-hidden />
            {t('common.back')}
          </Button>
        )}
        <div
          data-tone={doctor.specialty?.family}
          className="mt-1 flex items-center gap-3 rounded-sheet bg-tone-soft p-3"
        >
          <Avatar
            id={doctor.id}
            name={doctor.full_name}
            photoAt={doctor.photo_at}
            tone={doctor.specialty?.family}
          />
          <div className="min-w-0">
            <p className="text-lg font-medium">{doctor.full_name}</p>
            <p>
              {doctor.specialty && `${specialtyName(doctor.specialty)}${t('common.sep')}`}
              {doctor.practice.name}
            </p>
          </div>
        </div>
        {doctor.note && (
          <div className="mt-2">
            <Message tone="you">{t('patient.dayNote', { note: doctor.note })}</Message>
          </div>
        )}
        {already.length > 0 && step === 'why' && (
          <div className="mt-2">
            <Message>
              <p>{t('patient.alreadyHere')}</p>
              {already.map((x) => (
                <Link
                  key={x.id}
                  to={`/tickets/${x.id}`}
                  className="flex min-h-11 items-center font-medium text-brand-ink underline"
                >
                  <ChosenHour at={x.planned_at} />
                </Link>
              ))}
            </Message>
          </div>
        )}
        {doctor.is_full && step === 'why' && (
          <div className="mt-3">
            <OtherDoctors doctor={doctor} all={data} />
          </div>
        )}
        <h1 className="mt-4 text-2xl">
          {t(step === 'why' ? 'patient.motifTitle' : 'agenda.title')}
        </h1>
      </div>
      {step === 'when' ? (
        <WhenStep doctor={doctor} all={data} reason={reason} at={at} onPick={setAt} />
      ) : (
        <>
          <Choice<Motif>
            legend={t('patient.motifTitle')}
            hideLegend
            value={motif}
            onChange={(m) => {
              // La liste change avec le motif : on repart d'une liste propre.
              setMotif(m);
              setChosen([]);
              setIntensity(null);
            }}
            options={doctor.motifs.map((m) => ({
              value: m.motif,
              label: t(`motif.${m.motif}`),
              help: t(`motifHelp.${m.motif}`),
              end: m.motif !== 'URGENCE' && (
                <span className="tabular text-ink-2">
                  {t('common.min', { count: m.duration_minutes })}
                </span>
              ),
            }))}
          />
          {urgent && <DangerSigns safe={safe} fromText={false} onSafe={setSafe} />}
          {motif && (
            <>
              <SymptomPicker
                legend={t(`patient.describe.${motif}`)}
                help={t('symptom.help')}
                options={symptoms}
                value={chosen}
                onChange={(codes) => {
                  // Un nouveau signe grave demande une nouvelle réponse.
                  if (
                    symptoms.some(
                      (s) => s.danger && codes.includes(s.code) && !chosen.includes(s.code),
                    )
                  )
                    setSafe(false);
                  setChosen(codes);
                  setFound(false);
                }}
              />
              {chosen.length > 0 && motif !== 'CONTROLE' && (
                <IntensityChoice value={intensity} onChange={setIntensity} />
              )}
              {grave && !urgent && !found && <DangerSigns safe={safe} fromText onSafe={setSafe} />}
              <Field
                label={t(symptoms.length ? 'symptom.other' : `patient.describe.${motif}`)}
                hint={t('patient.describeHint')}
                optional={chosen.length > 0}
              >
                {(p) => (
                  <TextArea
                    {...p}
                    dir="auto"
                    rows={3}
                    maxLength={500}
                    value={about}
                    onChange={(e) => {
                      setAbout(e.target.value);
                      setFound(false);
                    }}
                  />
                )}
              </Field>
              {found && !urgent && <DangerSigns safe={safe} fromText onSafe={setSafe} />}
              <Choice
                legend={t('patient.vehicle')}
                inline
                value={vehicle}
                onChange={setVehicle}
                options={[
                  { value: 'yes', label: t('common.yes') },
                  { value: 'no', label: t('common.no') },
                ]}
              />
              <FileList
                names={files.map((f) => f.name)}
                onAdd={(f) => void addFile(f)}
                onRemove={(i) => setFiles(files.filter((_, n) => n !== i))}
              >
                {fileError && <Message tone="error">{fileError}</Message>}
              </FileList>
            </>
          )}
        </>
      )}
      <div className="sticky bottom-0 z-10 -mx-4 mt-auto space-y-3 bg-ground/90 px-4 pt-3 pb-4 backdrop-blur-md">
        {step === 'when' && (
          <p aria-live="polite" className={at ? 'text-xl' : 'text-ink-2'}>
            {at ? <ChosenHour at={at} /> : t('agenda.pick')}
          </p>
        )}
        {step === 'when' && sameDay.length > 0 && (
          <Message tone="you">
            {t('patient.sameDay', {
              list: sameDay
                .map((x) => `${clock(x.planned_at)} (${x.doctor_name})`)
                .join(t('common.sep')),
            })}
          </Message>
        )}
        {missing.length > 0 && (
          <p className="text-ink-2">
            {t('patient.missing', { list: missing.map((m) => t(m)).join(t('common.sep')) })}
          </p>
        )}
        {error && <Message tone="error">{error}</Message>}
        <Button
          size="large"
          className="w-full"
          disabled={missing.length > 0 || (step === 'when' && !at)}
          busy={busy !== null}
          onClick={() => (step === 'why' ? goTo('when') : void confirm())}
        >
          {t(step === 'why' ? 'agenda.goOn' : 'patient.confirm')}
        </Button>
      </div>
      {clash && at && (
        <Dialog title={t('patient.clashTitle')} onClose={() => setClash(false)}>
          <p>{t('patient.clashText')}</p>
          <ul className="my-4 divide-y divide-line rounded-control border-2 border-line px-3">
            {[
              ...sameDay.map((x) => ({ at: x.planned_at, who: x.doctor_name })),
              { at, who: doctor.full_name },
            ].map((x) => (
              <li key={`${x.at}-${x.who}`} className="flex items-baseline gap-3 py-2">
                <time className="ltr tabular text-xl font-medium">{clock(x.at)}</time>
                {x.who}
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-2">
            <Button
              size="large"
              onClick={() => {
                setClash(false);
                setAt(null);
              }}
            >
              {t('patient.clashChange')}
            </Button>
            <Button look="quiet" onClick={() => void confirm(true)}>
              {t('patient.clashKeep')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
