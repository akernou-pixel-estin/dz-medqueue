import {
  BellRingingIcon,
  CalendarPlusIcon,
  ClockCountdownIcon,
  PencilSimpleIcon,
  PlusIcon,
  PowerIcon,
  QrCodeIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Day, type StaffMember, type StaffTicket } from '../api/client';
import { useSession } from '../auth/session';
import { clock, whenWord } from '../lib/time';
import { useErrorText } from '../lib/useAction';
import { DayFacts } from '../staff/DayFacts';
import { DayForm } from '../staff/DayForm';
import { DayWindows, type Window } from '../staff/DayWindows';
import { AddDialog, VerifyDialog } from '../staff/dialogs';
import { NoticeList, SendMessage, useInbox } from '../staff/notices';
import { activeOf, doneOf, Elapsed, MainAction, PANEL, waitingOf } from '../staff/parts';
import { PastDay } from '../staff/PastDay';
import { QueueRows, UrgencyStrip } from '../staff/QueueRows';
import { TicketPanel } from '../staff/TicketPanel';
import { useChosenDay, useDays, useOpenTicket, useQueue, type QueueApi } from '../staff/useQueue';
import { Button, cx, Empty, Loading, LoadError, Message } from '../ui';
import { stateKey, stateTone } from '../ui/tones';

/** Pas de journée ouverte : on l'ouvre. Une journée ouverte : on tient la file. */
export function DeskPage({ doctors }: { doctors: StaffMember[] }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const name = useSession((s) => s.user?.first_name);
  const { data, error, current, choose, refresh, lost } = useDays();
  const [opening, setOpening] = useState(false);
  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;
  const free = doctors.filter((d) => !data.some((x) => x.doctor.id === d.id));

  if (!current || (opening && free.length > 0))
    return (
      <div className="mx-auto max-w-6xl">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl">
              {current ? t('staff.openDay') : t('desk.morning', { name })}
            </h1>
            <p className="text-lg text-ink-2">{t('desk.morningHelp')}</p>
          </div>
          {current && (
            <Button look="quiet" icon={XIcon} onClick={() => setOpening(false)}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
        {lost && !current && (
          <div className="mb-4">
            <Message>{t('staff.dayLost')}</Message>
          </div>
        )}
        <DayForm
          doctors={free}
          onDone={async (day) => {
            await refresh();
            choose(day.id);
            setOpening(false);
          }}
        />
      </div>
    );
  const top = (
    <>
      {data.length > 1 && (
        <div role="group" aria-label={t('staff.days')} className="flex flex-wrap gap-1">
          {data.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-pressed={d.id === current.id}
              onClick={() => choose(d.id)}
              className={cx(
                'min-h-11 rounded-control px-4 font-medium',
                d.id === current.id ? 'bg-brand text-on-brand' : 'bg-sheet hover:bg-tint',
              )}
            >
              {d.doctor.full_name}
            </button>
          ))}
        </div>
      )}
      {free.length > 0 && (
        <Button look="quiet" icon={CalendarPlusIcon} onClick={() => setOpening(true)}>
          {t('desk.openFor', { name: free[0]!.full_name })}
        </Button>
      )}
    </>
  );
  return (
    <div className="space-y-4">
      {lost && <Message>{t('staff.dayLost')}</Message>}
      <PastDay key={`past-${current.id}`} day={current} onClosed={() => void refresh()} />
      <Desk key={current.id} day={current} days={data} top={top} onClosed={() => void refresh()} />
    </div>
  );
}

function Desk(props: { day: Day; days: Day[]; top: ReactNode; onClosed: () => void }) {
  const { day, days, top, onClosed } = props;
  const { t } = useTranslation();
  const text = useErrorText();
  const desk = useQueue(day.id);
  const { data: queue, actionError, clear } = desk;
  const asked = useChosenDay((s) => s.ticketId);
  const [selected, setSelected] = useState(asked);
  const [seen, setSeen] = useState(asked);
  const [open, setOpen] = useState<Window>(null);
  const [tool, setTool] = useState<'add' | 'scan' | StaffTicket | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (asked !== seen) {
    // Une notification ou un QR code demande un ticket précis.
    setSeen(asked);
    if (asked) setSelected(asked);
  }

  if (!queue)
    return desk.loadError ? (
      <LoadError message={text(desk.loadError)} onRetry={desk.refresh} />
    ) : (
      <Loading lines={8} />
    );
  const show = (window: Window) => {
    clear();
    setNotice(null);
    setOpen(window);
  };
  const waiting = waitingOf(queue);
  const done = doneOf(queue);

  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-4">
        {/* Avec plusieurs médecins, les onglets disent déjà de qui est la file. */}
        <h1 className={days.length > 1 ? 'sr-only' : 'text-2xl'}>{day.doctor.full_name}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {top}
          <div className="ms-auto flex flex-wrap gap-2">
            <Button icon={PlusIcon} onClick={() => setTool('add')}>
              {t('staff.add')}
            </Button>
            <Button
              look="secondary"
              icon={ClockCountdownIcon}
              onClick={() => show({ kind: 'delay' })}
            >
              {t('staff.late')}
            </Button>
          </div>
        </div>
        {desk.stale && <Message tone="error">{t('network.stale')}</Message>}
        {queue.day.resume_at && (
          <Message tone="you">
            {t('staff.lateActive', { time: clock(queue.day.resume_at) })}
          </Message>
        )}
        {actionError && !open && <Message tone="error">{actionError}</Message>}
        {notice && <Message>{notice}</Message>}

        <DoctorSays day={queue.day} />
        <NowInside desk={desk} onOpen={show} onSelect={setSelected} onVerify={setTool} />

        {waiting.map((x) => (
          <UrgencyStrip key={x.id} ticket={x} desk={desk} onSelect={setSelected} />
        ))}

        <section className={cx(PANEL, 'overflow-hidden')}>
          <div className="flex items-center justify-between gap-4 ps-4 pe-1 pt-2">
            <h2 className="text-xl">{t('staff.waitingList', { count: waiting.length })}</h2>
            <Button icon={QrCodeIcon} look="quiet" onClick={() => setTool('scan')}>
              {t('staff.scan')}
            </Button>
          </div>
          {waiting.length === 0 ? (
            <div className="px-4">
              <Empty title={t('staff.queueEmpty')} help={t('staff.queueEmptyHelp')} />
            </div>
          ) : (
            <QueueRows
              desk={desk}
              tickets={waiting}
              nextId={queue.next_ticket_id}
              selected={selected}
              onSelect={(id) => setSelected(id === selected ? null : id)}
              onVerify={setTool}
            />
          )}
        </section>

        {done.length > 0 && (
          <details className={cx(PANEL, 'px-4')} open={waiting.length === 0}>
            <summary className="min-h-11 py-3 text-lg font-medium">
              {t('staff.done', { count: done.length })}
            </summary>
            <ul className="pb-3">
              {done.map((x) => (
                <li key={x.id} data-tone={stateTone(x)} className="border-t border-line">
                  <button
                    type="button"
                    onClick={() => setSelected(x.id)}
                    className="flex min-h-12 w-full items-center gap-4 text-start hover:bg-ground"
                  >
                    <span className="w-36 shrink-0 rounded-chip bg-tone px-2 py-0.5 text-center text-sm font-medium text-on-tone">
                      {t(stateKey(x))}
                    </span>
                    <span className="tabular w-6 text-ink-2">{x.number}</span>
                    <span className="flex-1">{x.patient_name}</span>
                    <time className="ltr text-ink-2">{x.finished_at && clock(x.finished_at)}</time>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <SidePanel
        day={day}
        desk={desk}
        selected={selected}
        onSelect={setSelected}
        onOpen={show}
        onVerify={setTool}
      />

      <DayWindows
        queue={queue}
        desk={desk}
        open={open}
        onClose={() => setOpen(null)}
        onDayClosed={onClosed}
      />
      {tool === 'add' && (
        <AddDialog
          doctorId={day.doctor.id}
          dayId={day.id}
          specialty={day.doctor.specialty?.code}
          onClose={() => setTool(null)}
          onAdded={(x) => {
            setTool(null);
            setNotice(
              t(x.day_id === day.id ? 'staff.addedAt' : 'staff.booked', {
                name: x.patient_name,
                number: x.number,
                when: whenWord(t, x.estimated_at ?? x.planned_at),
              }),
            );
            // Une heure prise pour un autre jour ne touche pas la file affichée.
            if (x.day_id === day.id) setSelected(x.id);
            void desk.refresh();
          }}
        />
      )}
      {tool !== null && tool !== 'add' && (
        <VerifyDialog
          ticket={tool === 'scan' ? undefined : tool}
          onRemove={(ticket) => {
            setTool(null);
            show({ kind: 'absent', ticket });
          }}
          onClose={() => setTool(null)}
          onVerified={(x) => {
            setTool(null);
            clear();
            setNotice(t('verify.done', { number: x.number, name: x.patient_name }));
            void desk.refresh();
            const other = days.find((d) => d.id === x.day_id && d.id !== day.id);
            // Ticket d'un autre médecin : on passe sur sa file, pour agir au bon endroit.
            if (other) useChosenDay.getState().choose(other.id, x.id);
            else setSelected(x.id);
          }}
        />
      )}
    </div>
  );
}

/** Le médecin a fait signe : la suite est ici, à la secrétaire de la faire. */
function DoctorSays({ day }: { day: Day }) {
  const { t } = useTranslation();
  if (!day.signal || !day.signal_at) return null;
  return (
    <section
      role="status"
      data-tone="mint"
      className="lamp flex items-center gap-4 rounded-sheet bg-tone px-5 py-3 text-on-tone"
    >
      <BellRingingIcon size={32} weight="fill" className="shrink-0" aria-hidden />
      <div className="flex-1">
        <h2 className="text-xl">
          {t(`desk.signal.${day.signal}`, { name: day.doctor.full_name })}
        </h2>
        <p>{t(`desk.signalDo.${day.signal}`)}</p>
      </div>
      <time className="ltr text-xl font-medium">{clock(day.signal_at)}</time>
    </section>
  );
}

/** Le patient appelé ou en consultation, et la seule action possible. */
function NowInside(props: {
  desk: QueueApi;
  onOpen: (window: Window) => void;
  onSelect: (id: number) => void;
  onVerify: (ticket: StaffTicket) => void;
}) {
  const { t } = useTranslation();
  const { data: queue, act, busy } = props.desk;
  if (!queue) return null;
  const active = activeOf(queue);
  const inside = active?.state === 'EN_CONSULTATION';
  const next = queue.next_ticket_id !== null;
  // Assis dans la salle, mais personne n'a encore contrôlé son ticket.
  const toVerify = waitingOf(queue).find((x) => x.arrived_at && !x.verified_at);
  return (
    <section
      data-tone={active ? stateTone(active) : 'brand'}
      className={cx(
        'flex flex-wrap items-center gap-4 rounded-sheet px-5 py-3',
        active ? 'bg-tone text-on-tone' : 'bg-tone-soft',
        active?.state === 'APPELE' && 'lamp',
      )}
    >
      <div className="min-w-56 flex-1">
        {active ? (
          <>
            <p className="font-medium">{t(stateKey(active))}</p>
            <h2 className="text-2xl">
              <button type="button" onClick={() => props.onSelect(active.id)}>
                <span className="tabular">{active.number}</span> {active.patient_name}
              </button>
            </h2>
            <p>
              <Elapsed ticket={active} />
            </p>
          </>
        ) : (
          <>
            <h2 className="text-xl">{t('staff.free')}</h2>
            {!next && (
              <p>
                {t(
                  toVerify
                    ? 'verify.first'
                    : waitingOf(queue).length
                      ? 'staff.nobodyHelp'
                      : 'staff.queueEmptyHelp',
                )}
              </p>
            )}
          </>
        )}
      </div>
      {active?.state === 'APPELE' && (
        <Button
          look="light"
          size="large"
          onClick={() => props.onOpen({ kind: 'absent', ticket: active })}
        >
          {t('staff.tellAbsent')}
        </Button>
      )}
      {!active && !next && toVerify && (
        <Button size="large" icon={QrCodeIcon} onClick={() => props.onVerify(toVerify)}>
          {t('verify.this', { number: toVerify.number })}
        </Button>
      )}
      <MainAction
        queue={queue}
        busy={busy}
        look={inside ? 'light' : 'primary'}
        onCall={() => act('call', () => api.staff.callNext(queue.day.id))}
        onStart={(id) => act('start', () => api.staff.move(id, 'EN_CONSULTATION'))}
        onFinish={(id) => act('finish', () => api.staff.move(id, 'TERMINE'))}
      />
    </section>
  );
}

/** À droite : les messages du médecin et des patients, ou la fiche du patient choisi. */
function SidePanel(props: {
  day: Day;
  desk: QueueApi;
  selected: number | null;
  onSelect: (id: number | null) => void;
  onOpen: (window: Window) => void;
  onVerify: (ticket: StaffTicket) => void;
}) {
  const { t } = useTranslation();
  const { day, desk, selected, onSelect, onOpen, onVerify } = props;
  const { act, busy } = desk;
  const { unread } = useInbox();
  const openTicket = useOpenTicket();
  return (
    <aside
      className={cx(
        'xl:sticky xl:top-5 xl:max-h-[calc(100dvh-2.5rem)] xl:overflow-y-auto',
        selected === null
          ? 'grid grid-cols-1 gap-4 lg:max-xl:grid-cols-2'
          : [PANEL, 'p-4'].join(' '),
        selected !== null &&
          'max-xl:fixed max-xl:inset-x-0 max-xl:bottom-0 max-xl:z-20 max-xl:max-h-[75dvh] max-xl:overflow-y-auto max-xl:shadow-float',
      )}
    >
      {selected ? (
        <>
          <Button look="quiet" icon={XIcon} className="mb-2 -ms-2" onClick={() => onSelect(null)}>
            {t('desk.closePanel')}
          </Button>
          <TicketPanel
            key={selected}
            ticketId={selected}
            busy={busy}
            onAbsent={(ticket) => onOpen({ kind: 'absent', ticket })}
            onVerify={onVerify}
            onArrival={(id, arrived) => act(`arrival-${id}`, () => api.staff.arrival(id, arrived))}
            onDuration={(id, m) => act('duration', () => api.staff.duration(id, m))}
            onUrgent={(id) => act(`ask-${id}`, () => api.staff.urgency(id, 'ACCORD'))}
            onReissue={(id) =>
              act('reissue', async () => {
                const updated = await api.staff.reissue(id);
                onSelect(Math.max(...updated.tickets.map((x) => x.id)));
                return updated;
              })
            }
          />
        </>
      ) : (
        <>
          <section className={cx(PANEL, 'p-4')}>
            <h2 className="mb-3 flex items-center gap-2 text-xl">
              {t('desk.notices')}
              {unread > 0 && (
                <span className="tabular grid h-6 min-w-6 place-items-center rounded-full bg-mint px-1.5 text-base text-on-mint">
                  {unread}
                </span>
              )}
            </h2>
            <SendMessage
              doctorId={day.doctor.id}
              label={t('desk.write', { name: day.doctor.full_name })}
            />
            <div className="mt-4">
              <NoticeList
                onTicket={(id) =>
                  desk.data?.tickets.some((x) => x.id === id) ? onSelect(id) : void openTicket(id)
                }
              />
            </div>
          </section>
          {desk.data && (
            <section className={cx(PANEL, 'space-y-3 p-4')}>
              <h2 className="text-xl">{t('desk.today')}</h2>
              <DayFacts queue={desk.data} />
              <div className="flex flex-wrap">
                <Button
                  icon={PencilSimpleIcon}
                  look="quiet"
                  className="-ms-2"
                  onClick={() => onOpen({ kind: 'edit' })}
                >
                  {t('desk.edit')}
                </Button>
                <Button
                  icon={PowerIcon}
                  look="dangerQuiet"
                  className="-ms-2"
                  onClick={() => onOpen({ kind: 'close' })}
                >
                  {t('desk.close')}
                </Button>
              </div>
            </section>
          )}
        </>
      )}
    </aside>
  );
}
