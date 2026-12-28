import {
  ClockCounterClockwiseIcon,
  FlagIcon,
  PhoneIcon,
  QrCodeIcon,
  SealCheckIcon,
} from '@phosphor-icons/react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, type Position, type StaffTicket } from '../api/client';
import { placeName } from '../i18n';
import { clock, whenWord } from '../lib/time';
import { useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import { Button, Field, Loading, LoadError, Message, Select } from '../ui';
import { Avatar } from '../ui/Avatar';
import { PatientFiles } from './PatientFiles';
import { Road, useAway } from '../ui/Road';
import { stateKey, stateTone } from '../ui/tones';
import { Complaint, Reason } from './parts';
import { RiskScore, SeverityScore } from './Scores';

const DURATIONS = [5, 10, 15, 20, 25, 30, 40, 45, 60, 90, 120];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-t border-line py-2">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-end">{children}</dd>
    </div>
  );
}

/** Où il en est sur la route. L'heure dit si l'information est encore fraîche. */
function OnTheRoad({ position }: { position: Position }) {
  const { t } = useTranslation();
  const { away, km } = useAway(position);
  return (
    <section className="rounded-control bg-ground p-3">
      <h3>{t('gps.staffTitle')}</h3>
      <Road position={position} />
      <p className="text-lg font-medium">{away}</p>
      <p className="text-ink-2">
        {km}
        {t('common.sep')}
        {t('gps.at', { time: clock(position.at) })}
      </p>
      <p className="mt-2 text-sm text-ink-2">{t('gps.staffHelp')}</p>
    </section>
  );
}

/** Tout ce que le cabinet sait sur un patient de la file, avec ses actions. */
export function TicketPanel(props: {
  ticketId: number;
  busy: string | null;
  onAbsent: (ticket: StaffTicket) => void;
  onVerify?: (ticket: StaffTicket) => void;
  onArrival: (id: number, arrived: boolean) => void;
  onDuration: (id: number, minutes: number) => void;
  onReissue: (id: number) => void;
  onUrgent?: (id: number) => void;
}) {
  const { t } = useTranslation();
  const text = useErrorText();
  const { ticketId, busy } = props;
  const load = useCallback(() => api.staff.ticket(ticketId), [ticketId]);
  // La clé inclut l'action en cours : le détail est relu dès qu'elle est finie.
  const { data, error, refresh } = usePoll(load, 8000, ticketId);
  const [seen, setSeen] = useState(busy);
  if (seen !== busy) {
    setSeen(busy);
    if (busy === null) setTimeout(refresh);
  }

  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;
  const { ticket, events, commune } = data;
  const { has_vehicle, severity } = ticket;
  const waiting = ticket.state === 'EN_ATTENTE';
  const open = waiting || ticket.state === 'APPELE' || ticket.state === 'EN_CONSULTATION';
  const vehicle = has_vehicle == null ? 'common.unknown' : has_vehicle ? 'common.yes' : 'common.no';

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Avatar
          id={ticket.patient_id ?? ticket.id}
          name={ticket.patient_name}
          photoAt={data.photo_at}
        />
        <div className="min-w-0">
          <h2 className="text-xl">
            <span className="tabular">{ticket.number}</span> {ticket.patient_name}
          </h2>
          <p className="flex flex-wrap items-center gap-2" data-tone={stateTone(ticket)}>
            <Reason ticket={ticket} />
            <span className="rounded-chip bg-tone px-1.5 text-sm font-medium text-on-tone">
              {t(stateKey(ticket))}
            </span>
          </p>
        </div>
      </div>
      {ticket.patient_id && (
        <Link
          to={`/patients/${ticket.patient_id}`}
          className="flex min-h-11 items-center gap-2 font-medium text-brand-ink underline"
        >
          <ClockCounterClockwiseIcon size={20} aria-hidden />
          {t('staff.openRecord')}
        </Link>
      )}
      <div className="grid grid-cols-1 gap-2">
        {waiting && ticket.verified_at && (
          <p
            data-tone="leaf"
            className="flex items-center gap-2 rounded-control bg-tone-soft px-3 py-2 text-tone-ink"
          >
            <SealCheckIcon size={22} weight="fill" className="shrink-0" aria-hidden />
            {t(`verify.by.${ticket.verified_by}`, { time: clock(ticket.verified_at) })}
          </p>
        )}
        {waiting && !ticket.verified_at && props.onVerify && (
          <Button icon={QrCodeIcon} onClick={() => props.onVerify!(ticket)}>
            {t('verify.button')}
          </Button>
        )}
        {waiting && (
          <Button
            look="secondary"
            busy={busy === `arrival-${ticket.id}`}
            onClick={() => props.onArrival(ticket.id, !ticket.arrived_at)}
          >
            {t(ticket.arrived_at ? 'staff.arriveUndo' : 'staff.arrive')}
          </Button>
        )}
        {(waiting || ticket.state === 'APPELE') && (
          <Button look="dangerQuiet" onClick={() => props.onAbsent(ticket)}>
            {t('staff.tellAbsent')}
          </Button>
        )}
        {waiting &&
          props.onUrgent &&
          (ticket.urgency === 'AUCUNE' || ticket.urgency === 'REFUSEE') && (
            <Button
              look="secondary"
              icon={FlagIcon}
              busy={busy === `ask-${ticket.id}`}
              onClick={() => props.onUrgent!(ticket.id)}
            >
              {t('staff.makeUrgent')}
            </Button>
          )}
        {ticket.state === 'ABSENT' && (
          <Button
            look="secondary"
            busy={busy === 'reissue'}
            onClick={() => props.onReissue(ticket.id)}
          >
            {t('staff.reissue')}
          </Button>
        )}
        {ticket.patient_phone && (
          <a
            href={`tel:${ticket.patient_phone}`}
            className="flex min-h-11 items-center justify-center gap-2 rounded-control bg-tint px-3 font-medium text-brand-ink hover:underline"
          >
            <PhoneIcon size={20} aria-hidden />
            <span className="ltr tabular">{ticket.patient_phone}</span>
          </a>
        )}
      </div>
      {ticket.position && <OnTheRoad position={ticket.position} />}
      {ticket.exchange && <Message tone="you">{t(`staff.${ticket.exchange}`)}</Message>}
      {(ticket.symptoms.length > 0 || ticket.description) && (
        <section>
          <h3>{t('staff.words')}</h3>
          <Complaint ticket={ticket} />
        </section>
      )}
      <PatientFiles ticketId={ticket.id} files={data.files} />
      {severity && <SeverityScore ticket={ticket} severity={severity} />}
      {ticket.risk && <RiskScore risk={ticket.risk} />}
      <dl>
        <Row label={t('agenda.planned')}>
          <time className="tabular">{whenWord(t, ticket.planned_at)}</time>
        </Row>
        {ticket.patient_id ? (
          <>
            <Row label={t('staff.ageLabel')}>
              {data.age === null ? t('common.unknown') : t('staff.age', { count: data.age })}
            </Row>
            <Row label={t('staff.commune')}>
              {commune ? placeName(commune) : t('common.unknown')}
            </Row>
            <Row label={t('staff.vehicle')}>{t(vehicle)}</Row>
            <Row label={t('staff.visits')}>
              <span className="tabular">{data.honoured_visits}</span>
            </Row>
            <Row label={t('staff.missed')}>
              <span className="tabular">{data.missed_visits}</span>
            </Row>
          </>
        ) : (
          <Row label={t('staff.history')}>{t('staff.noAccount')}</Row>
        )}
      </dl>
      {open && (
        <Field label={t('staff.duration')}>
          {(p) => (
            <Select
              {...p}
              value={ticket.duration_minutes}
              disabled={busy !== null}
              onChange={(e) => props.onDuration(ticket.id, Number(e.target.value))}
            >
              {[...new Set([...DURATIONS, ticket.duration_minutes])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {t('common.min', { count: m })}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      )}
      <details>
        <summary className="min-h-11 py-2 font-medium">{t('staff.events')}</summary>
        <ol className="space-y-1">
          {events.map((e, i) => (
            <li key={i} className="flex gap-3">
              <time className="ltr text-ink-2">{clock(e.at)}</time>
              <span>
                {t(`state.${e.to_state}`)}
                {e.actor_name && (
                  <span className="text-ink-2">
                    {t('common.sep')}
                    {e.actor_name}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
