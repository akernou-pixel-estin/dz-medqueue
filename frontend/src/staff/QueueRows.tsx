// La file du jour. À gauche : est-il là ? Au milieu : qui et pourquoi. À droite, petit : le risque.
import { CheckIcon, FlagIcon, HourglassIcon, XIcon } from '@phosphor-icons/react';
import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type StaffTicket } from '../api/client';
import { useSession } from '../auth/session';
import { isCalm } from '../lib/prefs';
import { clock, minutesBetween, span } from '../lib/time';
import { Button, cx } from '../ui';
import { Away, Complaint, presenceOf, Reason, RiskNote, SeverityBars } from './parts';
import type { QueueApi } from './useQueue';

/** Fait glisser chaque ligne de son ancienne place à la nouvelle quand l'ordre change. */
function useSlide(order: string) {
  const list = useRef<HTMLOListElement>(null);
  const before = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const calm = isCalm();
    const after = new Map<string, number>();
    for (const row of list.current?.children ?? []) {
      const element = row as HTMLElement;
      const id = element.dataset.id!;
      after.set(id, element.offsetTop);
      const old = before.current.get(id);
      if (!calm && old !== undefined && old !== element.offsetTop)
        element.animate(
          [{ transform: `translateY(${old - element.offsetTop}px)` }, { transform: 'none' }],
          { duration: 450, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
        );
    }
    before.current = after;
  }, [order]);
  return list;
}

const ANSWER = {
  PROPOSE: ['urgent.waiting', 'mint', HourglassIcon],
  ACCEPTE: ['urgent.yes', 'leaf', CheckIcon],
  REFUSE: ['urgent.no', 'alert', XIcon],
  SANS_REPONSE: ['urgent.silent', 'mute', HourglassIcon],
} as const;

/** L'urgence : le cabinet demande, les patients de devant répondent, chacun sur son téléphone. */
export function UrgencyStrip(props: {
  ticket: StaffTicket;
  desk: QueueApi;
  onSelect: (id: number) => void;
}) {
  const { t } = useTranslation();
  const { ticket, desk, onSelect } = props;
  const { act, busy } = desk;
  const isDoctor = useSession((s) => s.user?.role === 'MEDECIN');
  const { urgency } = ticket;
  const requests = ticket.requests.flatMap(({ status, ...r }) =>
    status === 'ANNULE' ? [] : [{ ...r, status }],
  );
  if (urgency === 'REFUSEE' || urgency === 'AUCUNE' || ticket.priority) return null;
  if (urgency === 'VALIDEE' && !requests.length) return null;
  const decide = (name: string, decision: 'ACCORD' | 'IMMEDIATE' | 'REFUS') =>
    void act(name, () => api.staff.urgency(ticket.id, decision));
  const asking = urgency === 'A_VALIDER';
  const again = requests.some((r) => r.status === 'SANS_REPONSE');
  return (
    <section data-tone="alert" className="rounded-sheet bg-tone-soft px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="min-w-64 flex-1">
          <h2 className="flex items-center gap-2 text-lg text-tone-ink">
            <FlagIcon size={22} weight="fill" aria-hidden />
            <button
              type="button"
              className="min-h-8 text-start hover:underline"
              onClick={() => onSelect(ticket.id)}
            >
              {t('urgent.title', { number: ticket.number, name: ticket.patient_name })}
            </button>
          </h2>
          <Complaint ticket={ticket} />
        </div>
        <div className="flex flex-wrap gap-2">
          {(asking || again) && (
            <Button
              busy={busy === `ask-${ticket.id}`}
              onClick={() => decide(`ask-${ticket.id}`, 'ACCORD')}
            >
              {t(asking ? 'urgent.ask' : 'urgent.askAgain')}
            </Button>
          )}
          <Button
            look="danger"
            title={t('urgent.nowHelp')}
            busy={busy === `now-${ticket.id}`}
            onClick={() => decide(`now-${ticket.id}`, 'IMMEDIATE')}
          >
            {t('urgent.now')}
          </Button>
          {asking && (
            <Button
              look="quiet"
              busy={busy === `normal-${ticket.id}`}
              onClick={() => decide(`normal-${ticket.id}`, 'REFUS')}
            >
              {t('staff.urgentNo')}
            </Button>
          )}
        </div>
      </div>
      {asking ? (
        <p className="mt-1 text-sm">{t('urgent.question')}</p>
      ) : (
        <>
          <p className="mt-2 mb-2 font-medium">{t('urgent.asked')}</p>
          <ul className="flex flex-wrap gap-2">
            {requests.map((r) => {
              const [label, tone, Shape] = ANSWER[r.status];
              return (
                <li
                  key={r.id}
                  data-tone={tone}
                  className="flex min-h-11 items-center gap-2 rounded-control bg-sheet px-3"
                >
                  <span className="grid size-6 place-items-center rounded-full bg-tone text-on-tone">
                    <Shape size={14} weight="bold" aria-hidden />
                  </span>
                  <span>
                    <span className="tabular font-medium">{r.number}</span> {r.patient_name}
                    {t('common.sep')}
                    <span className="font-medium text-tone-ink">{t(label)}</span>
                  </span>
                  {r.can_record && !isDoctor && r.status === 'PROPOSE' && (
                    <span className="flex gap-1">
                      {([true, false] as const).map((yes) => (
                        <Button
                          key={String(yes)}
                          look="quiet"
                          size="compact"
                          title={t('urgent.recordHelp')}
                          aria-label={`${r.patient_name} : ${t(yes ? 'urgent.saidYes' : 'urgent.saidNo')}`}
                          busy={busy === `said-${yes}-${r.id}`}
                          onClick={() =>
                            void act(`said-${yes}-${r.id}`, () => api.staff.recordAnswer(r.id, yes))
                          }
                        >
                          {t(yes ? 'urgent.saidYes' : 'urgent.saidNo')}
                        </Button>
                      ))}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

const GRID =
  'grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 sm:grid-cols-[7.5rem_4.5rem_minmax(0,1fr)] xl:grid-cols-[7.5rem_4.25rem_minmax(0,1fr)_6.5rem_7rem]';

export function QueueRows(props: {
  desk: QueueApi;
  tickets: StaffTicket[];
  nextId: number | null;
  selected: number | null;
  onSelect: (id: number) => void;
  onVerify: (ticket: StaffTicket) => void;
}) {
  const { t } = useTranslation();
  const { desk, tickets, nextId, selected, onSelect, onVerify } = props;
  const list = useSlide(tickets.map((x) => x.id).join());
  return (
    <>
      <div
        className={cx(GRID, 'border-b border-line px-3 py-1 text-sm text-ink-2 max-sm:hidden')}
        aria-hidden
      >
        <span>{t('desk.colHere')}</span>
        <span>{t('desk.colTime')}</span>
        <span>{t('desk.colWho')}</span>
        <span className="max-xl:hidden">{t('desk.colSeverity')}</span>
        <span className="text-end max-xl:hidden">{t('desk.colRisk')}</span>
      </div>
      <ol ref={list}>
        {tickets.map((x) => {
          const shift = minutesBetween(
            x.initial_estimate_at,
            x.estimated_at ?? x.initial_estimate_at,
          );
          const { icon: Shape, label, tone } = presenceOf(x);
          return (
            <li
              key={x.id}
              data-id={x.id}
              className={cx(
                'relative border-b border-line last:border-0',
                selected === x.id
                  ? 'bg-tint'
                  : x.severity?.level === 'FORTE'
                    ? 'bg-tone-soft'
                    : 'bg-sheet hover:bg-ground',
              )}
              // Un cas grave teinte toute sa ligne : on le voit sans lire.
              data-tone={x.severity?.level === 'FORTE' ? 'alert' : undefined}
            >
              <div className={cx(GRID, 'min-h-15 px-3 py-1')}>
                {/* Trois temps : il arrive, on vérifie son ticket, il peut entrer. */}
                {x.verified_at ? (
                  <span
                    data-tone={tone}
                    className="flex min-h-11 items-center justify-center gap-1 rounded-control bg-tone px-1 text-sm font-medium text-on-tone"
                  >
                    <Shape size={18} weight="fill" aria-hidden />
                    {t(label)}
                  </span>
                ) : (
                  <button
                    type="button"
                    data-tone={tone}
                    aria-busy={desk.busy === `arrival-${x.id}` || undefined}
                    onClick={() =>
                      x.arrived_at
                        ? onVerify(x)
                        : void desk.act(`arrival-${x.id}`, () => api.staff.arrival(x.id, true))
                    }
                    className={cx(
                      'relative z-1 flex min-h-11 flex-col items-center justify-center rounded-control px-1 text-sm leading-tight font-medium',
                      x.arrived_at
                        ? 'glossy bg-tone text-on-tone'
                        : 'border-2 border-dashed border-tone-line bg-sheet text-tone-ink hover:border-solid hover:border-tone',
                    )}
                  >
                    <span className="flex items-center gap-1">
                      <Shape size={18} weight="fill" aria-hidden />
                      {x.position ? <Away ticket={x} /> : t(label)}
                    </span>
                    {!x.arrived_at && <span className="font-normal">{t('desk.markHere')}</span>}
                    <span className="sr-only">{x.patient_name}</span>
                  </button>
                )}
                <span>
                  <time className="block text-xl font-medium">
                    {x.estimated_at && clock(x.estimated_at)}
                  </time>
                  {Math.abs(shift) >= 5 && (
                    <span title={t('staff.shiftHelp')} className="tabular text-sm text-ink-2">
                      {/* Le signe tient au nombre, même en arabe. */}
                      <bdi dir="ltr">{shift > 0 ? '+' : '−'}</bdi>
                      {span(t, Math.abs(shift))}
                    </span>
                  )}
                </span>
                <div className="min-w-0 max-sm:col-span-2">
                  <button
                    type="button"
                    onClick={() => onSelect(x.id)}
                    aria-expanded={selected === x.id}
                    className="flex max-w-full items-baseline gap-2 text-start text-lg font-medium after:absolute after:inset-0"
                  >
                    <span className="tabular text-ink-2">{x.number}</span>
                    <span className="truncate">{x.patient_name}</span>
                    {x.id === nextId && (
                      <span className="shrink-0 rounded-chip bg-mint px-1.5 text-sm text-on-mint">
                        {t('desk.next')}
                      </span>
                    )}
                  </button>
                  <p className="flex items-center gap-2">
                    <span className="shrink-0">
                      <Reason ticket={x} />
                    </span>
                    <Complaint ticket={x} inline />
                  </p>
                  {x.exchange && <p className="text-sm text-ink-2">{t(`staff.${x.exchange}`)}</p>}
                  <p className="flex flex-wrap gap-x-3 text-sm xl:hidden">
                    <SeverityBars severity={x.severity} />
                    <RiskNote risk={x.risk} />
                  </p>
                </div>
                <span className="text-sm max-xl:hidden">
                  <SeverityBars severity={x.severity} short />
                </span>
                <span className="flex flex-col items-end text-sm max-xl:hidden">
                  {x.risk && !x.arrived_at && (
                    <span
                      data-tone="alert"
                      className={cx(
                        'ltr tabular text-lg font-medium',
                        x.risk.level === 'ELEVE' && 'text-tone-ink',
                      )}
                    >
                      {x.risk.score} %
                    </span>
                  )}
                  <RiskNote risk={x.risk} wordOnly />
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
