import { IdentificationCardIcon } from '@phosphor-icons/react';
import QrScanner from 'qr-scanner';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  api,
  type Day,
  type Intensity,
  type Motif,
  type PatientRow,
  type StaffTicket,
} from '../api/client';
import { clock, today, todayAt } from '../lib/time';
import { useAction, useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import {
  Button,
  Check,
  Choice,
  cx,
  Dialog,
  Field,
  Input,
  Loading,
  LoadError,
  Message,
} from '../ui';
import { ChosenHour, HourPicker } from '../ui/HourPicker';
import { IntensityChoice, SymptomPicker, useSymptoms } from '../ui/SymptomPicker';

// --- Médecin en retard

const DELAYS = [10, 15, 20, 30, 45, 60];

/** Trois façons de le dire : un temps tout prêt, ses propres minutes, ou l'heure d'arrivée. */
export function DelayDialog(props: {
  day: Day;
  busy: string | null;
  error: string | null;
  onClose: () => void;
  onDelay: (late: { minutes: number } | { arrives_at: string }) => void;
}) {
  const { t } = useTranslation();
  const [way, setWay] = useState<'ready' | 'own' | 'time'>('ready');
  const [minutes, setMinutes] = useState(15);
  const [own, setOwn] = useState('');
  const [time, setTime] = useState('');
  const { resume_at } = props.day;
  const count = way === 'own' ? Number(own) : minutes;
  const ready = way === 'time' ? time !== '' : count > 0 && count <= 480;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) props.onDelay(way === 'time' ? { arrives_at: todayAt(time) } : { minutes: count });
  };
  const BIG =
    'tabular block min-h-14 w-full rounded-control border-2 bg-sheet px-3 text-2xl font-medium';
  return (
    <Dialog title={t('staff.late')} onClose={props.onClose}>
      {resume_at && (
        <Message tone="you">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {t('staff.lateActive', { time: clock(resume_at) })}
            <Button look="quiet" size="compact" onClick={() => props.onDelay({ minutes: 0 })}>
              {t('staff.lateClear')}
            </Button>
          </div>
        </Message>
      )}
      <form onSubmit={submit}>
        <div role="group" aria-label={t('staff.lateTitle')} className="my-4 grid grid-cols-3 gap-2">
          {DELAYS.map((m) => {
            const on = way === 'ready' && minutes === m;
            return (
              <button
                key={m}
                type="button"
                data-tone="mint"
                aria-pressed={on}
                onClick={() => {
                  setWay('ready');
                  setMinutes(m);
                }}
                className={cx(
                  'tabular min-h-16 rounded-control text-xl font-medium',
                  on ? 'bg-tone text-on-tone' : 'bg-tone-soft hover:outline-2 hover:outline-tone',
                )}
              >
                {t('common.min', { count: m })}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('staff.lateOwn')}>
            {(p) => (
              <input
                {...p}
                type="number"
                inputMode="numeric"
                dir="ltr"
                min={1}
                max={480}
                value={own}
                onChange={(e) => {
                  setOwn(e.target.value);
                  setWay(e.target.value ? 'own' : 'ready');
                }}
                className={cx(BIG, way === 'own' ? 'border-brand' : 'border-ink-2/50')}
              />
            )}
          </Field>
          <Field label={t('staff.lateAt')}>
            {(p) => (
              <input
                {...p}
                type="time"
                dir="ltr"
                value={time}
                onChange={(e) => {
                  setTime(e.target.value);
                  setWay(e.target.value ? 'time' : 'ready');
                }}
                className={cx(BIG, way === 'time' ? 'border-brand' : 'border-ink-2/50')}
              />
            )}
          </Field>
        </div>
        <p className="my-4 text-ink-2">{t('staff.lateHelp')}</p>
        {props.error && <Message tone="error">{props.error}</Message>}
        <Button
          type="submit"
          size="large"
          className="mt-2 w-full"
          disabled={!ready}
          busy={props.busy === 'delay'}
        >
          {way === 'time' && time
            ? t('staff.lateConfirmAt', { time })
            : t('staff.lateConfirm', { count: count || 0 })}
        </Button>
      </form>
    </Dialog>
  );
}

// --- Absence

export function AbsentDialog(props: {
  ticket: StaffTicket;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (excused: boolean) => void;
}) {
  const { t } = useTranslation();
  const [excused, setExcused] = useState(false);
  return (
    <Dialog
      title={t('staff.absentTitle', { name: props.ticket.patient_name })}
      onClose={props.onClose}
    >
      <p>{t('staff.absentHelp')}</p>
      <Check label={t('staff.absentExcused')} checked={excused} onChange={setExcused} />
      {props.error && <Message tone="error">{props.error}</Message>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button look="quiet" onClick={props.onClose}>
          {t('common.cancel')}
        </Button>
        <Button look="danger" busy={props.busy} onClick={() => props.onConfirm(excused)}>
          {t('staff.tellAbsent')}
        </Button>
      </div>
    </Dialog>
  );
}

// --- Ajout au guichet

type Reason = Parameters<typeof api.staff.agenda>[1];

/** Les heures libres pour une personne au téléphone. */
function PhoneHours(props: {
  doctorId: number;
  reason: Reason;
  at: string | null;
  onPick: (at: string | null) => void;
}) {
  const { t } = useTranslation();
  const text = useErrorText();
  const { doctorId, at, onPick } = props;
  const key = JSON.stringify(props.reason);
  const load = useCallback(
    () => api.staff.agenda(doctorId, JSON.parse(key) as Reason),
    [doctorId, key],
  );
  const { data, error, refresh } = usePoll(load, 15_000, `${doctorId}-${key}`);
  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;
  if (data.days.every((d) => d.times.length === 0))
    return <Message tone="you">{t('agenda.nothing')}</Message>;
  const gone = at !== null && !data.days.some((d) => d.times.includes(at));
  return <HourPicker agenda={data} value={gone ? null : at} onChange={onPick} />;
}

type Way = 'here' | 'phone';

/** Au guichet : la personne prend le premier trou. Au téléphone : elle choisit son heure. */
export function AddDialog(props: {
  doctorId: number;
  /** Absent : la journée n'est pas ouverte, on ne peut que réserver une heure. */
  dayId?: number;
  specialty?: string;
  patient?: Pick<PatientRow, 'id' | 'full_name'>;
  onClose: () => void;
  onAdded: (ticket: StaffTicket) => void;
}) {
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [motif, setMotif] = useState<Motif>('CONSULTATION');
  const [chosen, setChosen] = useState<string[]>([]);
  const [intensity, setIntensity] = useState<Intensity | null>(null);
  const symptoms = useSymptoms(props.specialty, motif);
  const [about, setAbout] = useState('');
  const [way, setWay] = useState<Way>(props.dayId && !props.patient ? 'here' : 'phone');
  const [at, setAt] = useState<string | null>(null);
  const [immediate, setImmediate] = useState(false);
  const motifs: Motif[] = ['CONTROLE', 'CONSULTATION', 'URGENCE'];

  const reason = {
    motif,
    description: about.trim() || null,
    symptoms: chosen,
    intensity: chosen.length ? intensity : null,
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const who = props.patient
      ? { patient_id: props.patient.id }
      : { patient_name: name.trim(), patient_phone: phone.replace(/[\s.-]/g, '') || null };
    void run('add', async () => {
      const body = { ...who, ...reason };
      const { ticket } =
        way === 'here' && props.dayId
          ? await api.staff.addTicket(props.dayId, {
              ...body,
              arrived: true,
              immediate: motif === 'URGENCE' && immediate,
            })
          : await api.staff.book(props.doctorId, { ...body, at: at! });
      props.onAdded(ticket);
    });
  };

  return (
    <Dialog
      title={props.patient?.full_name ?? t(props.dayId ? 'staff.addTitle' : 'week.book')}
      onClose={props.onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        {props.dayId && (
          <Choice<Way>
            legend={t('agenda.where')}
            hideLegend
            value={way}
            onChange={setWay}
            options={[
              { value: 'here', label: t('agenda.here'), help: t('agenda.hereHelp') },
              { value: 'phone', label: t('agenda.phone'), help: t('agenda.phoneHelp') },
            ]}
          />
        )}
        {!props.patient && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('staff.addName')}>
              {(p) => (
                <Input
                  {...p}
                  required
                  minLength={2}
                  maxLength={120}
                  dir="auto"
                  autoComplete="off"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field label={t('auth.phone')} optional>
              {(p) => (
                <Input
                  {...p}
                  type="tel"
                  dir="ltr"
                  autoComplete="off"
                  placeholder="0550123456"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              )}
            </Field>
          </div>
        )}
        <Choice<Motif>
          legend={t('staff.motif')}
          value={motif}
          onChange={(m) => {
            setMotif(m);
            setChosen([]);
          }}
          inline
          options={motifs.map((m) => ({ value: m, label: t(`motif.${m}`) }))}
        />
        <SymptomPicker
          legend={t('symptom.staff')}
          options={symptoms}
          value={chosen}
          onChange={setChosen}
        />
        {chosen.length > 0 && motif !== 'CONTROLE' && (
          <IntensityChoice value={intensity} onChange={setIntensity} />
        )}
        <Field label={t('staff.words')} optional>
          {(p) => (
            <Input
              {...p}
              dir="auto"
              maxLength={500}
              autoComplete="off"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
            />
          )}
        </Field>
        {motif === 'URGENCE' && way === 'here' && (
          <Message tone="you">
            {t('staff.addUrgentHelp')}
            <Check label={t('staff.addImmediate')} checked={immediate} onChange={setImmediate} />
          </Message>
        )}
        {way === 'phone' && (
          <PhoneHours doctorId={props.doctorId} reason={reason} at={at} onPick={setAt} />
        )}
        {error && <Message tone="error">{error}</Message>}
        <Button
          type="submit"
          size="large"
          className="w-full"
          disabled={way === 'phone' && !at}
          busy={busy !== null}
        >
          {way === 'here' ? t('staff.addConfirm') : at ? <ChosenHour at={at} /> : t('agenda.pick')}
        </Button>
      </form>
    </Dialog>
  );
}

// --- Vérifier un ticket

/** La caméra, ou le code recopié à la main. Rend faux si le code est refusé. */
function CodeReader(props: { busy: boolean; onCode: (code: string) => Promise<boolean> }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState(true);
  const [code, setCode] = useState('');
  const lookup = useRef(props.onCode);
  useEffect(() => {
    lookup.current = props.onCode;
  });

  useEffect(() => {
    if (!video.current) return;
    let last = '';
    const scanner = new QrScanner(
      video.current,
      ({ data }) => {
        // La caméra relit le même code plusieurs fois par seconde : une seule recherche.
        if (data === last) return;
        last = data;
        void lookup.current(data.trim()).then((found) => {
          // Échec : le même code peut être présenté à nouveau après deux secondes.
          if (!found) setTimeout(() => (last = ''), 2000);
        });
      },
      { highlightScanRegion: true, preferredCamera: 'environment' },
    );
    scanner.start().catch(() => setCamera(false));
    return () => scanner.destroy();
  }, []);

  return (
    <>
      <div className={camera ? 'space-y-2' : 'hidden'}>
        <video
          ref={video}
          muted
          className="aspect-[4/3] w-full rounded-control bg-night object-cover"
        />
        <p className="text-ink-2">{t('staff.scanHelp')}</p>
      </div>
      {!camera && <Message>{t('staff.scanNoCamera')}</Message>}
      <form
        className="mt-4 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) void lookup.current(code.trim());
        }}
      >
        <div className="flex-1">
          <Field label={t('staff.scanCode')}>
            {(p) => (
              <Input
                {...p}
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Button type="submit" busy={props.busy} disabled={!code.trim()}>
          {t('verify.check')}
        </Button>
      </form>
    </>
  );
}

/** Sans QR code : la carte d'identité. Pour un compte, la date de naissance doit correspondre. */
function IdentityForm(props: {
  ticket: StaffTicket;
  busy: boolean;
  onCheck: (birth: string | null) => void;
}) {
  const { t } = useTranslation();
  const { ticket, busy, onCheck } = props;
  const [birth, setBirth] = useState('');
  const known = ticket.patient_id !== null;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onCheck(known ? birth : null);
      }}
    >
      <p>{t(known ? 'verify.cardHelp' : 'verify.noAccount', { name: ticket.patient_name })}</p>
      {known && (
        <Field label={t('verify.birth')}>
          {(p) => (
            <Input
              {...p}
              type="date"
              required
              max={today()}
              value={birth}
              onChange={(e) => setBirth(e.target.value)}
            />
          )}
        </Field>
      )}
      <Button type="submit" className="w-full" icon={IdentificationCardIcon} busy={busy}>
        {t('verify.cardOk')}
      </Button>
    </form>
  );
}

/**
 * Personne n'entre chez le médecin sans ce contrôle. Avec `ticket`, on attend une personne
 * précise ; sinon, le code lu dit qui vient d'arriver.
 */
export function VerifyDialog(props: {
  ticket?: StaffTicket;
  onClose: () => void;
  onVerified: (ticket: StaffTicket) => void;
  onRemove?: (ticket: StaffTicket) => void;
}) {
  const { t } = useTranslation();
  const { ticket, onVerified, onRemove } = props;
  const { run, busy, error } = useAction();
  const known = !ticket || ticket.patient_id !== null;
  const check = (birth: string | null) =>
    void run('card', async () => onVerified((await api.staff.identity(ticket!.id, birth)).ticket));
  return (
    <Dialog
      title={
        ticket
          ? t('verify.title', { number: ticket.number, name: ticket.patient_name })
          : t('staff.scanTitle')
      }
      onClose={props.onClose}
    >
      {error && (
        <div className="mb-4">
          <Message tone="error">{error}</Message>
        </div>
      )}
      {known && (
        <CodeReader
          busy={busy === 'scan'}
          onCode={(code) =>
            run('scan', async () =>
              onVerified((await api.staff.checkIn(code, ticket?.id ?? null)).ticket),
            )
          }
        />
      )}
      {ticket &&
        (known ? (
          <details className="mt-4 border-t border-line">
            <summary className="min-h-11 py-3 font-medium">{t('verify.noPhone')}</summary>
            <IdentityForm ticket={ticket} busy={busy === 'card'} onCheck={check} />
          </details>
        ) : (
          <IdentityForm ticket={ticket} busy={busy === 'card'} onCheck={check} />
        ))}
      {ticket && onRemove && (
        <div className="mt-4 border-t border-line pt-3">
          <Button look="dangerQuiet" className="w-full" onClick={() => onRemove(ticket)}>
            {t('verify.remove')}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
