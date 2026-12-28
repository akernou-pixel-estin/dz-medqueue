// Éléments communs à la secrétaire et au médecin.
// Chaque information a sa forme : la présence est un bloc plein, la gravité des barres,
// l'urgence un drapeau, le risque un petit texte rouge. On les distingue sans lire.
import {
  FlagIcon,
  HouseIcon,
  NavigationArrowIcon,
  PersonSimpleWalkIcon,
  QrCodeIcon,
  SealCheckIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { Queue, Risk, Severity, StaffTicket } from '../api/client';
import { symptomName } from '../i18n';
import { minutesBetween, span } from '../lib/time';
import { useNow } from '../lib/useNow';
import { Button, cx } from '../ui';

/** Seulement quand il y a quelque chose à surveiller. Petit et rouge, au bout de la ligne. */
export function RiskNote({ risk, wordOnly }: { risk: Risk | null; wordOnly?: boolean }) {
  const { t } = useTranslation();
  if (risk?.level !== 'ELEVE' && risk?.level !== 'A_SURVEILLER') return null;
  return (
    <span
      data-tone="alert"
      className={cx(
        'inline-flex items-center gap-1 text-sm text-tone-ink',
        risk.level === 'ELEVE' && 'font-medium',
      )}
    >
      <WarningIcon size={14} weight={risk.level === 'ELEVE' ? 'fill' : 'regular'} aria-hidden />
      {!wordOnly && <span className="ltr tabular">{risk.score} %</span>}
      {t(`staff.risk.${risk.level}`)}
    </span>
  );
}

const BARS = { A_LIRE: 0, FAIBLE: 1, MOYENNE: 2, FORTE: 3 };
const BAR_TONE = { A_LIRE: 'mute', FAIBLE: 'leaf', MOYENNE: 'sun', FORTE: 'alert' };

/** Gravité estimée : une, deux ou trois barres, comme un niveau de signal. */
/** `short` : dans une colonne déjà titrée « Gravité ». */
export function SeverityBars(props: {
  severity: Severity | null;
  short?: boolean;
  wordOnly?: boolean;
}) {
  const { severity, short, wordOnly } = props;
  const { t } = useTranslation();
  if (!severity) return null;
  const level = BARS[severity.level];
  return (
    <span
      data-tone={BAR_TONE[severity.level]}
      className={cx('inline-flex items-end gap-2', level === 3 && 'font-medium')}
    >
      <span className="flex items-end gap-0.5 pb-0.5" aria-hidden>
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            style={{ height: 4 + n * 4 }}
            className={cx('w-1.5 rounded-full', n <= level ? 'bg-tone' : 'bg-line')}
          />
        ))}
      </span>
      {t(`staff.${short ? 'level' : 'severity'}.${severity.level}`)}
      {!wordOnly && severity.score > 0 && <span className="tabular">{severity.score}</span>}
    </span>
  );
}

export const presenceOf = (x: StaffTicket) =>
  x.verified_at
    ? { icon: SealCheckIcon, label: 'staff.verified', tone: 'leaf' }
    : x.arrived_at
      ? { icon: QrCodeIcon, label: 'staff.toVerify', tone: 'mint' }
      : x.on_the_way_at
        ? { icon: PersonSimpleWalkIcon, label: 'staff.onWay', tone: 'sky' }
        : x.position
          ? { icon: NavigationArrowIcon, label: 'staff.remote', tone: 'mute' }
          : { icon: HouseIcon, label: 'staff.remote', tone: 'mute' };

/** Où est le patient, en un mot. */
export function Presence({ ticket }: { ticket: StaffTicket }) {
  const { t } = useTranslation();
  const { icon: Shape, label, tone } = presenceOf(ticket);
  return (
    <span data-tone={tone} className="inline-flex items-center gap-1 font-medium text-tone-ink">
      <Shape size={18} weight={ticket.arrived_at ? 'fill' : 'regular'} aria-hidden />
      {t(label)}
      <Away ticket={ticket} />
    </span>
  );
}

/** « 12 min » : le trajet qui reste, seulement si le patient partage sa position. */
export function Away({ ticket }: { ticket: StaffTicket }) {
  const { t } = useTranslation();
  if (!ticket.position) return null;
  return (
    <span className="tabular" title={t('gps.staffHelp')}>
      {t('gps.short', { time: span(t, ticket.position.minutes) })}
    </span>
  );
}

/** Le motif, ou le drapeau de l'urgence et ce que le cabinet a décidé. */
export function Reason({ ticket }: { ticket: StaffTicket }) {
  const { t } = useTranslation();
  if (ticket.urgency === 'AUCUNE') return <>{t(`motif.${ticket.motif}`)}</>;
  const label = ticket.priority
    ? 'staff.urgentNow'
    : { A_VALIDER: 'staff.urgentAsk', VALIDEE: 'staff.urgentOk', REFUSEE: 'staff.urgentRefused' }[
        ticket.urgency
      ];
  if (ticket.urgency === 'REFUSEE') return <>{t(label)}</>;
  return (
    <span
      data-tone="alert"
      className="inline-flex items-center gap-1 rounded-chip bg-tone px-1.5 text-sm font-medium text-on-tone"
    >
      <FlagIcon size={14} weight="fill" aria-hidden />
      {t(label)}
    </span>
  );
}

/** Ce que le patient a coché, puis ce qu'il a écrit. */
export function Complaint({ ticket, inline }: { ticket: StaffTicket; inline?: boolean }) {
  const { t } = useTranslation();
  const chosen = ticket.symptoms.map(symptomName).join(t('common.sep'));
  if (!chosen && !ticket.description) return null;
  if (inline)
    return (
      <span className="truncate text-ink-2">
        {chosen}
        {chosen && ticket.description && t('common.sep')}
        {ticket.description && <bdi>{ticket.description}</bdi>}
      </span>
    );
  return (
    <>
      {chosen && (
        <p className="font-medium">
          {chosen}
          {ticket.intensity && ` (${t(`symptom.${ticket.intensity}`).toLowerCase()})`}
        </p>
      )}
      {ticket.description && (
        <p dir="auto" className="break-words">
          {ticket.description}
        </p>
      )}
    </>
  );
}

export const activeOf = (queue: Queue) =>
  queue.tickets.find((x) => x.state === 'APPELE' || x.state === 'EN_CONSULTATION') ?? null;
export const waitingOf = (queue: Queue) => queue.tickets.filter((x) => x.state === 'EN_ATTENTE');
export const doneOf = (queue: Queue) =>
  queue.tickets.filter((x) => x.state === 'TERMINE' || x.state === 'ABSENT');

/** Durée écoulée, en mots : jamais seulement une couleur ou une barre. */
export function Elapsed({ ticket }: { ticket: StaffTicket }) {
  const { t } = useTranslation();
  const now = useNow();
  if (ticket.state === 'APPELE') {
    const count = Math.max(0, minutesBetween(ticket.called_at ?? now, now));
    return <>{t('staff.calledSince', { count })}</>;
  }
  const minutes = Math.max(0, minutesBetween(ticket.started_at ?? now, now));
  const over = minutes - ticket.duration_minutes;
  return (
    <>
      {t('staff.since', { count: minutes, planned: ticket.duration_minutes })}
      {over > 0 && <strong className="font-medium">. {t('staff.over', { count: over })}</strong>}
    </>
  );
}

/** Une seule action possible à la fois : appeler, commencer, puis terminer. */
export function MainAction(props: {
  queue: Queue;
  busy: string | null;
  look?: 'primary' | 'light';
  onCall: () => void;
  onStart: (id: number) => void;
  onFinish: (id: number) => void;
}) {
  const { t } = useTranslation();
  const { queue, busy, look } = props;
  const active = activeOf(queue);
  const next = queue.tickets.find((x) => x.id === queue.next_ticket_id);
  const button = (name: string, label: string, act: () => void) => (
    <Button look={look} size="large" busy={busy === name} onClick={act}>
      {label}
    </Button>
  );
  if (active?.state === 'APPELE')
    return button('start', t('staff.start'), () => props.onStart(active.id));
  if (active) return button('finish', t('staff.finish'), () => props.onFinish(active.id));
  if (next) return button('call', t('staff.callThis', { number: next.number }), props.onCall);
  return null;
}

export const PANEL = 'rounded-sheet bg-sheet';
