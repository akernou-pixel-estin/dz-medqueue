import { PlusIcon, QrCodeIcon, UsersThreeIcon } from '@phosphor-icons/react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import room from '../assets/imgpqueee.webp';
import { api, type PatientTicket } from '../api/client';
import { symptomName } from '../i18n';
import { shrink } from '../lib/image';
import { clock, dayWord, longDate, minutesBetween, noon, roughClock } from '../lib/time';
import { canLocate, isExpected } from '../lib/livePosition';
import { usePrefs } from '../lib/prefs';
import { useSession } from '../auth/session';
import { useAction, useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import { BackButton, Button, cx, Dialog, Loading, LoadError, Message } from '../ui';
import { PhoneLink } from '../ui/PhoneLink';
import { stateTone } from '../ui/tones';
import { ChooseDoctor } from './ChooseDoctor';
import { FileList } from './Files';
import { AskPosition, MyRoad, ShareStrip } from './SharePosition';

const OPEN = ['EN_ATTENTE', 'APPELE', 'EN_CONSULTATION'];
export const isOpen = (t: PatientTicket) => OPEN.includes(t.state);
const passes = (x: PatientTicket) => Date.parse(x.estimated_at ?? x.planned_at);
/** Le ticket à suivre d'abord : un appel, puis le passage le plus proche. */
const soonest = (open: PatientTicket[]) =>
  open.find((x) => x.state !== 'EN_ATTENTE') ?? [...open].sort((a, b) => passes(a) - passes(b))[0];

/** Tous les tickets en cours, le plus proche en premier. Toucher un ticket l'ouvre dessous. */
function TicketStubs(props: {
  tickets: PatientTicket[];
  shown: number;
  onShow: (id: number) => void;
}) {
  const { t } = useTranslation();
  const { tickets, shown, onShow } = props;
  return (
    <section className="pt-2">
      <h2 className="mb-2 text-lg">{t('patient.allTickets', { count: tickets.length })}</h2>
      <ul className="grid grid-cols-2 gap-2">
        {tickets.map((x) => {
          const on = x.id === shown;
          return (
            <li key={x.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onShow(x.id)}
                className={cx(
                  'flex h-full min-h-20 w-full flex-col items-start rounded-control px-3 py-2 text-start transition-[scale,background-color] active:scale-[0.98]',
                  on
                    ? 'bg-night text-on-night'
                    : 'border-2 border-line bg-sheet hover:border-brand',
                )}
              >
                <span className="font-medium first-letter:uppercase">
                  {x.state === 'EN_ATTENTE' ? dayWord(t, x.day) : t(`state.${x.state}`)}
                </span>
                <time dateTime={x.planned_at} className="ltr tabular text-2xl font-medium">
                  {clock(x.estimated_at ?? x.planned_at)}
                </time>
                <span className={cx('text-sm', on ? 'text-on-night-2' : 'text-ink-2')}>
                  {x.doctor_name}
                </span>
              </button>
            </li>
          );
        })}
        {/* La dernière case complète la ligne, ou en occupe une. */}
        <li className={tickets.length % 2 ? undefined : 'col-span-2'}>
          <Link
            to="/medecins"
            className="glass flex h-full min-h-13 items-center justify-center gap-2 rounded-control px-3 py-2 font-medium text-brand-ink"
          >
            <PlusIcon size={22} className="shrink-0" aria-hidden />
            {t('patient.newTicket')}
          </Link>
        </li>
      </ul>
    </section>
  );
}

/** Accueil : tous les tickets en cours s'il y en a, sinon le choix du médecin. */
export function HomePage({ mine }: { mine: ReturnType<typeof usePoll<PatientTicket[]>> }) {
  const text = useErrorText();
  const { data, error, refresh } = mine;
  const [shown, setShown] = useState<number | null>(null);
  const [seenCall, setSeenCall] = useState<number | null>(null);
  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;

  const open = data.filter(isOpen).sort((a, b) => passes(a) - passes(b));
  // Un nouvel appel passe devant. Sinon le ticket à l'écran reste, même s'il vient d'être fermé :
  // le patient doit pouvoir lire pourquoi.
  const called = open.find((x) => x.state !== 'EN_ATTENTE');
  const fresh = called && called.id !== seenCall;
  const main = (fresh ? called : data.find((x) => x.id === shown)) ?? soonest(open);
  if (!main) return <ChooseDoctor home />;
  if (fresh) setSeenCall(called.id);
  if (main.id !== shown) setShown(main.id);
  return (
    <>
      {open.length > 0 && <TicketStubs tickets={open} shown={main.id} onShow={setShown} />}
      <LiveTicket key={main.id} id={main.id} />
    </>
  );
}

export function TicketPage() {
  const id = Number(useParams().ticketId);
  return (
    <>
      <BackButton to="/historique" />
      <LiveTicket key={id} id={id} />
    </>
  );
}

function headline(ticket: PatientTicket) {
  const { state, leave_at, estimated_at, server_time } = ticket;
  if (state !== 'EN_ATTENTE' || !estimated_at) return null;
  // La journée n'a pas commencé : son jour et son heure, rien d'autre.
  if (!ticket.day_open)
    return {
      label: 'agenda.yourHour',
      day: ticket.day,
      time: clock(estimated_at),
      leave: leave_at && clock(leave_at),
    };
  if (!leave_at || ticket.on_the_way_at || ticket.arrived_at)
    return minutesBetween(server_time, estimated_at) < 5
      ? { label: 'patient.passSoon' }
      : { label: 'patient.passAt', time: roughClock(estimated_at) };
  return minutesBetween(server_time, leave_at) <= 0
    ? { label: 'patient.leaveNow', pass: roughClock(estimated_at) }
    : { label: 'patient.leaveAt', time: clock(leave_at), pass: roughClock(estimated_at) };
}

/** Combien de personnes avant vous. La file complète s'ouvre en bas, seulement sur demande. */
function MyPlace({ ticket }: { ticket: PatientTicket }) {
  const { t } = useTranslation();
  const { queue, set } = usePrefs();
  const shown = queue === ticket.id;
  const ahead = ticket.people_ahead;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pb-5">
      <p className="text-lg font-medium text-mint">
        {ahead ? `${ahead} ${t('dock.ahead', { count: ahead })}` : t('dock.first')}
      </p>
      <Button
        look="glass"
        size="compact"
        icon={UsersThreeIcon}
        aria-expanded={shown}
        onClick={() => set({ queue: shown ? null : ticket.id })}
      >
        {t(shown ? 'dock.hide' : 'dock.show')}
      </Button>
    </div>
  );
}

function TicketSheet(props: {
  ticket: PatientTicket;
  onQr: () => void;
  leaving: boolean;
  onLeave: () => void;
}) {
  const { ticket, onQr } = props;
  const { t } = useTranslation();
  const head = headline(ticket);
  const closed =
    ticket.state === 'ABSENT' &&
    {
      NON_PRESENTE: 'patient.absentHelp',
      ANNULE_PAR_PATIENT: 'patient.cancelledHelp',
      JOURNEE_CLOTUREE: ticket.reopened ? 'patient.reopenedHelp' : 'patient.closedHelp',
    }[ticket.absence_reason ?? 'NON_PRESENTE'];
  const fixed = {
    APPELE: ['patient.calledTitle', 'patient.calledHelp'],
    EN_CONSULTATION: ['patient.inTitle', ''],
    TERMINE: ['patient.doneTitle', 'patient.doneHelp'],
    ABSENT: [ticket.reopened ? 'patient.reopenedTitle' : 'patient.absentTitle', closed || ''],
    EN_ATTENTE: ['', ''],
  }[ticket.state];

  const waiting = ticket.state === 'EN_ATTENTE';
  const open = isOpen(ticket);
  return (
    <section
      data-tone={stateTone(ticket)}
      className={cx(
        'flex flex-col overflow-hidden rounded-sheet',
        waiting ? 'bg-night text-on-night' : 'bg-tone text-on-tone',
      )}
    >
      {open && (
        <img
          src={room}
          alt=""
          width={557}
          height={538}
          className="extra -mb-10 h-44 w-full shrink-0 object-cover object-[50%_66%] melt-down sm:-mb-12 sm:h-60"
        />
      )}
      <div className="relative flex items-start justify-between gap-4 px-5 pt-5">
        <div>
          <p className="text-xl font-medium">
            {t('patient.ticket')} <span className="tabular">{ticket.number}</span>
          </p>
          <p>
            {ticket.doctor_name}
            <span className="block">{ticket.practice.name}</span>
          </p>
        </div>
        {open && (
          <Button look="glass" className="shrink-0" icon={QrCodeIcon} onClick={onQr}>
            {t('patient.showQr')}
          </Button>
        )}
      </div>
      <div className="px-5 py-5" aria-live="polite">
        {head ? (
          <>
            <h1 className={head.time ? 'text-xl' : 'text-3xl'}>{t(head.label)}</h1>
            {head.day && <p className="text-3xl first-letter:uppercase">{dayWord(t, head.day)}</p>}
            {head.time && <time className="block text-4xl font-medium">{head.time}</time>}
            {head.leave && (
              <p className="mt-2 text-lg">
                {t('patient.leaveAt')} <time className="font-medium">{head.leave}</time>
              </p>
            )}
            {head.day && <p className="mt-2 text-on-night-2">{t('agenda.before')}</p>}
            {head.pass && (
              <p className="mt-2 text-xl">
                {t('patient.passAt')} <time className="font-medium">{head.pass}</time>
              </p>
            )}
          </>
        ) : (
          <>
            <h1 className="text-3xl">{t(fixed[0]!)}</h1>
            {fixed[1] && <p className="mt-2 text-lg">{t(fixed[1])}</p>}
          </>
        )}
      </div>
      {waiting && ticket.day_open && <MyPlace ticket={ticket} />}
      {waiting && !ticket.on_the_way_at && !ticket.arrived_at && (
        <div className="px-5 pb-5">
          {ticket.day_open && (
            <Button
              look="light"
              size="large"
              className="w-full"
              busy={props.leaving}
              onClick={props.onLeave}
            >
              {t('patient.go')}
            </Button>
          )}
          {ticket.travel && !ticket.position && (
            <p className="extra mt-2 text-on-night-2">
              {t('patient.travel', { minutes: ticket.travel.minutes })}
              {ticket.travel.extra_minutes > 0 &&
                `. ${t('patient.travelMore', {
                  count: ticket.travel.extra_minutes,
                  why: ticket.travel.reasons
                    .map((r) => t(`patient.slow.${r}`))
                    .join(t('common.sep')),
                })}`}
            </p>
          )}
        </div>
      )}
      {waiting && ticket.position && <MyRoad ticket={ticket} />}
    </section>
  );
}

/** Ce qui a changé ou ce qu'il faut savoir. Rien ne s'affiche s'il n'y a rien à dire. */
function Facts({ ticket }: { ticket: PatientTicket }) {
  const { t } = useTranslation();
  if (ticket.state !== 'EN_ATTENTE' || !ticket.estimated_at) return null;
  const shift = minutesBetween(ticket.initial_estimate_at, ticket.estimated_at);
  const urgency = {
    AUCUNE: null,
    A_VALIDER: 'patient.urgencyPending',
    VALIDEE: 'patient.urgencyOk',
    REFUSEE: 'patient.urgencyNo',
  }[ticket.urgency];
  const here = ticket.arrived_at || ticket.on_the_way_at;
  return (
    <div className="space-y-2">
      {ticket.day_note && <Message>{t('patient.dayNote', { note: ticket.day_note })}</Message>}
      {ticket.doctor_resumes_at && (
        <Message tone="you">
          {t('patient.doctorLate', { time: roughClock(ticket.doctor_resumes_at) })}
        </Message>
      )}
      {urgency && <Message>{t(urgency)}</Message>}
      {Math.abs(shift) >= 10 && (
        <Message>
          {t('patient.changed', {
            old: roughClock(ticket.initial_estimate_at),
            new: roughClock(ticket.estimated_at),
          })}
        </Message>
      )}
      {ticket.verified_at && <Message>{t('patient.checked')}</Message>}
      {ticket.arrived_at && !ticket.verified_at && (
        <Message tone="you">{t('patient.toCheck')}</Message>
      )}
      {!ticket.arrived_at && ticket.on_the_way_at && <Message>{t('patient.onWay')}</Message>}
      {!here && !ticket.travel && (
        <Link
          to="/profil/modifier"
          className="inline-flex min-h-11 items-center font-medium text-brand-ink underline"
        >
          {t('patient.noCommune')}
        </Link>
      )}
    </div>
  );
}

/** Échange de place : une question pour celui de devant, une bonne nouvelle possible derrière. */
function ExchangeCard(props: {
  ticket: PatientTicket;
  busy: string | null;
  onAnswer: (accept: boolean) => void;
}) {
  const { t } = useTranslation();
  const { ticket, busy, onAnswer } = props;
  const offer = ticket.exchange;
  if (!offer || !ticket.estimated_at) return null;
  const times = {
    new: roughClock(offer.new_estimate_at),
    old: roughClock(ticket.estimated_at),
    until: clock(offer.expires_at),
  };
  const urgent = offer.kind === 'URGENCE';
  if (offer.role === 'AVANCER')
    return (
      <section data-tone="leaf" className="rounded-sheet bg-tone-soft p-4" role="status">
        <h2 className="text-lg text-tone-ink">
          {t(urgent ? 'patient.askedTitle' : 'patient.maybeTitle')}
        </h2>
        <p>
          {urgent
            ? t('patient.askedText', { yes: offer.accepted, all: offer.asked })
            : t('patient.maybeText', times)}
        </p>
      </section>
    );
  return (
    <section
      data-tone="mint"
      className="rounded-sheet border-4 border-tone bg-tone-soft p-4"
      role="status"
    >
      <h2 className="text-xl">{t(urgent ? 'patient.urgentTitle' : 'patient.giveTitle')}</h2>
      <p>{t(urgent ? 'patient.urgentText' : 'patient.giveText', times)}</p>
      <div className="my-3 flex flex-wrap gap-2">
        <Button className="flex-1" busy={busy === 'give'} onClick={() => onAnswer(true)}>
          {t('patient.giveYes')}
        </Button>
        <Button
          look="secondary"
          className="flex-1"
          busy={busy === 'keep'}
          onClick={() => onAnswer(false)}
        >
          {t('patient.giveNo')}
        </Button>
      </div>
      <p>{t('patient.giveUntil', { time: times.until })}</p>
    </section>
  );
}

function LiveTicket({ id }: { id: number }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const load = useCallback(() => api.myTicket(id), [id]);
  const { data: ticket, error: loadError, stale, refresh, replace } = usePoll(load, 5000, id);
  const { run, busy, error } = useAction();
  const [dialog, setDialog] = useState<'qr' | 'cancel' | 'gps' | null>(null);
  const user = useSession((s) => s.user?.id);
  const { asked, set } = usePrefs();
  const failed = (useLocation().state as { failed?: boolean } | null)?.failed;

  if (!ticket)
    return loadError ? <LoadError message={text(loadError)} onRetry={refresh} /> : <Loading />;
  const waiting = ticket.state === 'EN_ATTENTE';
  const expected = isExpected(ticket);
  // La question vient toute seule une seule fois, et jamais par-dessus une autre.
  const first = expected && !ticket.exchange && asked !== user && canLocate();
  if (first && dialog === null) setDialog('gps');
  const closeGps = () => {
    set({ asked: user ?? null });
    setDialog(null);
  };

  const cancel = async () => {
    if (await run('cancel', async () => replace(await api.cancel(id)))) setDialog(null);
  };

  return (
    <div className="flex flex-1 flex-col gap-4 pt-2">
      <TicketSheet
        ticket={ticket}
        onQr={() => setDialog('qr')}
        leaving={busy === 'go'}
        onLeave={() => void run('go', async () => replace(await api.onMyWay(id)))}
      />
      {stale && <Message tone="error">{t('network.stale')}</Message>}
      {expected && <ShareStrip ticket={ticket} onAsk={() => setDialog('gps')} />}
      <ExchangeCard
        ticket={ticket}
        busy={busy}
        onAnswer={(accept) =>
          void run(accept ? 'give' : 'keep', async () => {
            try {
              replace(await api.answerExchange(ticket.exchange!.id, accept));
            } catch (e) {
              void refresh(); // trop tard : on montre tout de suite l'état réel
              throw e;
            }
          })
        }
      />
      <Facts ticket={ticket} />
      {error && dialog === null && <Message tone="error">{error}</Message>}

      {(waiting || ticket.files.length > 0) && (
        <div className="extra space-y-3 rounded-sheet bg-sheet p-4">
          {(ticket.symptoms.length > 0 || ticket.description) && (
            <div>
              <h2 className="font-medium">{t('patient.yourWords')}</h2>
              {ticket.symptoms.length > 0 && (
                <p>{ticket.symptoms.map(symptomName).join(t('common.sep'))}</p>
              )}
              {ticket.description && <p dir="auto">{ticket.description}</p>}
            </div>
          )}
          {failed && ticket.files.length === 0 && (
            <Message tone="error">{t('patient.filesFailed')}</Message>
          )}
          <FileList
            names={ticket.files.map((f) => f.name)}
            busy={busy === 'file'}
            onAdd={
              waiting
                ? (f) =>
                    void run('file', async () => {
                      await api.addFile(id, await shrink(f, 2000));
                      await refresh();
                    })
                : undefined
            }
            onRemove={
              waiting
                ? (i) =>
                    void run('file', async () => {
                      await api.removeFile(id, ticket.files[i]!.id);
                      await refresh();
                    })
                : undefined
            }
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <PhoneLink
          owner="cabinet"
          phone={ticket.practice.phone}
          name={ticket.practice.name}
          className="flex-1"
        />
        <PhoneLink
          owner="doctor"
          phone={ticket.doctor_phone}
          name={ticket.doctor_name}
          className="flex-1"
        />
      </div>
      <div className="flex flex-col gap-2">
        {waiting && (
          <Button look="dangerQuiet" onClick={() => setDialog('cancel')}>
            {t('patient.cancelTicket')}
          </Button>
        )}
        {!isOpen(ticket) && (
          <Link
            to={
              ticket.absence_reason === 'JOURNEE_CLOTUREE'
                ? `/medecins/${ticket.doctor_id}`
                : '/medecins'
            }
            className="glossy flex min-h-14 items-center justify-center rounded-button bg-brand px-4 text-lg font-medium text-on-brand"
          >
            {t(ticket.reopened ? 'patient.retake' : 'patient.newTicket')}
          </Link>
        )}
        <p className="text-center text-sm text-ink-2">
          {isOpen(ticket)
            ? t('patient.updatedAt', { time: clock(ticket.server_time) })
            : longDate(noon(ticket.day))}
        </p>
      </div>

      {dialog === 'gps' && <AskPosition ticket={ticket} onClose={closeGps} onTicket={replace} />}
      {dialog === 'qr' && (
        <Dialog title={t('patient.qrTitle')} onClose={() => setDialog(null)}>
          <div className="grid justify-items-center gap-4">
            <QRCodeSVG
              value={ticket.code}
              size={260}
              marginSize={2}
              level="M"
              className="rounded-control"
            />
            <p className="text-2xl font-medium">
              {t('patient.ticket')} {ticket.number}
            </p>
            <p className="text-center">{t('patient.qrNeeded')}</p>
            <p className="text-center text-ink-2">{t('patient.qrHelp')}</p>
          </div>
        </Dialog>
      )}
      {dialog === 'cancel' && (
        <Dialog title={t('patient.cancelTitle')} onClose={() => setDialog(null)}>
          <p className="mb-4">{t('patient.cancelHelp')}</p>
          {error && <Message tone="error">{error}</Message>}
          <div className="mt-4 flex flex-col gap-2">
            <Button size="large" onClick={() => setDialog(null)}>
              {t('patient.cancelNo')}
            </Button>
            <Button look="dangerQuiet" busy={busy === 'cancel'} onClick={cancel}>
              {t('patient.cancelYes')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
